/**
 * §13.2 — the four questions, in order.
 *
 * > "Rule-based gift finder: occasion → recipient → budget → optional mood.
 * >  Shareable shortlist URL. Instrumented by step."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY RULE-BASED, AND WHY THAT IS NOT A COMPROMISE
 *
 * The roadmap prints **rule-based** in bold, and the reason is worth stating
 * because "add a recommendation model" is the first suggestion anyone makes
 * about this screen. A launch catalogue has no behavioural data to learn from,
 * so a model would be trained on nothing and would produce, in practice, a
 * shuffled bestsellers list with an unexplainable order. The rules below are
 * explainable to the owner, tunable by the owner, testable at a boundary, and
 * correct on day one with four products in the catalogue.
 *
 * THE FOURTH QUESTION IS OPTIONAL AND STAYS OPTIONAL. §13.2 makes mood optional
 * and the instrumentation exists to find out whether anyone answers it. Every
 * additional required step costs completions; a step whose answer changes the
 * shortlist for only some customers should not be able to block the shortlist
 * for all of them.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE OPTION LISTS ARE A SUBSET OF §21.2's TAG VOCABULARY, and
 * `catalogue-parity.test.ts` fails if they ever stop being one. A finder option
 * with no corresponding tag is a question that can only ever return nothing —
 * the most expensive kind of empty state, because the customer answered three
 * questions to reach it.
 */

import { GiftFinderInputError, type BudgetBand, type Step, type StepDefinition } from './types.ts'

/** The step order §13.2 prints. Not alphabetical, not configurable. */
export const STEPS = {
  OCCASION: 'occasion',
  RECIPIENT: 'recipient',
  BUDGET: 'budget',
  MOOD: 'mood',
} as const

export const STEP_ORDER: readonly Step[] = Object.freeze([
  STEPS.OCCASION,
  STEPS.RECIPIENT,
  STEPS.BUDGET,
  STEPS.MOOD,
])

/**
 * §13.2's budget bands.
 *
 * `max_minor` is **exclusive**, and every boundary here is also a boundary of
 * `@tmm/search`'s `PRICE_BANDS`. That alignment is not cosmetic: the shortlist
 * page links to the equivalent filtered search, and a budget of "up to ₹1,000"
 * that maps onto no facet value is a link that silently shows a different set of
 * products than the shortlist did.
 *
 * `open` is the "no limit" answer. It is a real answer rather than a skipped
 * question — somebody buying an anniversary gift may genuinely not have a
 * ceiling, and forcing them to pick one narrows the shortlist for no reason.
 */
export const BUDGET_BANDS: readonly BudgetBand[] = Object.freeze([
  { value: 'under-500', label: 'Up to ₹500', min_minor: 0, max_minor: 50_000 },
  { value: 'under-1000', label: 'Up to ₹1,000', min_minor: 0, max_minor: 100_000 },
  { value: 'under-2000', label: 'Up to ₹2,000', min_minor: 0, max_minor: 200_000 },
  { value: 'under-5000', label: 'Up to ₹5,000', min_minor: 0, max_minor: 500_000 },
  { value: 'open', label: 'No limit', min_minor: 0, max_minor: null },
])

/**
 * The questions, with the copy the storefront renders.
 *
 * Copy lives here rather than in the component for the same reason the recovery
 * ladder does: it is a product decision, and §33.2's "state the problem and the
 * remedy" applies to a question as much as to an error. "Who is it for?" with a
 * `skippable` flag is a contract the UI must honour, not a hint.
 */
export const STEP_DEFINITIONS: readonly StepDefinition[] = Object.freeze([
  {
    step: STEPS.OCCASION,
    question: 'What is the occasion?',
    skippable: false,
    options: Object.freeze([
      { value: 'birthday', label: 'Birthday' },
      { value: 'anniversary', label: 'Anniversary' },
      { value: 'wedding', label: 'Wedding' },
      { value: 'diwali', label: 'Diwali' },
      { value: 'raksha-bandhan', label: 'Raksha Bandhan' },
      { value: 'valentines', label: "Valentine's Day" },
      { value: 'housewarming', label: 'Housewarming' },
      { value: 'thank-you', label: 'Thank you' },
      { value: 'congratulations', label: 'Congratulations' },
      { value: 'just-because', label: 'Just because' },
    ]),
  },
  {
    step: STEPS.RECIPIENT,
    question: 'Who is it for?',
    skippable: false,
    options: Object.freeze([
      { value: 'partner', label: 'Partner' },
      { value: 'mother', label: 'Mother' },
      { value: 'father', label: 'Father' },
      { value: 'sibling', label: 'Sibling' },
      { value: 'friend', label: 'Friend' },
      { value: 'colleague', label: 'Colleague' },
      { value: 'couple', label: 'A couple' },
      { value: 'self', label: 'Myself' },
    ]),
  },
  {
    step: STEPS.BUDGET,
    question: 'What would you like to spend?',
    skippable: false,
    options: Object.freeze(
      BUDGET_BANDS.map((band) => ({ value: band.value, label: band.label })),
    ),
  },
  {
    step: STEPS.MOOD,
    /** §13.2's optional fourth question. */
    question: 'Any particular feel? (optional)',
    skippable: true,
    options: Object.freeze([
      { value: 'calming', label: 'Calming' },
      { value: 'fresh', label: 'Fresh' },
      { value: 'warm', label: 'Warm' },
      { value: 'sweet', label: 'Sweet' },
      { value: 'floral', label: 'Floral' },
      { value: 'woody', label: 'Woody' },
      { value: 'festive', label: 'Festive' },
    ]),
  },
])

export function stepDefinition(step: Step): StepDefinition {
  const definition = STEP_DEFINITIONS.find((entry) => entry.step === step)
  if (definition === undefined) {
    throw new GiftFinderInputError(`\`${step}\` is not one of §13.2's steps.`)
  }
  return definition
}

/** Is `value` an answer this step accepts? */
export function isValidAnswer(step: Step, value: string): boolean {
  return stepDefinition(step).options.some((option) => option.value === value)
}

/**
 * Throw unless every answer present is one the step offers.
 *
 * Called at the store route's boundary. An unrecognised answer is refused rather
 * than ignored: ignoring it produces a shortlist for a question the customer did
 * not answer, and the "because you said…" copy on the result page would then be
 * describing choices they never made.
 */
export function assertValidAnswers(answers: Readonly<Record<string, string | undefined>>): void {
  for (const [step, value] of Object.entries(answers)) {
    if (value === undefined) continue

    if (!(STEP_ORDER as readonly string[]).includes(step)) {
      throw new GiftFinderInputError(
        `\`${step}\` is not one of §13.2's steps (${STEP_ORDER.join(' → ')}).`,
      )
    }
    if (!isValidAnswer(step as Step, value)) {
      throw new GiftFinderInputError(
        `\`${value}\` is not an option for the \`${step}\` question. ` +
          `Offered: ${stepDefinition(step as Step).options.map((option) => option.value).join(', ')}.`,
      )
    }
  }
}

/**
 * The next question to ask, or `null` when the shortlist can be built.
 *
 * The optional step is *offered* — it is returned like any other — but
 * {@link canBuildShortlist} does not wait for it. That is the difference between
 * "optional" and "last", and conflating them is how an optional question quietly
 * becomes mandatory.
 */
export function nextStep(answers: Readonly<Partial<Record<Step, string>>>): Step | null {
  return STEP_ORDER.find((step) => answers[step] === undefined) ?? null
}

/** Every required question answered? Mood is not required (§13.2). */
export function canBuildShortlist(answers: Readonly<Partial<Record<Step, string>>>): boolean {
  return STEP_DEFINITIONS.filter((definition) => !definition.skippable).every(
    (definition) => answers[definition.step] !== undefined,
  )
}

/**
 * How far through the customer is, for the progress indicator.
 *
 * Denominator counts the **required** steps only. A progress bar that reads 3/4
 * when the customer is finished is a bar that tells them they are not.
 */
export function progress(answers: Readonly<Partial<Record<Step, string>>>): {
  readonly answered: number
  readonly required: number
} {
  const required = STEP_DEFINITIONS.filter((definition) => !definition.skippable)
  return {
    answered: required.filter((definition) => answers[definition.step] !== undefined).length,
    required: required.length,
  }
}

/** The band a budget answer names. */
export function budgetBand(value: string): BudgetBand {
  const band = BUDGET_BANDS.find((entry) => entry.value === value)
  if (band === undefined) {
    throw new GiftFinderInputError(
      `\`${value}\` is not a budget band. Offered: ${BUDGET_BANDS.map((entry) => entry.value).join(', ')}.`,
    )
  }
  return band
}
