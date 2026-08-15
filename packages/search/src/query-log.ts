/**
 * §28.4 / §13.1 — `search_query_log`, "the cheapest merchandising insight
 * available".
 *
 * §13.1's claim is the one worth building for: **zero-result queries are a
 * product roadmap.** Forty people a week searching "gift for boss" is either a
 * missing tag or a missing product, and either way it is a decision somebody can
 * make on Monday morning for the cost of writing a row.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS LOG DELIBERATELY DOES NOT CONTAIN
 *
 * On a personalisation store the search box receives **people's names**. A
 * customer looking for the teddy they will have embroidered types the recipient's
 * name into it, and §30.3 is explicit that personalisation data is sensitive
 * precisely because uploads and names frequently concern children.
 *
 * So: no `customer_id`, ever. The row carries a **salted session hash**, not an
 * identifier, and the hash exists only so "one visitor searching forty times"
 * can be told apart from "forty visitors" in the report. That distinction is the
 * entire analytical value of knowing anything about the searcher, and it is
 * available without knowing who they are.
 *
 * The query text itself is kept, because a zero-result report with the queries
 * removed is not a report. It is subject to the same retention job as everything
 * else (§30.3) and never joins to a customer record.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { normaliseQuery } from './normalise.ts'
import { synonymClasses } from './synonyms.ts'
import type { FacetSelection, SearchIndex } from './types.ts'

/** One row destined for `search_query_log`. */
export type SearchQueryLogEntry = {
  readonly index: SearchIndex
  /** The raw input, kept for the "what did they actually type" question. */
  readonly raw: string
  /** {@link normaliseQuery}'s output. **This is what the report groups by.** */
  readonly normalised: string
  /** Canonical synonym classes touched, so the report can group a level higher. */
  readonly synonym_classes: readonly string[]
  readonly facets: FacetSelection
  readonly result_count: number
  /** Whether the answer came from Meilisearch or the degraded Postgres path (§14). */
  readonly served_by: 'index' | 'database_fallback'
  /** Did the customer click a result? Written by a follow-up call, null until then. */
  readonly clicked_position: number | null
  /** A salted hash of the session, never a customer id. See the header. */
  readonly session_hash: string | null
  readonly occurred_at: Date
}

/**
 * Build a log row.
 *
 * Takes `occurred_at` as a parameter rather than reading the clock — the same
 * no-clock rule the rest of the domain packages follow, and the reason this is
 * testable at a boundary.
 *
 * Returns `null` for a browse query. An empty search box that receives a
 * keystroke and then a backspace would otherwise write two rows saying nothing,
 * and on an instant-search field that is most of the traffic.
 */
export function toLogEntry(input: {
  readonly index: SearchIndex
  readonly raw: string
  readonly facets: FacetSelection
  readonly result_count: number
  readonly served_by: 'index' | 'database_fallback'
  readonly session_hash: string | null
  readonly occurred_at: Date
}): SearchQueryLogEntry | null {
  const normalised = normaliseQuery(input.raw)
  if (normalised === '') return null

  return {
    index: input.index,
    raw: input.raw,
    normalised,
    synonym_classes: synonymClasses(normalised),
    facets: input.facets,
    result_count: input.result_count,
    served_by: input.served_by,
    clicked_position: null,
    session_hash: input.session_hash,
    occurred_at: input.occurred_at,
  }
}

/* ── The report ───────────────────────────────────────────────────────────── */

/** One line of the merchandising report. */
export type ZeroResultRow = {
  readonly normalised: string
  readonly searches: number
  /** Distinct sessions, so one frustrated visitor is not forty data points. */
  readonly sessions: number
  readonly synonym_classes: readonly string[]
}

/**
 * Group a window of log rows into §13.1's roadmap.
 *
 * Sorted by **distinct sessions first**, not by raw count. A single person
 * retrying the same words eight times is one unmet need; eight people typing it
 * once each is eight. Sorting by the raw count puts the first case at the top of
 * the report and sends the owner shopping for a product one visitor wanted.
 *
 * Rows served by the database fallback are excluded: a zero-result during a
 * Meilisearch outage says nothing about the catalogue, and letting those into
 * the report means every outage generates a fictitious product roadmap.
 */
export function zeroResultReport(
  rows: readonly SearchQueryLogEntry[],
  options: { readonly limit: number },
): readonly ZeroResultRow[] {
  const grouped = new Map<
    string,
    { searches: number; sessions: Set<string>; classes: Set<string> }
  >()

  for (const row of rows) {
    if (row.result_count > 0) continue
    if (row.served_by === 'database_fallback') continue

    const bucket = grouped.get(row.normalised) ?? {
      searches: 0,
      sessions: new Set<string>(),
      classes: new Set<string>(),
    }
    bucket.searches += 1
    // A null session hash counts as its own anonymous visitor rather than being
    // dropped: undercounting sessions would flatter the "one person" reading,
    // which is the direction that hides a real signal.
    bucket.sessions.add(row.session_hash ?? `anon:${String(bucket.searches)}`)
    for (const className of row.synonym_classes) bucket.classes.add(className)
    grouped.set(row.normalised, bucket)
  }

  return [...grouped]
    .map(([normalised, bucket]) => ({
      normalised,
      searches: bucket.searches,
      sessions: bucket.sessions.size,
      synonym_classes: [...bucket.classes].sort(),
    }))
    .sort(
      (a, b) =>
        b.sessions - a.sessions ||
        b.searches - a.searches ||
        a.normalised.localeCompare(b.normalised),
    )
    .slice(0, options.limit)
}
