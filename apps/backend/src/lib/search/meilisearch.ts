import {
  COLLECTION_INDEX_SETTINGS,
  CONTENT_INDEX_SETTINGS,
  PRODUCT_INDEX_SETTINGS,
  meilisearchFilter,
  productIndexSynonyms,
  type FacetDistribution,
  type FacetSelection,
  type ProductDocument,
  type SearchIndex,
  type SearchSort,
} from '@tmm/search'

/**
 * The Meilisearch adapter — §14, gap **G8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * `fetch`, NOT THE OFFICIAL CLIENT, AND THE REASON IS THE DEPENDENCY POLICY
 *
 * DECISIONS.md D7 makes every install an explicit, approved decision, and §16
 * forbids an unmaintained package in the payment or upload path. Meilisearch's
 * REST surface for what we need is four endpoints; a client library would add a
 * dependency, a version to track and a transitive tree, to save roughly fifty
 * lines. `fetch` is in Node 22 and the settings payloads come from `@tmm/search`
 * already typed.
 *
 * The adapter holds **no rules**. Filters, settings, synonyms and document shapes
 * all come from the domain package, so the Postgres fallback beside this file can
 * reproduce them — which is what §14's "reduced quality, never an error page"
 * actually requires.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EVERY CALL IS TIME-BOXED. A search service that is slow is worse than one that
 * is down: down fails in a millisecond and the fallback answers, while slow holds
 * the request until the customer leaves. {@link SEARCH_TIMEOUT_MS} is the whole
 * difference between degradation and an outage.
 */

/** Above this, treat the index as unavailable and fall back. */
export const SEARCH_TIMEOUT_MS = 400

/** Indexing is not on a customer's path, so it may take longer. */
export const INDEX_TIMEOUT_MS = 5_000

export class MeilisearchUnavailableError extends Error {
  override readonly name = 'MeilisearchUnavailableError'
}

type MeilisearchHit = ProductDocument & { readonly _formatted?: unknown }

type MeilisearchResponse = {
  readonly hits: readonly MeilisearchHit[]
  readonly estimatedTotalHits?: number
  readonly totalHits?: number
  readonly facetDistribution?: Readonly<Record<string, Readonly<Record<string, number>>>>
}

export type SearchConfig = {
  readonly host: string
  readonly apiKey: string
}

/**
 * Read the configuration, or report that search is not configured.
 *
 * Returns `null` rather than throwing when the host is unset. A developer running
 * the storefront without Meilisearch should get the Postgres fallback and a
 * working search box, not a 500 — and the fallback exists anyway, so there is
 * nothing to gain from failing.
 *
 * A configured host with **no key** is refused, because Meilisearch's default
 * posture with no master key is "everything is public", and a search endpoint that
 * silently accepts unauthenticated writes is one somebody can rewrite the
 * catalogue through.
 */
export function searchConfig(): SearchConfig | null {
  const host = process.env['MEILISEARCH_HOST']?.trim() ?? ''
  const apiKey = process.env['MEILISEARCH_API_KEY']?.trim() ?? ''

  if (host === '') return null

  if (apiKey === '') {
    throw new MeilisearchUnavailableError(
      'MEILISEARCH_HOST is set but MEILISEARCH_API_KEY is empty. A Meilisearch instance with no ' +
        'key accepts unauthenticated writes, which makes the index rewritable by anyone who can ' +
        'reach it. Set the key or unset the host and use the Postgres fallback.',
    )
  }

  return { host: host.replace(/\/+$/u, ''), apiKey }
}

async function call(
  config: SearchConfig,
  path: string,
  init: { method: string; body?: unknown; timeoutMs: number },
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs)

  try {
    const response = await fetch(`${config.host}${path}`, {
      method: init.method,
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new MeilisearchUnavailableError(
        `Meilisearch answered ${String(response.status)} for ${init.method} ${path}.`,
      )
    }
    return (await response.json()) as unknown
  } catch (error) {
    // Every failure becomes one error type, because every failure has one
    // response: fall back. A caller distinguishing a timeout from a 503 would only
    // be choosing between two identical branches.
    throw new MeilisearchUnavailableError(
      error instanceof Error ? error.message : 'Meilisearch request failed.',
    )
  } finally {
    clearTimeout(timer)
  }
}

/** Meilisearch's `sort` array for one of §11.3's orders. `relevance` sends none. */
function sortFor(sort: SearchSort): readonly string[] {
  switch (sort) {
    case 'price_asc':
      return ['price_minor:asc']
    case 'price_desc':
      return ['price_minor:desc']
    case 'newest':
      return ['published_at:desc']
    case 'relevance':
      return []
  }
}

export async function searchIndex(
  config: SearchConfig,
  query: {
    readonly index: SearchIndex
    readonly text: string
    readonly facets: FacetSelection
    readonly page: number
    readonly per_page: number
    readonly sort: SearchSort
  },
): Promise<{
  readonly hits: readonly ProductDocument[]
  readonly total: number
  readonly facets: readonly FacetDistribution[]
}> {
  const filter = meilisearchFilter(query.facets)

  const body: Record<string, unknown> = {
    q: query.text,
    page: query.page,
    hitsPerPage: query.per_page,
    // Facet counts come back for every facet regardless of the filter, which is
    // what lets the rail show "Birthday (23)" beside a selected occasion instead
    // of collapsing to the one value already chosen.
    facets: [...PRODUCT_INDEX_SETTINGS.filterableAttributes],
  }
  if (filter !== '') body['filter'] = filter
  const sort = sortFor(query.sort)
  if (sort.length > 0) body['sort'] = [...sort]

  const raw = (await call(config, `/indexes/${query.index}/search`, {
    method: 'POST',
    body,
    timeoutMs: SEARCH_TIMEOUT_MS,
  })) as MeilisearchResponse

  const distribution = raw.facetDistribution ?? {}

  return {
    hits: raw.hits.map(({ _formatted: _ignored, ...document }) => document),
    total: raw.totalHits ?? raw.estimatedTotalHits ?? raw.hits.length,
    facets: Object.entries(distribution).map(([facet, values]) => ({
      facet: facet as FacetDistribution['facet'],
      values: Object.entries(values)
        .map(([value, count]) => ({ value, count }))
        // Count descending, then alphabetical: a facet rail that reorders itself
        // between two identical searches reads as broken.
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
    })),
  }
}

/**
 * Apply the settings from `@tmm/search`, idempotently.
 *
 * Run on deploy and by the nightly reconcile. Settings are declarative in
 * Meilisearch — PUT-ing the same payload twice changes nothing — which is what
 * makes it safe to do on every boot rather than tracking whether it has been done.
 *
 * **`searchableAttributes` order is the ranking**, so this is not housekeeping: an
 * index created without it ranks a description match level with a title match, and
 * the symptom is "search feels wrong" rather than an error.
 */
export async function applyIndexSettings(config: SearchConfig): Promise<void> {
  await call(config, '/indexes/products/settings', {
    method: 'PATCH',
    body: {
      searchableAttributes: [...PRODUCT_INDEX_SETTINGS.searchableAttributes],
      filterableAttributes: [...PRODUCT_INDEX_SETTINGS.filterableAttributes],
      sortableAttributes: [...PRODUCT_INDEX_SETTINGS.sortableAttributes],
      rankingRules: [...PRODUCT_INDEX_SETTINGS.rankingRules],
      typoTolerance: {
        enabled: PRODUCT_INDEX_SETTINGS.typoTolerance.enabled,
        minWordSizeForTypos: { ...PRODUCT_INDEX_SETTINGS.typoTolerance.minWordSizeForTypos },
        disableOnAttributes: [...PRODUCT_INDEX_SETTINGS.typoTolerance.disableOnAttributes],
      },
      stopWords: [...PRODUCT_INDEX_SETTINGS.stopWords],
      distinctAttribute: PRODUCT_INDEX_SETTINGS.distinctAttribute,
      synonyms: productIndexSynonyms(),
    },
    timeoutMs: INDEX_TIMEOUT_MS,
  })

  await call(config, '/indexes/collections/settings', {
    method: 'PATCH',
    body: {
      searchableAttributes: [...COLLECTION_INDEX_SETTINGS.searchableAttributes],
      filterableAttributes: [...COLLECTION_INDEX_SETTINGS.filterableAttributes],
    },
    timeoutMs: INDEX_TIMEOUT_MS,
  })

  await call(config, '/indexes/content/settings', {
    method: 'PATCH',
    body: {
      searchableAttributes: [...CONTENT_INDEX_SETTINGS.searchableAttributes],
      filterableAttributes: [...CONTENT_INDEX_SETTINGS.filterableAttributes],
    },
    timeoutMs: INDEX_TIMEOUT_MS,
  })
}

/** Upsert documents. Called by the `index.sync` worker with a batch. */
export async function upsertDocuments(
  config: SearchConfig,
  index: SearchIndex,
  documents: readonly Record<string, unknown>[],
): Promise<void> {
  if (documents.length === 0) return

  await call(config, `/indexes/${index}/documents`, {
    method: 'PUT',
    body: documents,
    timeoutMs: INDEX_TIMEOUT_MS,
  })
}

/**
 * Remove documents — the path an unpublish takes.
 *
 * A separate call rather than an upsert with a flag, because `toProductDocument`
 * refuses to build a document for an unpublished product. Keeping a `published`
 * boolean in the index instead would mean every search had to remember to filter
 * on it, and the day one forgets is the day the unreleased festive drop is
 * searchable.
 */
export async function deleteDocuments(
  config: SearchConfig,
  index: SearchIndex,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return

  await call(config, `/indexes/${index}/documents/delete-batch`, {
    method: 'POST',
    body: ids,
    timeoutMs: INDEX_TIMEOUT_MS,
  })
}
