/**
 * §15.2 — the verified-purchase invite, and when one is owed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS DOES AND DOES NOT DO, PER THE ROADMAP'S OWN PARENTHESIS
 *
 * E10 says: *"display in Phase 1; automated request timing in Phase 2."* So this
 * file **decides** eligibility and **computes** the date an invite becomes due.
 * It sends nothing and schedules nothing. Phase 2's scheduler is a job that
 * calls `inviteEligibility` on a cursor over delivered orders — the decision
 * does not move, and it is tested now, before anything depends on it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * FOUR RULES, EACH OF WHICH IS SOMEBODY'S BAD EXPERIENCE
 *
 *   1. **Delivered, not shipped.** Asking for a review of a parcel still in
 *      transit is the single most common way a store earns a one-star review
 *      about its courier.
 *   2. **A settling period per category.** A candle has to be burned before it
 *      can be judged; a teddy is judged the moment it is unwrapped. One global
 *      delay is either too long for one and too short for the other.
 *   3. **Never after a cancellation, refund or remake.** A remake means QC
 *      failed (§36.3). An invite to review it arrives as an insult.
 *   4. **A gift order asks a different question.** §8.1's `hide_invoice` and
 *      gift-note flags mean the buyer often never saw the product. Asking them
 *      to rate its scent produces either a guess or nothing; asking how the
 *      sending went produces something true. Both are verified purchases.
 */

import { INVITE_KINDS, ReviewInputError, type InviteKind } from './types.ts'

/**
 * Days to wait after delivery, per product capability.
 *
 * Keyed on the §21.4 capability rather than on a category, because that is the
 * axis the settling time actually follows: a poured product needs burning, a
 * stitched one does not.
 */
export const SETTLING_DAYS: Readonly<Record<string, number>> = Object.freeze({
  pour: 7,
  print: 3,
  embroidery: 3,
})

/** Used when a line has no recorded capability. The longer of the two, deliberately. */
export const DEFAULT_SETTLING_DAYS = 7

/** How long an invite stays usable. Past this the link is dead and a new one must be issued. */
export const INVITE_VALID_DAYS = 60

/** What the caller knows about one delivered line item. */
export type InviteCandidate = {
  readonly order_id: string
  readonly order_line_item_id: string
  readonly product_id: string
  /** The §43.3 lifecycle state, as a string so this package does not import the machine. */
  readonly lifecycle_state: string
  readonly delivered_at: Date | null
  readonly capability: string | null
  /** §8.1 — a gift note, gift wrap or hidden invoice all mean the buyer did not keep it. */
  readonly is_gift: boolean
  /** Has an invite already been issued for this line? One per line, ever. */
  readonly invite_already_issued: boolean
  /** Has the customer already reviewed this line? */
  readonly review_already_submitted: boolean
}

export type InviteDecision =
  | { readonly owed: false; readonly reason: string }
  | {
      readonly owed: true
      readonly kind: InviteKind
      readonly eligible_at: Date
      readonly expires_at: Date
    }

/** Lifecycle states that permanently disqualify a line from being reviewed. */
const DISQUALIFYING_STATES: readonly string[] = Object.freeze([
  'cancelled',
  'cancelled_no_response',
  'refunded',
  'remake',
])

/**
 * Is an invite owed for this line, and from when?
 *
 * `now` is a parameter. No clock in this package — the same rule
 * `@tmm/delivery-promise` and `@tmm/catalogue` follow, and the reason a
 * settling-period boundary is testable at all.
 */
export function inviteEligibility(candidate: InviteCandidate, now: Date): InviteDecision {
  if (candidate.invite_already_issued) {
    return { owed: false, reason: 'An invite has already been issued for this line.' }
  }
  if (candidate.review_already_submitted) {
    return { owed: false, reason: 'This line has already been reviewed.' }
  }
  if (DISQUALIFYING_STATES.includes(candidate.lifecycle_state)) {
    return {
      owed: false,
      reason:
        `The order is \`${candidate.lifecycle_state}\`. A cancelled, refunded or remade line is ` +
        'never invited to review — a remake means QC failed (§36.3), and the invite arrives as an insult.',
    }
  }
  if (candidate.lifecycle_state !== 'delivered' || candidate.delivered_at === null) {
    return {
      owed: false,
      reason:
        'Not delivered yet. Asking about a parcel still in transit is how a store earns a ' +
        'one-star review about its courier.',
    }
  }

  const settling = SETTLING_DAYS[candidate.capability ?? ''] ?? DEFAULT_SETTLING_DAYS
  const eligibleAt = addDays(candidate.delivered_at, settling)

  return {
    owed: true,
    kind: candidate.is_gift ? INVITE_KINDS.GIFTING : INVITE_KINDS.PRODUCT,
    eligible_at: eligibleAt,
    expires_at: addDays(eligibleAt, INVITE_VALID_DAYS),
  }
}

/** Is this invite usable right now? */
export function isInviteUsable(
  invite: { readonly eligible_at: Date; readonly expires_at: Date; readonly consumed_at: Date | null },
  now: Date,
): boolean {
  if (invite.consumed_at !== null) return false
  return now.getTime() >= invite.eligible_at.getTime() && now.getTime() < invite.expires_at.getTime()
}

/**
 * The two questions, so the copy cannot drift from the decision.
 *
 * Kept here rather than in a template because the *choice* of question is the
 * decision this file makes; a template that picks its own wording could ask a
 * gift buyer about a scent they never smelled while the data says otherwise.
 */
export function invitePrompt(kind: InviteKind): string {
  switch (kind) {
    case INVITE_KINDS.PRODUCT:
      return 'How is it? A sentence or two helps the next person choose.'
    case INVITE_KINDS.GIFTING:
      return 'How did the gifting go? You did not keep this one, so tell us about sending it.'
  }
}

function addDays(from: Date, days: number): Date {
  if (!Number.isInteger(days) || days < 0) {
    throw new ReviewInputError(`A settling period must be a whole number of days; got ${String(days)}.`)
  }
  return new Date(from.getTime() + days * 86_400_000)
}
