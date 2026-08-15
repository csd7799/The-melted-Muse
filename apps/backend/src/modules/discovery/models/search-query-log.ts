import { model } from '@medusajs/framework/utils'

/**
 * `search_query_log` — §28.4, "the cheapest merchandising insight available",
 * and §13.1's claim that **zero-result queries are a product roadmap**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS TABLE DELIBERATELY DOES NOT HOLD
 *
 * On a personalisation store the search box receives **people's names** — the
 * recipient whose name will be embroidered on the teddy — and §30.3 notes that
 * uploads, and by extension personalisation data, frequently concern children.
 *
 * So there is no `customer_id` column, and there is no plan to add one. The row
 * carries a **salted session hash**, which exists for exactly one purpose: to
 * tell "one visitor searching forty times" apart from "forty visitors". That
 * distinction is the entire analytical value of knowing anything about the
 * searcher, and it is available without knowing who they are.
 *
 * The query text itself is kept, because a zero-result report with the queries
 * removed is not a report. It is subject to the §30.3 retention job like
 * everything else, and it never joins to a customer record.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/search/src/query-log.ts — the row builder and the report
 */
export const SearchQueryLog = model.define('search_query_log', {
  id: model.id().primaryKey(),

  /** Which §14 index was asked. */
  index: model.enum(['products', 'collections', 'content']).default('products'),

  /** Exactly what was typed. Kept for the "what did they actually write" question. */
  raw: model.text(),

  /**
   * `normaliseQuery`'s output. **This is what the report groups by**, and the
   * reason normalisation lives in the domain package rather than being left to
   * Meilisearch: `Teddy Bear`, `teddy bear` and `teddy  bear` are one insight,
   * and three rows make the top of the report noise.
   */
  normalised: model.text(),

  /**
   * Canonical synonym classes the query touched, so the report can group one
   * level higher than the string — "the teddy class" rather than nine spellings.
   */
  synonym_classes: model.json(),

  /** The facet selection in force. A zero-result with four filters is a different finding. */
  facets: model.json(),

  result_count: model.number(),

  /**
   * Whether Meilisearch answered or the Postgres fallback did (§14, §27.2).
   *
   * The report excludes fallback rows: a zero-result during an outage says
   * nothing about the catalogue, and letting those in means every outage
   * generates a fictitious product roadmap.
   */
  served_by: model.enum(['index', 'database_fallback']).default('index'),

  /** Which result was clicked, if any. Written by a follow-up call; null until then. */
  clicked_position: model.number().nullable(),

  /** A salted hash of the session. **Never a customer id** — see the header. */
  session_hash: model.text().nullable(),

  occurred_at: model.dateTime(),
})

export default SearchQueryLog
