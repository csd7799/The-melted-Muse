/**
 * §18.2 / §23.1 / §43.3 — payment recovery.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CART AND THE PERSONALISATION ARE NEVER LOST
 *
 * §18.2 states it as a requirement and §43.3 turns it into an effect
 * (`trigger_payment_recovery`) hanging off the `payment_failed` state. This file
 * decides *what that effect sends and when*.
 *
 * The failure it addresses is specific and common in India: a UPI mandate that
 * times out, a bank page that 500s, a card that needs a second OTP the customer
 * never received. The customer wanted to buy. Nothing about the cart is wrong.
 * Making them rebuild a personalised design from scratch — choosing the font
 * again, re-uploading the photo — is how a recoverable failure becomes a lost
 * sale, so the recovery link restores the **cart**, not a promotional landing
 * page.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Two rules constrain the schedule, and they pull in opposite directions:
 *
 *   §23.2  a central frequency cap. Recovery messages are transactional, but
 *          three of them in an hour reads as marketing to the recipient and to
 *          WhatsApp's own quality scoring — which, if it drops, costs us the
 *          *proof* messages the production pipeline depends on.
 *   §23.1  the recovery has to actually arrive, on a channel the customer reads.
 *
 * The resolution is few attempts, spread, on both channels at once for the first
 * only. Nothing here sends anything: it returns a plan, and the outbox performs
 * it (I4).
 */

import { CheckoutDataError } from './types.ts'

/** §23.1's two transactional channels. Both are consent-gated (§30.3). */
export const RECOVERY_CHANNELS = {
  EMAIL: 'email',
  WHATSAPP: 'whatsapp',
} as const

export type RecoveryChannel = (typeof RECOVERY_CHANNELS)[keyof typeof RECOVERY_CHANNELS]

/** One message the outbox will send, at a stated time, on a stated channel. */
export type RecoveryAttempt = {
  readonly channel: RecoveryChannel
  /** Ordinal within the schedule, from 1. Written to `notification_log` for the §23.2 cap. */
  readonly attempt: number
  /** The outbox row's `available_at`. */
  readonly send_at: Date
}

export type RecoveryPlan = {
  readonly attempts: readonly RecoveryAttempt[]
  /**
   * When the link stops working.
   *
   * Bounded rather than permanent for two reasons that are both about honesty:
   * prices and stock move, so a fortnight-old link restores a cart we may not be
   * able to sell; and the token grants access to an order's contents without a
   * login, which §43.4 requires be single-purpose and expiring.
   */
  readonly link_expires_at: Date
}

export type RecoveryPolicy = {
  /**
   * Hours after the failure at which to send. The length of this list *is* the
   * attempt count.
   *
   * The default `[0, 6, 24]` is: immediately, while the customer is still at
   * their desk and may simply retry; the same evening; and once the next day.
   * A fourth attempt is where a helpful nudge becomes nagging, and where the
   * marginal recovery rate stops paying for the WhatsApp quality risk.
   */
  readonly attempt_offsets_hours: readonly number[]

  /**
   * Which channels the first attempt uses. Later attempts use email only.
   *
   * The asymmetry is deliberate and it is the §23.2 compromise: the first
   * message goes to both channels because that is the one most likely to be
   * acted on, and repeating on WhatsApp is what accumulates the quality-rating
   * damage. Email is the cheap channel to repeat on.
   */
  readonly first_attempt_channels: readonly RecoveryChannel[]

  /** How long the link lives, from the moment of failure. */
  readonly link_lifetime_hours: number
}

export const DEFAULT_RECOVERY_POLICY: RecoveryPolicy = Object.freeze({
  attempt_offsets_hours: Object.freeze([0, 6, 24]),
  first_attempt_channels: Object.freeze([RECOVERY_CHANNELS.EMAIL, RECOVERY_CHANNELS.WHATSAPP]),
  link_lifetime_hours: 72,
})

/**
 * The consents this customer has given (§30.3 — consent is data, not a boolean).
 *
 * Recovery is transactional, so `transactional` is the consent that governs it;
 * marketing consent is deliberately **not** an input, because gating an order-
 * recovery message on marketing consent would be both wrong and, under the
 * §23.2 rule that transactional messages never carry promotions, unnecessary.
 *
 * A channel with no address is not a channel. A customer who checked out with an
 * email and no phone gets an email plan and no WhatsApp attempt, rather than a
 * WhatsApp attempt that dead-letters in the dispatcher.
 *
 * **`has_whatsapp` means "we can send on WhatsApp", not "we have a phone number".**
 * Under **D15** WhatsApp is deferred out of Phase 1: there is no BSP account, no
 * approved template and no dispatcher adapter, so the caller must pass `false`
 * for every customer regardless of what is in the phone column. Reading it as
 * "a phone number exists" schedules an attempt into a channel that cannot send —
 * the precise dead-letter this type was written to prevent, arrived at from the
 * other direction.
 *
 * The policy default is deliberately left alone (see `DEFAULT_RECOVERY_POLICY`):
 * a temporary channel outage belongs in reachability, not in a policy constant
 * that would then need un-editing.
 */
export type RecoveryReachability = {
  readonly transactional_consent: boolean
  readonly has_email: boolean
  readonly has_whatsapp: boolean
}

/**
 * Build the schedule for one failed payment.
 *
 * Returns an empty attempt list — not an error — when the customer cannot be
 * reached. That case is real (a guest checkout that failed before the contact
 * step) and it is not exceptional; the order still moves to `payment_failed`
 * and still releases its stock, it simply has nobody to tell.
 */
export function planRecovery(input: {
  readonly failed_at: Date
  readonly reachability: RecoveryReachability
  readonly policy?: RecoveryPolicy
}): RecoveryPlan {
  const policy = input.policy ?? DEFAULT_RECOVERY_POLICY
  assertPolicy(policy)
  assertDate(input.failed_at, 'failed_at')

  const { reachability } = input
  const link_expires_at = addHours(input.failed_at, policy.link_lifetime_hours)

  if (!reachability.transactional_consent) {
    return { attempts: [], link_expires_at }
  }

  const reachable = (channel: RecoveryChannel): boolean =>
    channel === RECOVERY_CHANNELS.EMAIL ? reachability.has_email : reachability.has_whatsapp

  const attempts: RecoveryAttempt[] = []

  policy.attempt_offsets_hours.forEach((offset, index) => {
    const send_at = addHours(input.failed_at, offset)

    // Past the link's own expiry there is nothing to send anyone to. A configured
    // offset beyond the lifetime is a misconfiguration, but the safe reading is
    // to drop the attempt rather than to send a link that 410s on arrival.
    if (send_at.getTime() >= link_expires_at.getTime()) return

    const channels =
      index === 0 ? policy.first_attempt_channels : [RECOVERY_CHANNELS.EMAIL as RecoveryChannel]

    for (const channel of channels) {
      if (!reachable(channel)) continue
      attempts.push({ channel, attempt: index + 1, send_at })
    }
  })

  return { attempts, link_expires_at }
}

/**
 * Is a recovery link still usable?
 *
 * `consumed_at` is checked before expiry because a link that has already been
 * used is a different answer from one that ran out of time, and the customer
 * arriving at it needs different words: "you have already completed this order"
 * rather than "this link has expired".
 */
export type RecoveryLinkState =
  | { readonly usable: true }
  | { readonly usable: false; readonly reason: 'consumed' | 'expired' }

export function checkRecoveryLink(input: {
  readonly expires_at: Date
  readonly consumed_at: Date | null
  readonly now: Date
}): RecoveryLinkState {
  assertDate(input.expires_at, 'expires_at')
  assertDate(input.now, 'now')

  if (input.consumed_at !== null) {
    assertDate(input.consumed_at, 'consumed_at')
    return { usable: false, reason: 'consumed' }
  }
  if (input.now.getTime() >= input.expires_at.getTime()) {
    return { usable: false, reason: 'expired' }
  }
  return { usable: true }
}

function addHours(from: Date, hours: number): Date {
  return new Date(from.getTime() + hours * 3_600_000)
}

function assertPolicy(policy: RecoveryPolicy): void {
  if (policy.attempt_offsets_hours.length === 0) {
    throw new CheckoutDataError(
      'The recovery policy has no attempts. To disable recovery, do not raise the effect — an ' +
        'empty schedule here is indistinguishable from a configuration mistake.',
    )
  }

  let previous = -1
  for (const offset of policy.attempt_offsets_hours) {
    if (!Number.isFinite(offset) || offset < 0) {
      throw new CheckoutDataError(`Recovery offset ${offset} is negative or not a number.`)
    }
    if (offset <= previous) {
      throw new CheckoutDataError(
        `Recovery offsets must strictly increase; ${offset}h follows ${previous}h. Two attempts ` +
          'at the same hour are one message the customer receives twice.',
      )
    }
    previous = offset
  }

  if (policy.first_attempt_channels.length === 0) {
    throw new CheckoutDataError('The first recovery attempt has no channel to send on.')
  }
  if (!Number.isFinite(policy.link_lifetime_hours) || policy.link_lifetime_hours <= 0) {
    throw new CheckoutDataError(
      `Recovery link lifetime is ${policy.link_lifetime_hours}h. It must be positive — a link ` +
        'that has already expired when it is created is worse than no link.',
    )
  }
}

function assertDate(value: Date, what: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new CheckoutDataError(`\`${what}\` is not a valid Date.`)
  }
}
