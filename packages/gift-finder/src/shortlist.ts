/**
 * §13.2 — the shortlist itself: scored, explained, and never silently widened.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SCORING TABLE IS THE PRODUCT
 *
 * Every weight below is a merchandising decision, so each one is stated with its
 * reason rather than tuned until the demo looked good:
 *
 *   occasion  +4   The customer named it first and it is the strongest signal.
 *                  A birthday gift that is not tagged birthday is off-brief.
 *   recipient +3   Strong, but weaker than occasion: a candle tagged `partner`
 *                  is still a plausible gift for a friend, whereas a Raksha
 *                  Bandhan hamper at a housewarming is not.
 *   mood      +2   Optional, so it refines rather than decides.
 *   personalisable +2  §1's positioning: personalisation is the reason this shop
 *                  exists, and a gift finder that ranks a plain candle above a
 *                  personalisable one is answering a different question.
 *   is_hero   +1   §11.2a's hero rule, as a tiebreak rather than a boost — it
 *                  reorders equals, it does not outrank a better match.
 *   rating    +1   Only above a review threshold. A 5.0 from one review is not
 *                  evidence, and letting it act like one is how the first
 *                  review a product receives decides its rank for a year.
 *
 * FILTER FIRST, THEN SCORE. Every answer still in the brief is a hard filter;
 * the weights above then order what survived and, just as importantly, write the
 * "because…" line on each card. The two jobs are separate on purpose — filtering
 * is what lets the page state honestly which part of the brief it could not
 * honour, and scoring is what makes the six it did find an ordered list rather
 * than a set.
 *
 * OUT OF STOCK IS SORTED DOWN, NOT HIDDEN — §11.3's rule. On a shortlist of six
 * that is very nearly the same as hiding, and that is the intent: the customer
 * came for a recommendation, not a catalogue. It stays in the ranking rather
 * than being filtered out so that a thin catalogue still fills the shortlist.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO CLOCK, NO RANDOMNESS. Two identical answer sets produce the identical
 * shortlist, which is what makes the shareable code of §13.2 honest: a link
 * shared with a friend shows them what the sender saw.
 */

import { BUDGET_BANDS, STEP_DEFINITIONS, STEPS, budgetBand, canBuildShortlist } from './steps.ts'
import {
  GiftFinderInputError,
  type Answers,
  type BudgetBand,
  type Candidate,
  type Relaxation,
  type Shortlist,
  type ShortlistEntry,
  type Step,
} from './types.ts'

export const WEIGHTS = Object.freeze({
  OCCASION: 4,
  RECIPIENT: 3,
  MOOD: 2,
  PERSONALISABLE: 2,
  HERO: 1,
  WELL_REVIEWED: 1,
  OUT_OF_STOCK: -6,
})

/** Below this, a rating average is not evidence and scores nothing. */
export const MIN_REVIEWS_FOR_RATING_BOOST = 5

/** Above this, a rating counts as "well reviewed". */
export const WELL_REVIEWED_THRESHOLD = 4.3

/** How many products §13.2's shortlist shows. */
export const SHORTLIST_SIZE = 6

/**
 * Score one candidate against one set of answers, with the reasons.
 *
 * Reasons are generated only for the things that actually scored, so the copy on
 * the card cannot claim a match that did not happen. That is the same rule the
 * PDP learned in Sprint 1, where "Adds ₹0 and 0 working days" was a manufactured
 * saving; an unearned "Perfect for a sibling" is the same failure.
 */
export function scoreCandidate(
  candidate: Candidate,
  answers: Answers,
): { readonly score: number; readonly reasons: readonly string[] } {
  let score = 0
  const reasons: string[] = []

  const occasion = answers[STEPS.OCCASION]
  if (occasion !== undefined && candidate.occasion.includes(occasion)) {
    score += WEIGHTS.OCCASION
    reasons.push(`Chosen for ${occasion.replace(/-/g, ' ')}`)
  }

  const recipient = answers[STEPS.RECIPIENT]
  if (recipient !== undefined && candidate.recipient.includes(recipient)) {
    score += WEIGHTS.RECIPIENT
    reasons.push(`Suits a ${recipient}`)
  }

  const mood = answers[STEPS.MOOD]
  if (mood !== undefined && candidate.mood.includes(mood)) {
    score += WEIGHTS.MOOD
    reasons.push(`${mood.charAt(0).toUpperCase()}${mood.slice(1)}`)
  }

  if (candidate.personalisable) {
    score += WEIGHTS.PERSONALISABLE
    reasons.push('Can carry a name or a photograph')
  }

  if (candidate.is_hero) {
    score += WEIGHTS.HERO
  }

  const average = candidate.rating_average
  if (
    average !== null &&
    candidate.rating_count >= MIN_REVIEWS_FOR_RATING_BOOST &&
    average >= WELL_REVIEWED_THRESHOLD
  ) {
    score += WEIGHTS.WELL_REVIEWED
    reasons.push(`Rated ${average.toFixed(1)} by ${String(candidate.rating_count)} buyers`)
  }

  if (!candidate.in_stock) {
    score += WEIGHTS.OUT_OF_STOCK
  }

  return { score, reasons }
}

/**
 * Build the shortlist, relaxing the brief in a stated order if it is too narrow.
 *
 * The ladder, and why it is in this order — each rung gives up the *least*
 * important thing still constraining the result:
 *
 *   1. **Mood.** Optional to begin with, and the customer may not have answered
 *      it at all.
 *   2. **Recipient.** Weaker than occasion, per the weights above.
 *   3. **Budget, one band wider.** Last, and deliberately so. Showing somebody
 *      something they said they could not afford is the relaxation most likely
 *      to feel like a bait — so it happens only when everything else has been
 *      given up, it moves exactly one band, and the page says so.
 *
 * Occasion is **never** relaxed. It is the question the customer answered first
 * and the one the whole screen is about; a Diwali shortlist containing a
 * Valentine's hamper is not a relaxed brief, it is a wrong answer.
 */
export function buildShortlist(
  candidates: readonly Candidate[],
  answers: Answers,
  options: { readonly size?: number } = {},
): Shortlist {
  if (!canBuildShortlist(answers)) {
    throw new GiftFinderInputError(
      'The shortlist needs the occasion, the recipient and the budget. Mood is optional (§13.2).',
    )
  }

  const size = options.size ?? SHORTLIST_SIZE
  const relaxations: Relaxation[] = []
  let brief: Answers = answers
  let band = budgetBand(answers[STEPS.BUDGET] as string)
  let matched = matching(candidates, brief, band)

  const ladder: readonly { readonly step: Step; readonly explanation: string }[] = [
    {
      step: STEPS.MOOD,
      explanation: 'We widened the feel you asked for — there was not enough that matched it.',
    },
    {
      step: STEPS.RECIPIENT,
      explanation:
        'We looked beyond gifts tagged for that person, keeping the occasion and your budget.',
    },
  ]

  for (const rung of ladder) {
    if (matched.length >= size) break
    if (brief[rung.step] === undefined) continue

    const widened = without(brief, rung.step)
    const widenedMatches = matching(candidates, widened, band)
    if (widenedMatches.length <= matched.length) continue

    brief = widened
    matched = widenedMatches
    relaxations.push({ dropped: rung.step, explanation: rung.explanation })
  }

  if (matched.length < size) {
    const wider = nextBandUp(band)
    if (wider !== null) {
      const widenedMatches = matching(candidates, brief, wider)
      if (widenedMatches.length > matched.length) {
        band = wider
        matched = widenedMatches
        relaxations.push({
          dropped: 'budget_widened',
          explanation:
            wider.max_minor === null
              ? 'We did not have enough at that budget, so this list has no upper limit.'
              : `We did not have enough at that budget, so this list goes up to ${wider.label.replace(/^Up to /, '')}.`,
        })
      }
    }
  }

  const entries = matched
    .map((candidate) => {
      // Scored against what the customer **actually answered**, not against the
      // relaxed brief. That difference is the point of relaxing rather than
      // ignoring: once the recipient filter is dropped, a gift that still
      // happens to be tagged for a sibling outranks one that is not, and the
      // card can still say "Suits a sibling" because it earned it.
      const { score, reasons } = scoreCandidate(candidate, answers)
      return {
        product_id: candidate.id,
        handle: candidate.handle,
        title: candidate.title,
        price_minor: candidate.price_minor,
        score,
        reasons,
      } satisfies ShortlistEntry
    })
    // Deterministic all the way down: score, then price ascending (the cheaper
    // of two equally good suggestions is the better suggestion), then handle —
    // so a shared link and the sender's screen cannot disagree.
    .sort(
      (a, b) => b.score - a.score || a.price_minor - b.price_minor || a.handle.localeCompare(b.handle),
    )
    .slice(0, size)

  return { answers, entries, relaxations, code: shortlistCode(answers) }
}

/**
 * Every answer still in the brief is a **hard filter**, and that is the whole
 * mechanism the ladder above operates on.
 *
 * The alternative — treating every answer as a score and never filtering — is
 * what produces the recommendation screen everyone distrusts: ask four
 * questions, then show six products, two of which plainly ignore an answer, with
 * no indication of which ones or why. Filtering first means the shortlist either
 * honours the brief or **says which part of it it could not honour**.
 */
function matching(
  candidates: readonly Candidate[],
  answers: Answers,
  band: BudgetBand,
): readonly Candidate[] {
  const occasion = answers[STEPS.OCCASION]
  const recipient = answers[STEPS.RECIPIENT]
  const mood = answers[STEPS.MOOD]

  return candidates.filter((candidate) => {
    if (occasion !== undefined && !candidate.occasion.includes(occasion)) return false
    if (recipient !== undefined && !candidate.recipient.includes(recipient)) return false
    if (mood !== undefined && !candidate.mood.includes(mood)) return false
    if (candidate.price_minor < band.min_minor) return false
    if (band.max_minor !== null && candidate.price_minor >= band.max_minor) return false
    return true
  })
}

/**
 * A copy of the brief with one answer removed.
 *
 * Removed, not set to `undefined`. `exactOptionalPropertyTypes` is on across the
 * repository, so the two are different things — and the second would make
 * `'mood' in brief` true for a question nobody answered, which is exactly the
 * distinction the instrumentation in `events.ts` depends on.
 */
function without(answers: Answers, step: Step): Answers {
  const copy: Partial<Record<Step, string>> = { ...answers }
  delete copy[step]
  return copy
}

function nextBandUp(band: BudgetBand): BudgetBand | null {
  const at = BUDGET_BANDS.findIndex((entry) => entry.value === band.value)
  return at === -1 ? null : (BUDGET_BANDS[at + 1] ?? null)
}

/* ── The shareable code ───────────────────────────────────────────────────── */

/** Every option value a step offers, flat, for the decoder. */
const STEP_VALUES: Readonly<Record<Step, readonly string[]>> = Object.freeze({
  occasion: valuesOf(STEPS.OCCASION),
  recipient: valuesOf(STEPS.RECIPIENT),
  budget: valuesOf(STEPS.BUDGET),
  mood: valuesOf(STEPS.MOOD),
})

function valuesOf(step: Step): readonly string[] {
  return Object.freeze(
    (STEP_DEFINITIONS.find((definition) => definition.step === step)?.options ?? []).map(
      (option) => option.value,
    ),
  )
}

/**
 * §13.2's "shareable shortlist URL", as a code derived from the answers.
 *
 * **Derived, not random.** A random id would need a database row before the
 * first share and a lookup on every open; a derived code makes the URL
 * self-describing, so `/gift-finder/s/birthday-sibling-under-1000-warm` renders
 * from the code alone and is cacheable at the edge like any other page.
 *
 * It carries **no identifier of any kind** — no customer, no session, no
 * timestamp. A gift shortlist is shared by the person choosing the gift with
 * somebody else in the same family; a link that leaks who was shopping, or when,
 * is a privacy problem invented for no benefit.
 *
 * Answers appear in step order, so the same brief always produces the same code
 * regardless of the order the questions were answered in.
 */
export function shortlistCode(answers: Answers): string {
  return [
    answers[STEPS.OCCASION],
    answers[STEPS.RECIPIENT],
    answers[STEPS.BUDGET],
    answers[STEPS.MOOD],
  ]
    .filter((part): part is string => part !== undefined && part !== '')
    .join('-')
}

/**
 * Read a code back into answers.
 *
 * Refuses anything it cannot fully account for. A code that half-parses would
 * render a shortlist for a brief nobody chose, under a URL that claims
 * otherwise — and the recipient of the link has no way to notice.
 */
export function decodeShortlistCode(code: string): Answers {
  let remaining = code
  const answers: Partial<Record<Step, string>> = {}

  for (const step of [STEPS.OCCASION, STEPS.RECIPIENT, STEPS.BUDGET, STEPS.MOOD] as const) {
    if (remaining === '') break

    // Longest first: `under-500` and `under-5000` share a prefix. The general
    // case is what matters — the next option added will not be checked by hand.
    const candidates = [...STEP_VALUES[step]].sort((a, b) => b.length - a.length)
    const matchedValue = candidates.find(
      (value) => remaining === value || remaining.startsWith(`${value}-`),
    )
    if (matchedValue === undefined) continue

    answers[step] = matchedValue
    remaining = remaining.slice(matchedValue.length).replace(/^-/, '')
  }

  if (remaining !== '') {
    throw new GiftFinderInputError(
      `\`${code}\` is not a shortlist code this build understands (\`${remaining}\` was left over). ` +
        'Codes are derived from the answers, so an unparseable one is a link from a different ' +
        'version of the finder rather than a corrupted id — send the customer to the first question.',
    )
  }

  return answers
}
