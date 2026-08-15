/**
 * §13.1 — the two screens that decide whether the search box gets used twice.
 *
 * > "Zero-result recovery (closest matches, popular products, gift finder
 * >  entry). Popular searches in the empty state."
 *
 * Both are pure functions of the query and the log, and both are here rather
 * than in a component, because the ladder below is a product decision with an
 * order to it — and an order encoded in JSX is an order that changes whenever
 * somebody refactors the JSX.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RECOVERY LADDER, AND WHY IT IS A LADDER
 *
 * A dead end says "0 results for X". Every rung below turns that into a page
 * with something on it, and they are tried in this order because each is a
 * smaller lie than the next:
 *
 *   1. **Drop the facets, keep the words.** The commonest zero-result cause is
 *      four filters, not a bad query. Showing "23 results without your filters"
 *      is exactly what the customer meant, and the page can say so honestly.
 *   2. **Expand synonyms.** "soft toy" when the catalogue says "teddy".
 *   3. **Drop the least specific term.** "vanilla candle gift" → "vanilla
 *      candle". The first word a customer types is usually the one they mean.
 *   4. **Bestsellers plus the gift finder.** No pretence that these match; the
 *      copy says so. §13.2's finder is the right destination for somebody whose
 *      words did not work, because it does not ask them for words at all.
 *
 * The ladder stops at the first rung that would return something. It never
 * silently substitutes: whatever rung is used, the page is told which one, so
 * "showing results for teddy instead" is a sentence the customer reads rather
 * than a swap they have to notice.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { hasNarrowingFacets } from './facets.ts'
import { expandTerms } from './synonyms.ts'
import { terms } from './normalise.ts'
import type { FacetSelection, SearchQuery } from './types.ts'

/** One rung of the ladder. */
export const RECOVERY_STRATEGIES = {
  DROP_FACETS: 'drop_facets',
  EXPAND_SYNONYMS: 'expand_synonyms',
  DROP_LAST_TERM: 'drop_last_term',
  FALLBACK_CONTENT: 'fallback_content',
} as const

export type RecoveryStrategy =
  (typeof RECOVERY_STRATEGIES)[keyof typeof RECOVERY_STRATEGIES]

/**
 * One attempt the caller should make, in order, until one returns hits.
 *
 * `explanation` is customer-facing copy, not a log line. §33.2 asks for the
 * problem *and* the remedy, and "No results for 'soft toy in stock under ₹500'.
 * Showing 23 results without your filters." is both.
 */
export type RecoveryAttempt = {
  readonly strategy: RecoveryStrategy
  readonly text: string
  readonly facets: FacetSelection
  readonly explanation: string
}

/**
 * The whole ladder for one failed query.
 *
 * Returns attempts the caller runs in order; the last rung is always
 * {@link RECOVERY_STRATEGIES.FALLBACK_CONTENT}, which runs no query at all —
 * it tells the page to render bestsellers and the gift-finder entry. That rung
 * is unconditional on purpose: a recovery that can itself come back empty is not
 * a recovery.
 */
export function planRecovery(query: SearchQuery): readonly RecoveryAttempt[] {
  const attempts: RecoveryAttempt[] = []

  if (hasNarrowingFacets(query.facets)) {
    attempts.push({
      strategy: RECOVERY_STRATEGIES.DROP_FACETS,
      text: query.text,
      facets: {},
      explanation:
        query.text === ''
          ? 'Nothing matches every filter you chose. Here is everything, unfiltered.'
          : `Nothing matches “${query.text}” with those filters. Showing “${query.text}” without them.`,
    })
  }

  const expansions = expandTerms(query.text).slice(1)
  const firstExpansion = expansions[0]
  if (firstExpansion !== undefined) {
    attempts.push({
      strategy: RECOVERY_STRATEGIES.EXPAND_SYNONYMS,
      text: firstExpansion,
      facets: {},
      explanation: `No results for “${query.text}”. Showing results for “${firstExpansion}”.`,
    })
  }

  const words = terms(query.text)
  if (words.length > 1) {
    const shortened = words.slice(0, -1).join(' ')
    attempts.push({
      strategy: RECOVERY_STRATEGIES.DROP_LAST_TERM,
      text: shortened,
      facets: {},
      explanation: `No results for “${query.text}”. Showing results for “${shortened}”.`,
    })
  }

  attempts.push({
    strategy: RECOVERY_STRATEGIES.FALLBACK_CONTENT,
    text: '',
    facets: {},
    explanation:
      query.text === ''
        ? 'Nothing here yet. Have a look at what people are buying, or let us help you choose.'
        : `We do not have anything for “${query.text}” yet. Here is what people are buying — ` +
          'or answer three questions and we will suggest something.',
  })

  return attempts
}

/* ── The empty state ──────────────────────────────────────────────────────── */

/**
 * §13.1's "popular searches in the empty state", derived from the log.
 *
 * **Only queries that returned something.** A popular search that leads to a
 * zero-result page is a suggestion the store made and then failed to honour,
 * which is worse than showing nothing — and the popular list is exactly where a
 * high-volume zero-result query would otherwise surface.
 *
 * `minimum_count` keeps a two-person coincidence off the home page, and it also
 * limits how far a single visitor's queries can influence what everyone else is
 * shown.
 */
export type PopularSearchInput = {
  readonly normalised: string
  readonly search_count: number
  readonly zero_result_count: number
}

export function popularSearches(
  rows: readonly PopularSearchInput[],
  options: { readonly limit: number; readonly minimum_count: number },
): readonly string[] {
  return rows
    .filter((row) => row.search_count >= options.minimum_count)
    .filter((row) => row.zero_result_count < row.search_count)
    .slice()
    .sort((a, b) => b.search_count - a.search_count || a.normalised.localeCompare(b.normalised))
    .slice(0, options.limit)
    .map((row) => row.normalised)
}

/**
 * The seed list, used before the log has anything in it.
 *
 * A launch-day store has no query history, and an empty "popular searches" rail
 * is a component that looks broken. These are the category words §6.4a says
 * carry the search volume — not the invented product names.
 */
export const SEED_POPULAR_SEARCHES: readonly string[] = Object.freeze([
  'personalised candle',
  'teddy bear with name',
  'anniversary gift',
  'gift hamper',
  'birthday gift for her',
  'photo mug',
])
