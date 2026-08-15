import { Module } from '@medusajs/framework/utils'

import DiscoveryModuleService from './service'

/**
 * The discovery module — roadmap epic **E9**.
 *
 * | Table | § | Why it exists |
 * |---|---|---|
 * | `search_query_log` | §28.4, §13.1 | "Zero-result queries are a product roadmap." The engine logs nothing about search, and Meilisearch's own analytics cannot be joined to our catalogue |
 * | `gift_finder_shortlist` | §13.2 | Which briefs return a thin shortlist, and which relaxations fire — a catalogue gap with a name on it |
 *
 * Neither table is on a customer's critical path. That is deliberate and it is
 * what lets the search route treat a failed log write as a warning rather than as
 * an error: §27.2's graceful-degradation rule applied to our own analytics.
 *
 * The **rules** live in `@tmm/search` and `@tmm/gift-finder`. This module reads
 * and writes rows — the same division the catalogue module uses (§4.2), and the
 * reason the Postgres fallback and Meilisearch cannot disagree about what a query
 * means.
 *
 * This file is the module's ONLY public surface (§4.2).
 */
export const DISCOVERY_MODULE = 'discovery'

export default Module(DISCOVERY_MODULE, {
  service: DiscoveryModuleService,
})

export { GiftFinderShortlist } from './models/gift-finder-shortlist'
export { SearchQueryLog } from './models/search-query-log'
