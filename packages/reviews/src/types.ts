/**
 * `@tmm/reviews` — the shared vocabulary.
 *
 * Roadmap **E10**: *"Review engine schema + verified-purchase invite mechanism
 * (display in Phase 1; automated request timing in Phase 2)."*
 *
 * That parenthesis is the scope line and it is honoured literally. Everything
 * needed to *decide* whether an invite is owed is here and tested; nothing here
 * schedules one. Phase 2 adds the scheduler, and it adds it by calling
 * `inviteEligibility` — the decision does not move.
 */

/** 1–5, integers only. Half-stars are a display choice, never a stored value. */
export type Rating = 1 | 2 | 3 | 4 | 5

export const MODERATION_STATES = {
  /** Submitted, not yet decided. Never displayed. */
  PENDING: 'pending',
  /** A rule flagged it for a human. Never displayed; distinct from `pending` so the queue can sort. */
  FLAGGED: 'flagged',
  PUBLISHED: 'published',
  REJECTED: 'rejected',
} as const

export type ModerationState = (typeof MODERATION_STATES)[keyof typeof MODERATION_STATES]

/**
 * Why a review was flagged or rejected.
 *
 * An enum rather than free text, for the reason the ledger's `reason` is an enum:
 * a moderation queue whose reasons are typed by hand cannot answer "how many
 * reviews do we reject for containing a phone number", which is the question
 * that tells you whether the rule is worth keeping.
 */
export const FLAG_REASONS = {
  CONTACT_DETAILS: 'contact_details',
  EXTERNAL_LINK: 'external_link',
  PERSONAL_DATA: 'personal_data',
  UNVERIFIED_CLAIM: 'unverified_claim',
  TOO_SHORT: 'too_short',
  PHOTO_WITHOUT_CONSENT: 'photo_without_consent',
  MARKUP: 'markup',
} as const

export type FlagReason = (typeof FLAG_REASONS)[keyof typeof FLAG_REASONS]

/**
 * A review as submitted and stored.
 *
 * **`order_line_item_id` is what makes "verified purchase" a fact rather than a
 * badge.** §15.2's trust set only works if the word means something: a review
 * with no line item behind it is an opinion, and displaying it beside a verified
 * one with the same styling is the quiet dishonesty §6.1 forbids in its own
 * register.
 */
export type Review = {
  readonly id: string
  readonly product_id: string
  /** Null for a review submitted outside the invite flow — which is never published as verified. */
  readonly order_line_item_id: string | null
  readonly rating: Rating
  readonly title: string | null
  readonly body: string
  /**
   * §30.3 — customer photographs are access-controlled and are **never** used in
   * marketing without separate explicit permission. A review photo is therefore
   * two decisions, not one: publish the words, and publish the picture.
   */
  readonly photo_keys: readonly string[]
  readonly photo_consent: boolean
  /**
   * The display name, as the customer chose it. Never derived from the email and
   * never the full name from the shipping address — §19's logging rule applied to
   * a public surface: a review page must not become a customer directory.
   */
  readonly author_display_name: string
  readonly moderation_state: ModerationState
  readonly flags: readonly FlagReason[]
  readonly submitted_at: Date
  readonly decided_at: Date | null
  readonly decided_by: string | null
}

/** What kind of question the invite asks. See `invites.ts`. */
export const INVITE_KINDS = {
  /** "How is the candle?" — the buyer kept it. */
  PRODUCT: 'product',
  /** "How was sending it?" — the buyer never saw the product; §8.1's gift order. */
  GIFTING: 'gifting',
} as const

export type InviteKind = (typeof INVITE_KINDS)[keyof typeof INVITE_KINDS]

/**
 * An invite, addressed by signed token like a proof link (D6).
 *
 * The **hash** is stored, never the token — the same rule `proof_token` follows,
 * and for the same reason: a leaked table must not hand somebody the ability to
 * post as a verified buyer.
 */
export type ReviewInvite = {
  readonly id: string
  readonly order_id: string
  readonly order_line_item_id: string
  readonly product_id: string
  readonly kind: InviteKind
  readonly token_hash: string
  readonly eligible_at: Date
  readonly sent_at: Date | null
  readonly expires_at: Date
  readonly consumed_at: Date | null
}

export class ReviewInputError extends Error {
  override readonly name = 'ReviewInputError'
}
