/**
 * §13.1 — turning what somebody typed into what the engine is asked.
 *
 * Every search entry point calls {@link normaliseQuery} first: the store route,
 * the Postgres fallback, and the `search_query_log` writer. That last one is the
 * reason normalisation lives here rather than being left to the engine.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE LOG NEEDS THE SAME NORMALISATION THE QUERY GOT
 *
 * §28.4 calls the zero-result log "the cheapest merchandising insight
 * available", and §13.1 agrees: zero-result queries are a product roadmap. That
 * only holds if the report groups. `Teddy Bear`, `teddy bear` and `teddy  bear`
 * are one insight and three rows, and by the time anyone reads the report the
 * top of it is noise. Normalising at the boundary — once, before both the search
 * and the log — is what makes "47 people searched for something we do not sell"
 * a sentence somebody can act on.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO STEMMING HERE. Meilisearch handles typo tolerance and prefix matching, and
 * a hand-rolled stemmer would fight it. This does the things the engine cannot
 * do for us: fold case and accents identically for search *and* logging, bound
 * the length, and decide what counts as an empty query.
 */

import { SearchInputError } from './types.ts'

/**
 * The longest query we will run.
 *
 * Not a security control — the rate limiter is that. This is a relevance
 * control: past roughly a dozen words a query is a pasted sentence, and running
 * it produces either nothing or noise. It is truncated rather than refused
 * because refusing gives the customer an error where they expected results, and
 * §33.2 asks for a remedy rather than a rejection.
 */
export const MAX_QUERY_LENGTH = 120

/** Below this, a query is treated as empty — one character matches everything. */
export const MIN_QUERY_LENGTH = 2

/**
 * Characters that must not survive into a query or a log row.
 *
 * C0 and C1 controls, DEL, the zero-width family (`U+200B`–`U+200F`) and the
 * BOM. Written as escapes rather than as the literal characters on purpose:
 * literal zero-width characters in source are invisible in a diff, and an editor
 * or a formatter is free to normalise them away without anyone noticing that the
 * regex stopped matching what it claims to match.
 */
const INVISIBLE_CHARACTERS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\uFEFF]/gu

/**
 * Fold a raw input into the canonical form used for searching *and* logging.
 *
 * Deliberately lossy and deliberately stable:
 *
 *   - **Unicode NFKD first**, so a full-width or ligature form of a word is the
 *     same word and every accent is decomposed. Combining marks are then
 *     stripped, so `café` and `cafe` are one query — Indian keyboards produce
 *     both and the customer means the same thing by each. NFK**D** rather than
 *     NFKC precisely because the composed form keeps `é` as one codepoint, which
 *     no mark-stripping regex can then see.
 *   - **Whitespace collapsed before invisibles are removed**, and that order is
 *     load-bearing. A tab is a control character *and* a word separator; strip
 *     it first and `TEDDY\tBEAR` folds to `teddybear`, which groups with
 *     nothing. Collapsing first turns it into a space, and only the invisibles
 *     that are *not* whitespace are then deleted.
 *   - **Control and zero-width characters removed.** A pasted query from a chat
 *     app arrives carrying them, and they are invisible in the log, which makes
 *     two apparently identical rows refuse to group.
 *   - **Lower-cased last**, after the marks are gone, so the casing rule applies
 *     to the folded form rather than to whatever arrived.
 *
 * Punctuation is *kept*. "5-inch" and "gift box (large)" are real queries, and
 * the engine tokenises them better than a blanket strip would.
 */
export function normaliseQuery(raw: string): string {
  const folded = raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/gu, ' ')
    .replace(INVISIBLE_CHARACTERS, '')
    // A removed zero-width character can leave two spaces adjacent.
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()

  return folded.length > MAX_QUERY_LENGTH
    ? // Cut at a word boundary rather than mid-word: a truncated word becomes a
      // prefix search for a word nobody typed, which is worse than dropping it.
      folded.slice(0, MAX_QUERY_LENGTH).replace(/\s+\S*$/u, '')
    : folded
}

/**
 * Is this query one the engine should be asked at all?
 *
 * An empty or one-character query is **browse**, not error and not zero results.
 * §13.1's empty state shows popular searches, and returning "no results for 'a'"
 * instead is the version of that screen that teaches customers not to use the
 * search box.
 */
export function isBrowseQuery(normalised: string): boolean {
  return normalised.length < MIN_QUERY_LENGTH
}

/**
 * Split a normalised query into terms, for synonym expansion and for the
 * fallback's `ILIKE`/trigram construction.
 *
 * Splits on whitespace only — not on punctuation — for the reason above.
 */
export function terms(normalised: string): readonly string[] {
  return normalised === '' ? [] : normalised.split(' ')
}

/**
 * Assert an integer within bounds, for `page` and `per_page`.
 *
 * Exists because both arrive as strings from a query parameter, and
 * `Number('12abc')` is `NaN` while `parseInt('12abc')` is `12`. Neither silent
 * outcome is acceptable at a public boundary: the first paginates to page `NaN`
 * and the second honours a query nobody wrote.
 */
export function parseBoundedInteger(
  raw: string | number | undefined,
  bounds: {
    readonly name: string
    readonly min: number
    readonly max: number
    readonly fallback: number
  },
): number {
  if (raw === undefined || raw === '') return bounds.fallback

  const value = typeof raw === 'number' ? raw : Number(raw)

  if (!Number.isInteger(value)) {
    throw new SearchInputError(
      `\`${bounds.name}\` must be a whole number; received "${String(raw)}".`,
    )
  }
  if (value < bounds.min || value > bounds.max) {
    throw new SearchInputError(
      `\`${bounds.name}\` must be between ${String(bounds.min)} and ${String(bounds.max)}; ` +
        `received ${String(value)}. The ceiling is a cost control: an unbounded page size lets ` +
        'one request read the whole index.',
    )
  }
  return value
}
