/**
 * `@tmm/reviews` — public surface.
 *
 * Roadmap **E10**, §15.2, §16, §30.3. Pure, zero dependencies, no clock.
 *
 * Scope is the roadmap's own parenthesis: *"display in Phase 1; automated request
 * timing in Phase 2."* Eligibility is decided and tested here; nothing is sent or
 * scheduled. Phase 2's scheduler calls `inviteEligibility` — the decision does
 * not move when the sender arrives.
 */

export {
  DEFAULT_SETTLING_DAYS,
  INVITE_VALID_DAYS,
  SETTLING_DAYS,
  inviteEligibility,
  invitePrompt,
  isInviteUsable,
  type InviteCandidate,
  type InviteDecision,
} from './invites.ts'

export {
  MAX_BODY_LENGTH,
  MIN_BODY_LENGTH,
  assertRating,
  assertTransition,
  canTransition,
  containsContactDetails,
  containsLink,
  containsMarkup,
  displayablePhotos,
  isDisplayable,
  screen,
  type ReviewSubmission,
  type ScreeningResult,
} from './moderation.ts'

export {
  MIN_REVIEWS_FOR_DISPLAY,
  aggregate,
  aggregateRatingSchema,
  type RatingAggregate,
} from './aggregate.ts'

export {
  FLAG_REASONS,
  INVITE_KINDS,
  MODERATION_STATES,
  ReviewInputError,
  type FlagReason,
  type InviteKind,
  type ModerationState,
  type Rating,
  type Review,
  type ReviewInvite,
} from './types.ts'
