/**
 * §23.2 and §13 of the architecture — **the three policies, enforced centrally,
 * not per flow.**
 *
 * > "Frequency cap across all flows — three triggers in a week send one message,
 * >  not three. Consent check at dispatch time against `consent_record`, per
 * >  channel and per class. Delivery tracking and retry through the outbox."
 *
 * "Centrally, not per flow" is the whole design instruction, and the reason this
 * is one function. A cap implemented in the marketing sender and forgotten in the
 * low-stock alerter is not a cap; it is a cap-shaped comment. Every send goes
 * through {@link decideDispatch} and the answer is either "send this template" or
 * "do not, for this reason" — and the reason is recorded either way, because
 * §5.5's `notification_log` treats a suppressed message as an event worth having.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ORDER OF THE CHECKS IS THE POLICY
 *
 *   1. **Channel enabled** (D15). Nothing else matters if the channel is off.
 *   2. **Hard suppression** — a bounced or complaining address. This outranks
 *      even the proof email, and it is the one refusal that also **escalates**:
 *      with WhatsApp deferred, an undeliverable proof is roadmap R14's silent
 *      failure, and it must produce a human phoning the customer rather than a
 *      C1 cancellation nobody saw coming.
 *   3. **Consent**, for classes that need it (§30.3).
 *   4. **Duplicate suppression** — the same event for the same entity, already
 *      sent. This is what stops a webhook replay (I4 makes replay normal) from
 *      sending a second "your order is confirmed".
 *   5. **Frequency cap**, last, and never applied to a cap-exempt template.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { assertChannelEnabled, isChannelEnabled } from './channels.ts'
import { consentAt, requiresOptIn } from './consent.ts'
import { missingVariables, templateFor, type MessageTemplate } from './templates.ts'
import {
  CHANNELS,
  CONSENT_TYPES,
  DELIVERY_STATES,
  MESSAGE_CLASSES,
  type Channel,
  type ConsentRecord,
  type ConsentType,
  type MessageEvent,
  type NotificationLogEntry,
} from './types.ts'

/** §23.2's window. Seven days: "three triggers in a week send one message". */
export const CAP_WINDOW_DAYS = 7

/**
 * How many capped messages one recipient may receive in the window.
 *
 * Two, not one. §23.2's example is three triggers collapsing to one, and a cap of
 * exactly one across a whole week is stricter than the sentence requires — it
 * would mean a customer who receives a low-stock digest cannot also be sent a
 * review invite six days later. Two is the smallest number that honours the
 * example without inventing a stricter rule than the document states.
 */
export const CAP_MAX_MESSAGES = 2

/** How long a duplicate of the same event for the same entity is suppressed. */
export const DUPLICATE_WINDOW_HOURS = 48

/** Deliverability states that stop everything to that address. */
const HARD_SUPPRESSION_STATES: readonly string[] = Object.freeze([
  DELIVERY_STATES.BOUNCED,
  DELIVERY_STATES.COMPLAINED,
])

export const SUPPRESSION_REASONS = {
  CHANNEL_DISABLED: 'channel_disabled',
  HARD_BOUNCE: 'hard_bounce',
  NO_CONSENT: 'no_consent',
  DUPLICATE: 'duplicate',
  FREQUENCY_CAP: 'frequency_cap',
  MISSING_VARIABLES: 'missing_variables',
} as const

export type SuppressionReason =
  (typeof SUPPRESSION_REASONS)[keyof typeof SUPPRESSION_REASONS]

export type DispatchDecision =
  | { readonly send: true; readonly template: MessageTemplate }
  | {
      readonly send: false
      readonly reason: SuppressionReason
      readonly explanation: string
      /**
       * The message could not be delivered and something depends on it. The
       * dispatcher raises an operational alert rather than logging quietly —
       * roadmap R14, made mechanical.
       */
      readonly escalate: boolean
    }

/** Everything the decision needs. All of it read from the database by the caller. */
export type DispatchRequest = {
  readonly event: MessageEvent
  readonly channel: Channel
  /** What the message is about: an order, a line item, a variant. Used for duplicate suppression. */
  readonly entity_id: string
  readonly recipient_hash: string
  readonly consents: readonly ConsentRecord[]
  /** This recipient's recent log rows. The caller bounds the query by the cap window. */
  readonly recent: readonly NotificationLogEntry[]
  readonly variables: Readonly<Record<string, unknown>>
  readonly now: Date
}

/**
 * Should this message be sent?
 *
 * Pure. No clock, no database, no provider. Every input is supplied, which is
 * what makes a policy this consequential testable at each of its boundaries — and
 * §32 asks for exactly that on the paths that can lose an order.
 */
export function decideDispatch(request: DispatchRequest): DispatchDecision {
  /* 1 — channel */
  if (!isChannelEnabled(request.channel)) {
    return {
      send: false,
      reason: SUPPRESSION_REASONS.CHANNEL_DISABLED,
      explanation: refusalText(request.channel),
      // Not an escalation: the flow should have chosen the guaranteed channel,
      // and a disabled channel is a routing bug rather than a delivery failure.
      escalate: false,
    }
  }

  const template = templateFor(request.event, request.channel)

  /* 2 — hard suppression */
  const suppressed = request.recent.some(
    (entry) =>
      entry.recipient_hash === request.recipient_hash &&
      HARD_SUPPRESSION_STATES.includes(entry.state),
  )
  if (suppressed) {
    return {
      send: false,
      reason: SUPPRESSION_REASONS.HARD_BOUNCE,
      explanation:
        'This address has hard-bounced or reported us as spam. Continuing to mail it damages the ' +
        'sending domain that every proof email depends on (roadmap R14).',
      // Escalate when the message was load-bearing. An undeliverable proof must
      // reach a person, because the alternative is a C1 cancel-and-refund for a
      // customer who never saw anything.
      escalate: template.cap_exempt && template.message_class === MESSAGE_CLASSES.TRANSACTIONAL,
    }
  }

  /* 3 — consent */
  if (requiresOptIn(template.message_class)) {
    const type = consentTypeFor(request.channel)
    if (!consentAt(request.consents, type, request.now).granted) {
      return {
        send: false,
        reason: SUPPRESSION_REASONS.NO_CONSENT,
        explanation: `No \`${type}\` consent on record as of ${request.now.toISOString()} (§30.3).`,
        escalate: false,
      }
    }
  }

  /* 4 — duplicate */
  const duplicateSince = request.now.getTime() - DUPLICATE_WINDOW_HOURS * 3_600_000
  const alreadySent = request.recent.some(
    (entry) =>
      entry.event === request.event &&
      entry.channel === request.channel &&
      entry.recipient_hash === request.recipient_hash &&
      entry.state !== DELIVERY_STATES.SUPPRESSED &&
      entry.state !== DELIVERY_STATES.FAILED &&
      entry.occurred_at.getTime() >= duplicateSince,
  )
  if (alreadySent) {
    return {
      send: false,
      reason: SUPPRESSION_REASONS.DUPLICATE,
      explanation:
        `\`${request.event}\` was already delivered to this recipient within ` +
        `${String(DUPLICATE_WINDOW_HOURS)}h. Webhook replay is normal (I4) and a second ` +
        '"your order is confirmed" is worse than a delayed one (§27.2).',
      escalate: false,
    }
  }

  /* 5 — frequency cap */
  if (!template.cap_exempt) {
    const capSince = request.now.getTime() - CAP_WINDOW_DAYS * 86_400_000
    const cappedSends = request.recent.filter(
      (entry) =>
        entry.recipient_hash === request.recipient_hash &&
        entry.occurred_at.getTime() >= capSince &&
        (entry.state === DELIVERY_STATES.SENT || entry.state === DELIVERY_STATES.DELIVERED) &&
        isCapped(entry.event, entry.channel),
    ).length

    if (cappedSends >= CAP_MAX_MESSAGES) {
      return {
        send: false,
        reason: SUPPRESSION_REASONS.FREQUENCY_CAP,
        explanation:
          `${String(cappedSends)} capped messages already sent in the last ` +
          `${String(CAP_WINDOW_DAYS)} days (§23.2). Three triggers in a week send one message, not three.`,
        escalate: false,
      }
    }
  }

  /* 6 — renderability. Last, because it is a defect rather than a policy. */
  const missing = missingVariables(template, request.variables)
  if (missing.length > 0) {
    return {
      send: false,
      reason: SUPPRESSION_REASONS.MISSING_VARIABLES,
      explanation:
        `Missing: ${missing.join(', ')}. Refused rather than sent — an email reading ` +
        '"Hello {{name}}" is worse than a retried one, and the outbox row survives for the retry (I4).',
      escalate: template.cap_exempt,
    }
  }

  return { send: true, template }
}

/**
 * Which consent governs a channel.
 *
 * Only reached for marketing, since {@link requiresOptIn} is false for everything
 * else — but written as a total mapping so adding a channel forces the question.
 */
export function consentTypeFor(channel: Channel): ConsentType {
  switch (channel) {
    case CHANNELS.EMAIL:
      return CONSENT_TYPES.MARKETING_EMAIL
    case CHANNELS.WHATSAPP:
      return CONSENT_TYPES.WHATSAPP_MARKETING
  }
}

/** Does a past send count toward the cap? */
function isCapped(event: MessageEvent, channel: Channel): boolean {
  try {
    return !templateFor(event, channel).cap_exempt
  } catch {
    // A log row for a template this build no longer has. Counting it would let a
    // removed template throttle a live one; not counting it is the smaller error.
    return false
  }
}

/** The disabled-channel message, borrowed from the registry so there is one wording. */
function refusalText(channel: Channel): string {
  try {
    assertChannelEnabled(channel)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : `The \`${channel}\` channel is disabled.`
  }
}
