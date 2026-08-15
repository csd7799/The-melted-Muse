/**
 * §13.1 — the curated synonym dictionary.
 *
 * > "Curated synonyms ('soft toy' → teddy, 'smell' → scent)."
 *
 * Two consumers, and they need different shapes of the same fact:
 *
 *   1. **Meilisearch**, which takes a one-to-many map and applies it at query
 *      time. {@link meilisearchSynonyms} produces it.
 *   2. **The Postgres fallback** (§14, §27.2), which has no synonym engine at
 *      all. {@link expandTerms} does the expansion by hand so a degraded search
 *      is still a search that understands "soft toy".
 *
 * Both read the same table below, which is the whole point: a synonym that works
 * only while Meilisearch is up is a synonym that disappears exactly when search
 * quality matters most.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SOURCE FILE AND NOT AN ADMIN SCREEN
 *
 * A synonym is a merchandising decision with a blast radius: "candle" → "diya"
 * changes what a third of the catalogue matches. Same reasoning as
 * `TAG_VOCABULARY` in `@tmm/catalogue` — a reviewed change to a file, not a row
 * somebody types into a form at 11pm during a festive rush.
 *
 * The list is seeded from what the business actually sells and from the language
 * §6.4a warns about: invented product names have no search volume, so the
 * *category* words are what customers type.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * One equivalence class. Every member matches every other member.
 *
 * `canonical` is not privileged at query time — it exists so a report can say
 * "312 searches for the teddy class" rather than listing nine spellings.
 */
export type SynonymSet = {
  readonly canonical: string
  readonly members: readonly string[]
}

/**
 * §13.1's dictionary.
 *
 * Multi-word members are deliberate and are the reason expansion is phrase-aware
 * rather than word-by-word: "soft toy" must not expand "soft" on its own, or a
 * search for "soft cotton t-shirt" starts returning teddy bears.
 */
export const SYNONYM_SETS: readonly SynonymSet[] = Object.freeze([
  { canonical: 'teddy', members: ['teddy', 'teddy bear', 'soft toy', 'stuffed toy', 'plush', 'soft toys'] },
  { canonical: 'scent', members: ['scent', 'smell', 'fragrance', 'aroma', 'perfume', 'notes'] },
  { canonical: 'candle', members: ['candle', 'candles', 'soy candle', 'scented candle', 'jar candle'] },
  { canonical: 'hamper', members: ['hamper', 'gift box', 'gift set', 'gift basket', 'combo', 'bundle'] },
  { canonical: 'personalised', members: ['personalised', 'personalized', 'customised', 'customized', 'custom', 'name print', 'photo print'] },
  { canonical: 't-shirt', members: ['t-shirt', 'tshirt', 't shirt', 'tee', 'printed shirt'] },
  { canonical: 'mug', members: ['mug', 'cup', 'coffee mug'] },
  { canonical: 'anniversary', members: ['anniversary', 'wedding anniversary', 'marriage anniversary'] },
  { canonical: 'birthday', members: ['birthday', 'bday', 'birth day'] },
  { canonical: 'diwali', members: ['diwali', 'deepavali', 'divali', 'festival of lights'] },
  { canonical: 'raksha-bandhan', members: ['raksha bandhan', 'rakhi', 'rakshabandhan'] },
  { canonical: 'valentines', members: ['valentines', "valentine's", 'valentine', 'vday'] },
  { canonical: 'housewarming', members: ['housewarming', 'house warming', 'griha pravesh', 'new home'] },
])

/**
 * `word → replacements`, the shape Meilisearch's `synonyms` setting takes.
 *
 * Symmetric by construction: every member maps to every *other* member of its
 * set. Meilisearch does not infer the reverse direction, and a one-way synonym
 * is the classic version of this bug — "soft toy" finds teddies, "teddy" does
 * not find the product whose description only says "soft toy".
 *
 * A word appearing in two sets accumulates both sets' members rather than the
 * second overwriting the first. `bundle` is exactly that case today: it is a
 * hamper to a customer and an `attribute` tag to the catalogue.
 */
export function meilisearchSynonyms(): Record<string, readonly string[]> {
  const map = new Map<string, Set<string>>()

  for (const set of SYNONYM_SETS) {
    for (const member of set.members) {
      const others = map.get(member) ?? new Set<string>()
      for (const other of set.members) {
        if (other !== member) others.add(other)
      }
      map.set(member, others)
    }
  }

  return Object.fromEntries([...map].map(([word, others]) => [word, [...others].sort()]))
}

/**
 * Expand a normalised query into every phrasing that should match it.
 *
 * Returns the original first, then one alternative per substitution, longest
 * phrase first so "soft toy" is consumed before "toy" could be. Used by the
 * Postgres fallback to build an `OR` of `ILIKE`/similarity clauses.
 *
 * **Bounded on purpose.** A three-word query where each word sits in a
 * six-member set is 216 combinations, which is a query plan nobody wants. Only
 * one phrase is substituted per alternative — enough to rescue the common case
 * ("soft toy for sister"), and never enough to produce a combinatorial fan-out.
 */
export function expandTerms(normalised: string): readonly string[] {
  if (normalised === '') return []

  const alternatives: string[] = [normalised]
  const seen = new Set<string>([normalised])

  // Longest phrases first: a set containing both "teddy" and "teddy bear" must
  // try the two-word member against the query before the one-word member can
  // match half of it.
  const byLength = SYNONYM_SETS.flatMap((set) =>
    set.members.map((member) => ({ member, members: set.members })),
  ).sort((a, b) => b.member.length - a.member.length)

  for (const { member, members } of byLength) {
    if (!containsPhrase(normalised, member)) continue

    for (const replacement of members) {
      if (replacement === member) continue
      const candidate = replacePhrase(normalised, member, replacement)
      if (!seen.has(candidate)) {
        seen.add(candidate)
        alternatives.push(candidate)
      }
    }
  }

  return alternatives
}

/**
 * The canonical name of every synonym class a query touches.
 *
 * This is what `search_query_log` groups by for the merchandising report
 * (§28.4). "Forty people searched the teddy class and thirty of them got
 * nothing" is a buying decision; forty rows of near-identical strings is not.
 */
export function synonymClasses(normalised: string): readonly string[] {
  const classes = new Set<string>()
  for (const set of SYNONYM_SETS) {
    if (set.members.some((member) => containsPhrase(normalised, member))) {
      classes.add(set.canonical)
    }
  }
  return [...classes].sort()
}

/**
 * Whole-phrase containment.
 *
 * Word-boundary anchored rather than a bare `includes`, because `includes`
 * matches "cup" inside "cupboard" and "tee" inside "canteen". Boundaries are
 * checked against the surrounding characters rather than with a constructed
 * `RegExp`, so a member containing a regex metacharacter — `valentine's` today,
 * anything tomorrow — cannot change the pattern's meaning.
 */
function containsPhrase(haystack: string, phrase: string): boolean {
  return phraseIndex(haystack, phrase) !== -1
}

function phraseIndex(haystack: string, phrase: string): number {
  let from = 0
  for (;;) {
    const at = haystack.indexOf(phrase, from)
    if (at === -1) return -1

    const before = at === 0 ? ' ' : (haystack[at - 1] ?? ' ')
    const afterAt = at + phrase.length
    const after = afterAt >= haystack.length ? ' ' : (haystack[afterAt] ?? ' ')

    if (!isWordCharacter(before) && !isWordCharacter(after)) return at
    from = at + 1
  }
}

function isWordCharacter(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char)
}

function replacePhrase(haystack: string, phrase: string, replacement: string): string {
  const at = phraseIndex(haystack, phrase)
  if (at === -1) return haystack
  return `${haystack.slice(0, at)}${replacement}${haystack.slice(at + phrase.length)}`
}
