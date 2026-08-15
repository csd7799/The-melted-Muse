/**
 * `@tmm/search` — public surface.
 *
 * Roadmap **E9**, §13.1 and TECHNICAL_ARCHITECTURE.md §14. Pure, zero
 * dependencies, no clock, no network. Every search *decision* lives here — what
 * a query means, which facets are legal, what the index holds, when it resyncs,
 * and what to show when nothing matched.
 *
 * The Meilisearch adapter and the Postgres fallback in `apps/backend` hold no
 * rules. They call this, ask their provider, and shape the answer — the same
 * division `@tmm/catalogue` and the catalogue module use. It is what lets the
 * fallback behave like the index rather than like a different product.
 */

export {
  MAX_QUERY_LENGTH,
  MIN_QUERY_LENGTH,
  isBrowseQuery,
  normaliseQuery,
  parseBoundedInteger,
  terms,
} from './normalise.ts'

export {
  SYNONYM_SETS,
  expandTerms,
  meilisearchSynonyms,
  synonymClasses,
  type SynonymSet,
} from './synonyms.ts'

export {
  ALL_FACETS,
  PRICE_BANDS,
  hasNarrowingFacets,
  isKnownFacet,
  meilisearchFilter,
  parseFacetSelection,
  priceBandFor,
  type PriceBand,
} from './facets.ts'

export {
  COLLECTION_INDEX_SETTINGS,
  CONTENT_INDEX_SETTINGS,
  PRODUCT_INDEX_SETTINGS,
  productIndexSynonyms,
  requiresReindex,
  toProductDocument,
  type IndexableProduct,
  type SyncAction,
} from './documents.ts'

export {
  RECOVERY_STRATEGIES,
  SEED_POPULAR_SEARCHES,
  planRecovery,
  popularSearches,
  type PopularSearchInput,
  type RecoveryAttempt,
  type RecoveryStrategy,
} from './recovery.ts'

export {
  toLogEntry,
  zeroResultReport,
  type SearchQueryLogEntry,
  type ZeroResultRow,
} from './query-log.ts'

export {
  FACETS,
  SEARCH_INDEXES,
  SEARCH_SORTS,
  SearchInputError,
  type CollectionDocument,
  type ContentDocument,
  type Facet,
  type FacetDistribution,
  type FacetSelection,
  type FacetValue,
  type MinorUnits,
  type ProductDocument,
  type SearchDocument,
  type SearchIndex,
  type SearchQuery,
  type SearchResult,
  type SearchSort,
} from './types.ts'
