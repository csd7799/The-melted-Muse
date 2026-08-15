/**
 * `@tmm/gift-finder` — public surface.
 *
 * Roadmap **E9**, §13.2. Pure, zero dependencies, no clock, no randomness. The
 * questions, the scoring, the relaxation ladder, the shareable code and the
 * per-step instrumentation all live here; the store route and the storefront
 * pages render what this returns.
 *
 * Determinism is the property to protect. §13.2 asks for a **shareable**
 * shortlist, and a shortlist that depends on a clock, a random seed or a
 * per-request ordering is one where the link shows the recipient something the
 * sender never saw.
 */

export {
  BUDGET_BANDS,
  STEP_DEFINITIONS,
  STEP_ORDER,
  STEPS,
  assertValidAnswers,
  budgetBand,
  canBuildShortlist,
  isValidAnswer,
  nextStep,
  progress,
  stepDefinition,
} from './steps.ts'

export {
  MIN_REVIEWS_FOR_RATING_BOOST,
  SHORTLIST_SIZE,
  WEIGHTS,
  WELL_REVIEWED_THRESHOLD,
  buildShortlist,
  decodeShortlistCode,
  scoreCandidate,
  shortlistCode,
} from './shortlist.ts'

export {
  GIFT_FINDER_EVENTS,
  eventsFor,
  stepAnswered,
  stepFunnel,
  stepIndex,
  stepSkipped,
  type GiftFinderEvent,
  type GiftFinderEventName,
  type StepFunnelRow,
} from './events.ts'

export {
  GiftFinderInputError,
  type Answers,
  type BudgetBand,
  type Candidate,
  type MinorUnits,
  type Relaxation,
  type Shortlist,
  type ShortlistEntry,
  type Step,
  type StepDefinition,
  type StepOption,
} from './types.ts'
