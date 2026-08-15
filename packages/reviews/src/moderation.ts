/**
 * Review moderation — the automated pass, and what it deliberately leaves to a
 * human.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS A FLAGGER, NOT A JUDGE
 *
 * §30.4's rule for uploads applies to text too: automation reduces the volume a
 * person has to read, and a person still decides. Nothing here rejects a review.
 * Every rule below produces `flagged`, which means "a human should look", and the
 * flags say why so the human is looking *at* something.
 *
 * There is no profanity list, on purpose. A word list rejects "this candle is
 * bloody lovely" and passes a fluent, polite, completely fabricated review. It
 * gives the appearance of moderation while catching the least harmful case, and
 * maintaining it becomes somebody's job forever.
 *
 * What is checked instead is **shape**: contact details, links, markup, and text
 * so short it carries no information. Those are mechanical, they have almost no
 * false positives, and each one corresponds to a real abuse — a competitor
 * pasting a URL, a customer pasting their phone number into a public page, an
 * injection attempt pasting a tag.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §16: reviews, gift notes and personalisation text are **never rendered as raw
 * HTML**. {@link containsMarkup} is not the defence for that — output encoding
 * is, in the storefront. This flags it because a customer who typed a tag is
 * usually confused, and a customer who typed a `<script>` is not.
 */

import {
  FLAG_REASONS,
  MODERATION_STATES,
  ReviewInputError,
  type FlagReason,
  type ModerationState,
  type Rating,
  type Review,
} from './types.ts'

/** Below this, a review body carries no information worth publishing. */
export const MIN_BODY_LENGTH = 15

/** Above this, it is an essay, and almost always a paste. Flag, never truncate. */
export const MAX_BODY_LENGTH = 2_000

/**
 * An Indian mobile number, an international one, or a long digit run.
 *
 * Loose on purpose: this is a flag for a human, so a false positive costs one
 * glance while a miss puts a phone number on a public page indefinitely.
 */
const CONTACT_PATTERNS: readonly RegExp[] = Object.freeze([
  /(?:\+?91[\s-]?)?[6-9]\d{9}/u,
  /\b\d[\d\s-]{8,}\d\b/u,
  /[\w.+-]+@[\w-]+\.[\w.]{2,}/u,
])

const LINK_PATTERN = /(?:https?:\/\/|www\.|\b[\w-]+\.(?:com|in|net|org|co)\b)/iu

const MARKUP_PATTERN = /<\/?[a-z][^>]*>|&(?:#\d+|[a-z]+);/iu

export function containsContactDetails(text: string): boolean {
  return CONTACT_PATTERNS.some((pattern) => pattern.test(text))
}

export function containsLink(text: string): boolean {
  return LINK_PATTERN.test(text)
}

export function containsMarkup(text: string): boolean {
  return MARKUP_PATTERN.test(text)
}

/** What the submission looks like before a state has been assigned. */
export type ReviewSubmission = {
  readonly rating: number
  readonly title: string | null
  readonly body: string
  readonly photo_keys: readonly string[]
  readonly photo_consent: boolean
  readonly author_display_name: string
  /** Non-null only when the submission came through a consumed invite. */
  readonly order_line_item_id: string | null
}

export type ScreeningResult = {
  readonly state: Extract<ModerationState, 'pending' | 'flagged'>
  readonly flags: readonly FlagReason[]
}

/**
 * Screen a submission. Returns `pending` or `flagged` — never `published`.
 *
 * **Nothing auto-publishes.** A store with forty reviews cannot absorb one bad
 * actor, and §15.2's trust set is worth more than the hours saved. When volume
 * makes that impractical, the change is a decision with a threshold, not a
 * default that was never chosen.
 */
export function screen(submission: ReviewSubmission): ScreeningResult {
  const flags: FlagReason[] = []
  const text = `${submission.title ?? ''} ${submission.body}`

  if (submission.body.trim().length < MIN_BODY_LENGTH) flags.push(FLAG_REASONS.TOO_SHORT)
  if (containsContactDetails(text)) flags.push(FLAG_REASONS.CONTACT_DETAILS)
  if (containsLink(text)) flags.push(FLAG_REASONS.EXTERNAL_LINK)
  if (containsMarkup(text)) flags.push(FLAG_REASONS.MARKUP)

  // §30.3: a photograph needs its own permission. A photo attached without it is
  // not rejected — the words may be fine — but it cannot be shown, and that is a
  // decision for a person rather than a silent drop.
  if (submission.photo_keys.length > 0 && !submission.photo_consent) {
    flags.push(FLAG_REASONS.PHOTO_WITHOUT_CONSENT)
  }

  // A five-star rating with no line item behind it, arriving outside the invite
  // flow, is the shape of a planted review.
  if (submission.order_line_item_id === null && submission.rating === 5) {
    flags.push(FLAG_REASONS.UNVERIFIED_CLAIM)
  }

  return {
    state: flags.length > 0 ? MODERATION_STATES.FLAGGED : MODERATION_STATES.PENDING,
    flags,
  }
}

/** Validate and narrow a raw rating. */
export function assertRating(value: number): Rating {
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new ReviewInputError(
      `A rating is a whole number from 1 to 5; received ${String(value)}. ` +
        'Half-stars are a display choice and never a stored value.',
    )
  }
  return value as Rating
}

/* ── The state machine ────────────────────────────────────────────────────── */

const ALLOWED_TRANSITIONS: Readonly<Record<ModerationState, readonly ModerationState[]>> =
  Object.freeze({
    pending: Object.freeze([MODERATION_STATES.PUBLISHED, MODERATION_STATES.REJECTED, MODERATION_STATES.FLAGGED]),
    flagged: Object.freeze([MODERATION_STATES.PUBLISHED, MODERATION_STATES.REJECTED]),
    /**
     * `published → rejected` is permitted: a review that turns out to be
     * defamatory or to contain personal data has to come down, and there is no
     * version of that where the right answer is "it is already live".
     */
    published: Object.freeze([MODERATION_STATES.REJECTED]),
    /**
     * `rejected → published` is permitted too, and only that. A moderator who
     * rejected the wrong row can undo it; nobody can quietly move it back to
     * `pending` and lose the record that a decision was made.
     */
    rejected: Object.freeze([MODERATION_STATES.PUBLISHED]),
  })

export function canTransition(from: ModerationState, to: ModerationState): boolean {
  return (ALLOWED_TRANSITIONS[from] as readonly string[]).includes(to)
}

export function assertTransition(from: ModerationState, to: ModerationState): void {
  if (!canTransition(from, to)) {
    throw new ReviewInputError(
      `A review cannot move from \`${from}\` to \`${to}\`. ` +
        `Permitted from \`${from}\`: ${ALLOWED_TRANSITIONS[from].join(', ')}.`,
    )
  }
}

/**
 * Is this review shown on the storefront?
 *
 * One function, called by the PDP zone, the aggregate and the search index, so
 * the three cannot disagree about what "a review" means. `photo_consent` gates
 * the pictures independently — see {@link displayablePhotos}.
 */
export function isDisplayable(review: Pick<Review, 'moderation_state'>): boolean {
  return review.moderation_state === MODERATION_STATES.PUBLISHED
}

/** The photographs that may be rendered, which is none without consent (§30.3). */
export function displayablePhotos(
  review: Pick<Review, 'moderation_state' | 'photo_keys' | 'photo_consent'>,
): readonly string[] {
  if (!isDisplayable(review) || !review.photo_consent) return []
  return review.photo_keys
}
