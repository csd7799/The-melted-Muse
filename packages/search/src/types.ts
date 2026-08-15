/**
 * `@tmm/search` — the shared vocabulary.
 *
 * Roadmap **E9**, §13.1 and TECHNICAL_ARCHITECTURE.md §14. Everything here is
 * data: the shapes the normaliser, the synonym expansion, the facet vocabulary,
 * the index projection and the zero-result recovery all agree on.
 *
 * As with `@tmm/catalogue`, these are **not** the database rows and **not** the
 * Meilisearch response envelope. They are the minimum a decision needs, which is
 * what keeps the package pure — a rule that takes a Meilisearch client is a rule
 * that cannot be tested without one running.
 */

/** Integer paise (§43.4). A ₹500 price band is 50_000 here. */
export type MinorUnits = number

/**
 * Thrown when the *input* is malformed rather than the answer being "nothing
 * found". Zero results is a normal, expected outcome with a recovery path;
 * a facet value outside the vocabulary is a bug in the caller.
 */
export class SearchInputError extends Error {
  override readonly name = 'SearchInputError'
}

/* ── §14's three indexes ──────────────────────────────────────────────────── */

/**
 * The index a document belongs to. §14's table names exactly three, and the
 * fallback query in `apps/backend` switches on this to pick a table.
 */
export const SEARCH_INDEXES = {
  PRODUCTS: 'products',
  COLLECTIONS: 'collections',
  CONTENT: 'content',
} as const

export type SearchIndex = (typeof SEARCH_INDEXES)[keyof typeof SEARCH_INDEXES]

/* ── §13.1's facets ───────────────────────────────────────────────────────── */

/**
 * §13.1's facet list, verbatim, plus §14's `personalisable` and `in_stock`.
 *
 * A closed vocabulary for the same reason `TAG_VOCABULARY` is closed: a facet
 * name typed slightly differently in the storefront than in the indexer is a
 * filter that silently matches nothing, and "silently matches nothing" is the
 * single hardest search bug to notice.
 */
export const FACETS = {
  CATEGORY: 'category',
  SCENT_FAMILY: 'scent_family',
  OCCASION: 'occasion',
  RECIPIENT: 'recipient',
  MOOD: 'mood',
  PRICE_BAND: 'price_band',
  COLOUR: 'colour',
  SIZE: 'size',
  PERSONALISABLE: 'personalisable',
  IN_STOCK: 'in_stock',
} as const

export type Facet = (typeof FACETS)[keyof typeof FACETS]

/** A facet value with its count, as a facet rail renders it. */
export type FacetValue = {
  readonly value: string
  readonly count: number
}

/** One facet and every value present in the current result set. */
export type FacetDistribution = {
  readonly facet: Facet
  readonly values: readonly FacetValue[]
}

/* ── A query, as the engine receives it ───────────────────────────────────── */

/** Selected facet values, `AND` across facets and `OR` within one (§13.1). */
export type FacetSelection = Partial<Record<Facet, readonly string[]>>

/**
 * A normalised, validated search request.
 *
 * `page`/`per_page` rather than a cursor: §43.4 mandates cursor pagination for
 * *collections that change under concurrent writes*, and a relevance-ranked
 * result set is not one of those — the rank itself shifts, so a cursor into it
 * is no more stable than an offset and is considerably harder to explain.
 */
export type SearchQuery = {
  readonly index: SearchIndex
  /** Normalised by {@link normaliseQuery}. Empty string means "browse", not "error". */
  readonly text: string
  readonly facets: FacetSelection
  readonly page: number
  readonly per_page: number
  readonly sort: SearchSort
}

/**
 * §11.3's merchandising sort, restated for search.
 *
 * `relevance` is the default and the only one that uses the engine's ranking;
 * everything else is a deterministic field sort, which is why they are safe to
 * reproduce in the Postgres fallback. `relevance` in the fallback degrades to
 * trigram similarity — reduced quality, never an error page (§14).
 */
export const SEARCH_SORTS = {
  RELEVANCE: 'relevance',
  PRICE_ASC: 'price_asc',
  PRICE_DESC: 'price_desc',
  NEWEST: 'newest',
} as const

export type SearchSort = (typeof SEARCH_SORTS)[keyof typeof SEARCH_SORTS]

/* ── A product, as the index holds it ─────────────────────────────────────── */

/**
 * One row of the `products` index (§14's table).
 *
 * **`fragrance_family`, not the invented scent name.** §6.4a's SEO correction is
 * blunt about why: invented names have no search volume. Somebody searching
 * "vanilla candle" must find "Amber Oud" if amber-oud is a woody-vanilla, and
 * that only happens if the *family* is a searchable field.
 *
 * `price_minor` is integer paise and `price_band` is derived from it at index
 * time rather than filtered on at query time — a range filter over a numeric
 * field cannot produce a facet count, and §13.1 asks for price bands as a facet.
 */
export type ProductDocument = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly subtitle: string | null
  readonly description: string | null
  readonly scent_notes: readonly string[]
  readonly fragrance_family: string | null
  readonly category: readonly string[]
  readonly occasion: readonly string[]
  readonly recipient: readonly string[]
  readonly mood: readonly string[]
  readonly colour: readonly string[]
  readonly size: readonly string[]
  readonly price_minor: MinorUnits
  readonly price_band: string
  readonly in_stock: boolean
  readonly personalisable: boolean
  readonly is_bundle: boolean
  readonly rating_average: number | null
  readonly rating_count: number
  /** ISO instant. Drives `newest` and nothing else. */
  readonly published_at: string | null
  /**
   * §11.2a's hero flag, carried into the index so it can break a relevance tie
   * without a second query. Not a boost the engine applies — a tiebreak the
   * caller applies, because a boost large enough to matter is a boost that
   * reorders genuinely better matches.
   */
  readonly is_hero: boolean
}

/** One row of the `collections` index (§14). */
export type CollectionDocument = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly editorial: string | null
  readonly type: 'manual' | 'automatic'
}

/** One row of the `content` index — journal, occasion pages, FAQ (§14). */
export type ContentDocument = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly body: string
  readonly type: 'journal' | 'occasion' | 'faq' | 'policy' | 'page'
}

export type SearchDocument = ProductDocument | CollectionDocument | ContentDocument

/* ── A result, as a page renders it ───────────────────────────────────────── */

/**
 * What one search returned, and **how**.
 *
 * `served_by` is not diagnostics-for-diagnostics'-sake. §14 permits degradation
 * to a Postgres trigram query, and a degraded result set has different ordering
 * and no facet counts. A page that cannot tell the difference will render an
 * empty facet rail as though the catalogue genuinely has no occasions in it.
 */
export type SearchResult<T> = {
  readonly hits: readonly T[]
  readonly total: number
  readonly page: number
  readonly per_page: number
  readonly facets: readonly FacetDistribution[]
  readonly served_by: 'index' | 'database_fallback'
  /** The query after normalisation and synonym expansion — echoed for the "showing results for" line. */
  readonly interpreted_as: string
}
