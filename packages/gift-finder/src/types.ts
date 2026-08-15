/**
 * `@tmm/gift-finder` — the shared vocabulary.
 *
 * Roadmap **E9**, §13.2. As everywhere else in `packages/`, the product shape
 * below is a projection rather than a database row: a rule that takes a Medusa
 * entity is a rule that needs a database to test.
 */

/** Integer paise (§43.4). */
export type MinorUnits = number

export type Step = 'occasion' | 'recipient' | 'budget' | 'mood'

export type StepOption = {
  readonly value: string
  readonly label: string
}

export type StepDefinition = {
  readonly step: Step
  readonly question: string
  /** §13.2 makes exactly one step optional. See `steps.ts`. */
  readonly skippable: boolean
  readonly options: readonly StepOption[]
}

/** A budget answer. `max_minor` is exclusive; `null` means no ceiling. */
export type BudgetBand = {
  readonly value: string
  readonly label: string
  readonly min_minor: MinorUnits
  readonly max_minor: MinorUnits | null
}

/** What the customer has answered so far. Every field optional — a partial run is normal. */
export type Answers = Readonly<Partial<Record<Step, string>>>

/**
 * What a rule is allowed to know about a candidate product.
 *
 * Deliberately the same shape family as `@tmm/catalogue`'s `CatalogueProduct`
 * and `@tmm/search`'s index document, because all three answer versions of the
 * same question. It is not shared as a type, because sharing it would make this
 * package depend on one of them at runtime, and a finder that must load the
 * catalogue rules to draw its first question cannot be a static page.
 */
export type Candidate = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly price_minor: MinorUnits
  readonly in_stock: boolean
  readonly personalisable: boolean
  readonly is_hero: boolean
  readonly occasion: readonly string[]
  readonly recipient: readonly string[]
  readonly mood: readonly string[]
  readonly rating_average: number | null
  readonly rating_count: number
}

/**
 * One product on the shortlist, with the reasons it is there.
 *
 * `reasons` is customer-facing and is the entire argument for a rule-based
 * finder: "Personalisable · For a sibling · Under ₹1,000" is a sentence the
 * screen can print, and a model's ranking is not. §6.1 forbids manufactured
 * urgency, and an unexplained recommendation is the same failure in a quieter
 * register — a claim the store cannot support.
 */
export type ShortlistEntry = {
  readonly product_id: string
  readonly handle: string
  readonly title: string
  readonly price_minor: MinorUnits
  readonly score: number
  readonly reasons: readonly string[]
}

/**
 * A relaxation the finder had to make, and the copy that admits to it.
 *
 * The shortlist never silently widens. If nothing matched under ₹500 for a
 * sibling, the page says so before showing what it found instead — the same rule
 * `@tmm/search`'s recovery ladder follows, for the same reason.
 */
export type Relaxation = {
  readonly dropped: Step | 'budget_widened'
  readonly explanation: string
}

export type Shortlist = {
  readonly answers: Answers
  readonly entries: readonly ShortlistEntry[]
  readonly relaxations: readonly Relaxation[]
  /** The shareable code (§13.2). Stable for a given set of answers. */
  readonly code: string
}

/** Thrown when the input is wrong, as distinct from the shortlist being short. */
export class GiftFinderInputError extends Error {
  override readonly name = 'GiftFinderInputError'
}
