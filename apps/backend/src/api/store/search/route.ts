import { createHmac } from 'node:crypto'

import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import {
  SEARCH_INDEXES,
  SEARCH_SORTS,
  SearchInputError,
  isBrowseQuery,
  normaliseQuery,
  parseBoundedInteger,
  parseFacetSelection,
  planRecovery,
  popularSearches,
  SEED_POPULAR_SEARCHES,
  synonymClasses,
  type SearchQuery,
  type SearchSort,
} from '@tmm/search'

import { DISCOVERY_MODULE } from '../../../modules/discovery'
import type DiscoveryModuleService from '../../../modules/discovery/service'
import {
  MeilisearchUnavailableError,
  searchConfig,
  searchIndex,
} from '../../../lib/search/meilisearch'
import { searchWithPostgres, type PgConnection } from '../../../lib/search/fallback'

/**
 * `GET /store/search` — §13.1, §14, and §27.2's degradation rule.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ENDPOINT MUST NOT FAIL. THREE THINGS CAN, AND NONE OF THEM 500s
 *
 *   1. **Meilisearch is down or slow.** The Postgres trigram fallback answers, and
 *      `served_by: 'database_fallback'` tells the page its facet counts are absent
 *      rather than zero — otherwise an empty rail reads as "this shop has no
 *      occasions".
 *   2. **Nothing matched.** §13.1 asks for zero-result recovery, so the response
 *      carries `recovery`: the ladder from `@tmm/search`, in order, each rung with
 *      the copy that admits what it did. The page never silently substitutes.
 *   3. **The log write fails.** It is awaited by nothing. §28.4's insight is worth
 *      a lot and it is worth strictly less than the search itself.
 *
 * The one thing that *does* refuse is a malformed request — an unknown facet, a
 * page size above the ceiling. An ignored filter shows a customer more than they
 * asked for, and if the ignored filter was `in_stock` it shows them things they
 * cannot buy.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Read once. A missing salt is fatal in production — see {@link sessionHash}. */
const SESSION_SALT_VAR = 'SEARCH_SESSION_SALT'

/**
 * Hash the session so the report can count visitors without knowing any.
 *
 * **Salted, and the salt is a secret.** An unsalted hash of a short identifier is
 * reversible by brute force, which would turn `search_query_log` — a table that
 * receives people's names (§30.3) — into a table joinable back to sessions.
 *
 * Returns `null` when no salt is configured. `zeroResultReport` treats a null hash
 * as its own anonymous visitor, so the report degrades to over-counting sessions,
 * which is the safe direction: it flatters "many people wanted this", never the
 * reverse.
 */
function sessionHash(req: MedusaRequest): string | null {
  const salt = process.env[SESSION_SALT_VAR]?.trim() ?? ''
  if (salt === '') return null

  const cookie = req.headers['cookie'] ?? ''
  const forwarded = req.headers['x-forwarded-for']
  const seed =
    (Array.isArray(cookie) ? cookie.join(';') : cookie) ||
    (Array.isArray(forwarded) ? (forwarded[0] ?? '') : (forwarded ?? '')) ||
    ''

  if (seed === '') return null
  return createHmac('sha256', salt).update(seed).digest('hex').slice(0, 32)
}

function parseSort(raw: unknown): SearchSort {
  const value = typeof raw === 'string' && raw !== '' ? raw : SEARCH_SORTS.RELEVANCE
  if (!(Object.values(SEARCH_SORTS) as readonly string[]).includes(value)) {
    throw new SearchInputError(
      `\`${value}\` is not a sort order. §11.3 defines: ${Object.values(SEARCH_SORTS).join(', ')}.`,
    )
  }
  return value as SearchSort
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const params = req.query as Record<string, string | string[] | undefined>
  const raw = typeof params['q'] === 'string' ? params['q'] : ''

  let query: SearchQuery
  try {
    // `facet[...]` parameters, separated from the rest so an unknown *facet* is
    // refused while an unknown non-facet parameter (a `utm_` tag, say) is ignored.
    const facetParams: Record<string, string | readonly string[] | undefined> = {}
    for (const [key, value] of Object.entries(params)) {
      const match = /^facet\[([a-z_]+)\]$/u.exec(key)
      if (match?.[1] !== undefined) facetParams[match[1]] = value
    }

    query = {
      index: SEARCH_INDEXES.PRODUCTS,
      text: normaliseQuery(raw),
      facets: parseFacetSelection(facetParams),
      page: parseBoundedInteger(params['page'] as string | undefined, {
        name: 'page',
        min: 1,
        max: 100,
        fallback: 1,
      }),
      per_page: parseBoundedInteger(params['per_page'] as string | undefined, {
        name: 'per_page',
        min: 1,
        max: 60,
        fallback: 24,
      }),
      sort: parseSort(params['sort']),
    }
  } catch (error) {
    if (error instanceof SearchInputError) {
      res.status(400).json({ code: 'invalid_search_request', message: error.message })
      return
    }
    throw error
  }

  const discovery = req.scope.resolve<DiscoveryModuleService>(DISCOVERY_MODULE)
  const pg = req.scope.resolve<PgConnection>(ContainerRegistrationKeys.PG_CONNECTION)

  const answer = await run(query, pg)

  // §13.1's empty state and its zero-result recovery, computed from the same log
  // the search wrote to. Both are read-only and both tolerate an empty table:
  // `popularSearches` falls back to the seed list, which is why launch day does
  // not render an empty rail that looks broken.
  const insights = await discovery
    .searchInsights({ since: new Date(Date.now() - 30 * 86_400_000), limit: 6 })
    .catch(() => ({ popular: [], zero_result: [] }))

  const popular = popularSearches(
    insights.popular.map((row) => ({
      normalised: row.normalised,
      search_count: row.search_count,
      zero_result_count: row.zero_result_count,
    })),
    { limit: 6, minimum_count: 5 },
  )

  // Fire and forget, and the `void` is deliberate: §27.2's degradation rule
  // applied to our own analytics. A failed insert is logged and the customer's
  // search still returns.
  void discovery
    .logSearch({
      index: query.index,
      raw,
      normalised: query.text,
      synonym_classes: synonymClasses(query.text),
      facets: query.facets as Record<string, readonly string[]>,
      result_count: answer.total,
      served_by: answer.served_by,
      session_hash: sessionHash(req),
      occurred_at: new Date(),
    })
    .catch((error: unknown) => {
      console.error(
        `[search] query log write failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    })

  res.json({
    query: {
      q: query.text,
      page: query.page,
      per_page: query.per_page,
      sort: query.sort,
      facets: query.facets,
    },
    hits: answer.hits,
    total: answer.total,
    facets: answer.facets,
    served_by: answer.served_by,
    /** §13.1 — populated only when there is nothing to show. */
    recovery: answer.total === 0 && !isBrowseQuery(query.text) ? planRecovery(query) : [],
    popular_searches: popular.length > 0 ? popular : SEED_POPULAR_SEARCHES,
  })
}

/**
 * Ask the index; fall back to Postgres on any failure.
 *
 * The `catch` is broad on purpose. Every Meilisearch failure has the same
 * response, so distinguishing a timeout from a 503 from a malformed reply would be
 * choosing between identical branches — and a narrow catch is how an unanticipated
 * error class turns the degradation path into a 500.
 */
async function run(
  query: SearchQuery,
  pg: PgConnection,
): Promise<{
  hits: readonly unknown[]
  total: number
  facets: readonly unknown[]
  served_by: 'index' | 'database_fallback'
}> {
  let config: ReturnType<typeof searchConfig> = null
  try {
    config = searchConfig()
  } catch (error) {
    // A configured host with no key. Loud, because it is a misconfiguration with a
    // security consequence, and then degraded — refusing the search would take the
    // shop's discovery down over an environment variable.
    console.error(
      `[search] ${error instanceof Error ? error.message : String(error)} Falling back to Postgres.`,
    )
  }

  if (config !== null) {
    try {
      const result = await searchIndex(config, query)
      return { ...result, served_by: 'index' }
    } catch (error) {
      console.warn(
        `[search] index unavailable, serving the Postgres fallback: ${
          error instanceof MeilisearchUnavailableError || error instanceof Error
            ? error.message
            : String(error)
        }`,
      )
    }
  }

  const fallback = await searchWithPostgres(pg, query)
  // No facet counts from the fallback, and an empty array rather than zeroes — the
  // page reads `served_by` and renders the rail from the selection instead.
  return { hits: fallback.hits, total: fallback.total, facets: [], served_by: 'database_fallback' }
}
