/**
 * Roadmap **G8** — the index document, its settings, and when to resync.
 *
 * §14 states the sync strategy in one line: "domain events → outbox → indexer
 * worker. Product publish, price change, stock transition to/from zero, and tag
 * edits all enqueue. A nightly full reconcile catches drift."
 *
 * The interesting half of that sentence is **"to/from zero"**. Every stock
 * movement is a domain event — a festive week produces thousands — and
 * reindexing on each one is how a search index becomes the reason the database
 * is slow. What the index actually stores is the *boolean* `in_stock`, so the
 * only stock change that can alter a document is one that crosses zero.
 * {@link requiresReindex} is that decision, written once and tested at the
 * boundary, rather than an `if` somebody adds to a subscriber and somebody else
 * removes.
 *
 * THE INDEX IS DERIVED DATA. §14: "rebuildable from Postgres in minutes, and
 * therefore never backed up." Nothing in this file may hold a fact that exists
 * nowhere else.
 */

import { priceBandFor } from './facets.ts'
import { meilisearchSynonyms } from './synonyms.ts'
import { FACETS, SearchInputError, type MinorUnits, type ProductDocument } from './types.ts'

/* ── Projection ───────────────────────────────────────────────────────────── */

/**
 * What the indexer reads out of Postgres for one product.
 *
 * Flat, and deliberately not the Medusa entity: a projection means the indexer
 * can be tested with an object literal, and it means a change to Medusa's
 * product shape breaks one mapping function rather than this whole file.
 */
export type IndexableProduct = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly subtitle: string | null
  readonly description: string | null
  readonly scent_notes: readonly string[]
  /**
   * §6.4a — the *family* ("woody", "floral"), never the invented product name.
   * "Invented names have no search volume"; the family is what customers type.
   */
  readonly fragrance_family: string | null
  readonly categories: readonly string[]
  readonly tags: readonly { readonly dimension: string; readonly value: string }[]
  readonly option_values: readonly { readonly option: string; readonly value: string }[]
  readonly price_minor: MinorUnits
  readonly in_stock: boolean
  readonly personalisable: boolean
  readonly is_bundle: boolean
  readonly is_hero: boolean
  readonly rating_average: number | null
  readonly rating_count: number
  readonly published_at: string | null
}

/**
 * Project a product into its index document.
 *
 * Throws for an unpublished product rather than indexing it. §14's index serves
 * a public endpoint, so a draft in it is the same leak the PDP's 404-not-403
 * rule exists to prevent — a festive drop prepared eight weeks ahead is visible
 * to anyone who guesses a search term. The caller's job is to *delete* the
 * document when a product unpublishes; see {@link requiresReindex}.
 */
export function toProductDocument(product: IndexableProduct): ProductDocument {
  if (product.published_at === null) {
    throw new SearchInputError(
      `Product ${product.id} has no published_at and must not be indexed. ` +
        'Unpublishing removes the document; it does not update it. An unpublished product in a ' +
        'public index is the same catalogue leak §14 and the PDP’s 404 rule both guard against.',
    )
  }

  const inDimension = (dimension: string): readonly string[] =>
    product.tags.filter((tag) => tag.dimension === dimension).map((tag) => tag.value)

  const optionValues = (option: string): readonly string[] => [
    ...new Set(
      product.option_values
        .filter((entry) => entry.option.toLowerCase() === option)
        .map((entry) => entry.value.toLowerCase()),
    ),
  ]

  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    subtitle: product.subtitle,
    description: product.description,
    scent_notes: [...product.scent_notes],
    fragrance_family: product.fragrance_family,
    category: [...product.categories],
    occasion: inDimension('occasion'),
    recipient: inDimension('recipient'),
    mood: inDimension('mood'),
    colour: optionValues('colour'),
    size: optionValues('size'),
    price_minor: product.price_minor,
    price_band: priceBandFor(product.price_minor),
    in_stock: product.in_stock,
    personalisable: product.personalisable,
    is_bundle: product.is_bundle,
    rating_average: product.rating_average,
    rating_count: product.rating_count,
    published_at: product.published_at,
    is_hero: product.is_hero,
  }
}

/* ── Settings ─────────────────────────────────────────────────────────────── */

/**
 * The `products` index settings, as a plain object the adapter PUTs.
 *
 * **`searchableAttributes` order is the ranking.** Meilisearch weights earlier
 * attributes more heavily, so this list is a merchandising statement: a match in
 * the title beats a match in the description, and `fragrance_family` sits above
 * `description` because §6.4a says the family is the term with search volume.
 *
 * **`typoTolerance`** implements §13.1's "typo tolerance" with the one guard
 * that matters here — `disableOnAttributes: ['handle']`. A handle is a URL, and
 * a fuzzy match on a URL is how one product's link starts resolving results for
 * another.
 */
export const PRODUCT_INDEX_SETTINGS = Object.freeze({
  searchableAttributes: Object.freeze([
    'title',
    'subtitle',
    'scent_notes',
    'fragrance_family',
    'occasion',
    'recipient',
    'mood',
    'category',
    'description',
  ]),
  filterableAttributes: Object.freeze([
    FACETS.CATEGORY,
    FACETS.SCENT_FAMILY,
    FACETS.OCCASION,
    FACETS.RECIPIENT,
    FACETS.MOOD,
    FACETS.PRICE_BAND,
    FACETS.COLOUR,
    FACETS.SIZE,
    FACETS.PERSONALISABLE,
    FACETS.IN_STOCK,
  ]),
  sortableAttributes: Object.freeze(['price_minor', 'published_at']),
  /**
   * Meilisearch's defaults, with one addition at the end.
   *
   * `in_stock:desc` after `exactness` is §11.3's rule applied to search: an
   * out-of-stock product is **sorted down, not hidden** — hiding it loses the
   * "notify me" demand signal §28.4 wants — but it never outranks something the
   * customer can actually buy.
   */
  rankingRules: Object.freeze([
    'words',
    'typo',
    'proximity',
    'attribute',
    'sort',
    'exactness',
    'in_stock:desc',
  ]),
  typoTolerance: Object.freeze({
    enabled: true,
    minWordSizeForTypos: Object.freeze({ oneTypo: 4, twoTypos: 8 }),
    disableOnAttributes: Object.freeze(['handle']),
  }),
  /**
   * Stop words are English function words only.
   *
   * `gift` is conspicuously absent and that is deliberate: on a gifting store it
   * is the single most-typed word, and stopping it would turn "gift for mother"
   * into "for mother". The words below carry no intent in any query this
   * catalogue can answer.
   */
  stopWords: Object.freeze(['a', 'an', 'the', 'of', 'and', 'to', 'is', 'in', 'on', 'my']),
  distinctAttribute: 'id',
})

/** Settings shared by the two small indexes. Neither is faceted (§14). */
export const CONTENT_INDEX_SETTINGS = Object.freeze({
  searchableAttributes: Object.freeze(['title', 'body']),
  filterableAttributes: Object.freeze(['type']),
  sortableAttributes: Object.freeze([]),
})

export const COLLECTION_INDEX_SETTINGS = Object.freeze({
  searchableAttributes: Object.freeze(['title', 'editorial']),
  filterableAttributes: Object.freeze(['type']),
  sortableAttributes: Object.freeze([]),
})

/** The synonym map, kept beside the settings it is applied with. */
export function productIndexSynonyms(): Record<string, readonly string[]> {
  return meilisearchSynonyms()
}

/* ── Sync ─────────────────────────────────────────────────────────────────── */

/**
 * What the indexer should do about a change, if anything.
 *
 * `delete` is a first-class outcome rather than "reindex and let it fail":
 * unpublishing must remove the document, and the projection above refuses to
 * build one for an unpublished product precisely so that path cannot be taken by
 * accident.
 */
export type SyncAction = 'upsert' | 'delete' | 'none'

/**
 * The stock-crossing rule, and the four fields that genuinely change a document.
 *
 * `before` is `null` for a newly created product. Everything compared here is
 * something the index actually stores — which is the test to apply before adding
 * a field to this function.
 */
export function requiresReindex(
  before: IndexableProduct | null,
  after: IndexableProduct | null,
): SyncAction {
  // Unpublished now. `delete` only if it was published *before* — a draft being
  // edited was never in the index, and emitting a delete on every save of an
  // unpublished product is how the indexer queue fills with no-ops during the
  // week a festive drop is being prepared.
  if (after === null || after.published_at === null) {
    return before === null || before.published_at === null ? 'none' : 'delete'
  }
  if (before === null || before.published_at === null) return 'upsert'

  if (before.title !== after.title) return 'upsert'
  if (before.subtitle !== after.subtitle) return 'upsert'
  if (before.description !== after.description) return 'upsert'
  if (before.handle !== after.handle) return 'upsert'
  if (before.fragrance_family !== after.fragrance_family) return 'upsert'
  if (before.personalisable !== after.personalisable) return 'upsert'
  if (before.is_bundle !== after.is_bundle) return 'upsert'
  if (before.is_hero !== after.is_hero) return 'upsert'
  if (before.rating_count !== after.rating_count) return 'upsert'
  if (before.rating_average !== after.rating_average) return 'upsert'

  // Price: the band is what the facet filters on, but `price_minor` is a
  // sortable attribute, so any change to it is a change to the document.
  if (before.price_minor !== after.price_minor) return 'upsert'

  // Stock: only a crossing of zero. This single line is why a festive week's
  // thousands of stock movements produce a handful of index writes.
  if (before.in_stock !== after.in_stock) return 'upsert'

  if (!sameStrings(before.scent_notes, after.scent_notes)) return 'upsert'
  if (!sameStrings(before.categories, after.categories)) return 'upsert'
  if (!sameTags(before.tags, after.tags)) return 'upsert'
  if (!sameOptions(before.option_values, after.option_values)) return 'upsert'

  return 'none'
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort()
  const right = [...b].sort()
  return left.every((value, index) => value === right[index])
}

function sameTags(
  a: readonly { readonly dimension: string; readonly value: string }[],
  b: readonly { readonly dimension: string; readonly value: string }[],
): boolean {
  return sameStrings(
    a.map((tag) => `${tag.dimension}:${tag.value}`),
    b.map((tag) => `${tag.dimension}:${tag.value}`),
  )
}

function sameOptions(
  a: readonly { readonly option: string; readonly value: string }[],
  b: readonly { readonly option: string; readonly value: string }[],
): boolean {
  return sameStrings(
    a.map((entry) => `${entry.option}:${entry.value}`),
    b.map((entry) => `${entry.option}:${entry.value}`),
  )
}
