/**
 * `@tmm/messaging` — the shared vocabulary.
 *
 * Roadmap **E11**, §23.1, §23.2, §30.3, and **D15**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * D15 IS THE CONSTRAINT THIS PACKAGE IS SHAPED BY
 *
 * *"WhatsApp Cloud API is out of Phase 1 … Every §23.1 transactional message
 * ships on email only."* And, in the same ruling: *"The notification layer stays
 * channel-pluggable — templates addressed by event and locale, dispatched through
 * the outbox (I4), with **the channel a row rather than a branch**. WhatsApp
 * returns as an adapter or it returns as a rewrite, and the difference is decided
 * now, while there is exactly one channel to design against."*
 *
 * So `Channel` has two members today and one of them is disabled, with the
 * reason attached. That is deliberately not the same thing as having one member:
 * a union of one produces code with no channel dimension in it at all, and
 * reinstating WhatsApp then means finding every place the dimension was elided.
 *
 * D15 also keeps **all three** §30.3 consents including WhatsApp marketing —
 * *"the column is free today and a migration later is not."*
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const CHANNELS = {
  EMAIL: 'email',
  WHATSAPP: 'whatsapp',
} as const

export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS]

/**
 * §12's three classes, and the distinction that governs consent.
 *
 * `transactional` is **not marketing** and §23.2 forbids it from carrying
 * promotions. That is what makes it exempt from an opt-in: the customer bought
 * something, and a proof they must approve before it is made is part of the
 * purchase, not a message about it.
 */
export const MESSAGE_CLASSES = {
  TRANSACTIONAL: 'transactional',
  /** Internal, to the owner. §31.3's operational signals. */
  OPERATIONAL: 'operational',
  /** Phase 2. Needs an explicit, independently withdrawable opt-in (§30.3). */
  MARKETING: 'marketing',
} as const

export type MessageClass = (typeof MESSAGE_CLASSES)[keyof typeof MESSAGE_CLASSES]

/**
 * Every message the system will send, named once.
 *
 * The same discipline as `apps/workers/src/jobs/names.ts`: a message that is not
 * here does not exist, which is what makes the template catalogue provably
 * exhaustive and the frequency-cap table provably total.
 */
export const MESSAGE_EVENTS = {
  /* ── Transactional, customer-facing (§23.1) ───────────────────────────── */
  ORDER_CONFIRMED: 'order_confirmed',
  PAYMENT_RECOVERY: 'payment_recovery',
  /** The one that must never fail to arrive. D15 makes email its only attempt. */
  PROOF_READY: 'proof_ready',
  /** C1 / §36.2 — 24h. */
  PROOF_CHASE_FIRST: 'proof_chase_first',
  /** C1 / §36.2 — 72h. */
  PROOF_CHASE_SECOND: 'proof_chase_second',
  PROOF_APPROVED: 'proof_approved',
  ORDER_CANCELLED_NO_RESPONSE: 'order_cancelled_no_response',
  ORDER_SHIPPED: 'order_shipped',
  ORDER_DELIVERED: 'order_delivered',
  INVOICE_ISSUED: 'invoice_issued',
  REFUND_ISSUED: 'refund_issued',
  REVIEW_INVITE: 'review_invite',

  /* ── Operational, owner-facing (§21.4, §31.3) ─────────────────────────── */
  LOW_STOCK: 'low_stock',
  PROOF_QUEUE_AGEING: 'proof_queue_ageing',
  PAYMENT_FAILURE_SPIKE: 'payment_failure_spike',
  RECONCILIATION_DISCREPANCY: 'reconciliation_discrepancy',
} as const

export type MessageEvent = (typeof MESSAGE_EVENTS)[keyof typeof MESSAGE_EVENTS]

/* ── Consent (§30.3) ──────────────────────────────────────────────────────── */

/**
 * §30.3's **three independent** consents. Not a boolean, and not one flag with
 * three meanings.
 *
 * `TRANSACTIONAL` is recorded even though it is not opt-in, because the record is
 * the evidence that the customer was told what they would receive and when — and
 * "we have no record, but we are sure we told them" is not a defence.
 */
export const CONSENT_TYPES = {
  TRANSACTIONAL: 'transactional',
  MARKETING_EMAIL: 'marketing_email',
  /** Kept per D15 even while the channel is off. The column is free; a migration is not. */
  WHATSAPP_MARKETING: 'whatsapp_marketing',
} as const

export type ConsentType = (typeof CONSENT_TYPES)[keyof typeof CONSENT_TYPES]

/**
 * One consent event. **Append-only** — a withdrawal is a new row, never an update.
 *
 * §30.3 asks for "timestamp and source", and the reason for append-only is the
 * same as `audit_log`'s: a consent record that can be edited is not evidence.
 * "Was this customer opted in on 4 October?" has an answer only if the history
 * survives.
 */
export type ConsentRecord = {
  readonly id: string
  /** Null for a guest who consented at checkout without an account. */
  readonly customer_id: string | null
  /**
   * Hashed. A consent table keyed on a plaintext address is a marketing list
   * with extra steps, and §19 keeps identifiers out of anything that does not
   * strictly need them.
   */
  readonly subject_hash: string
  readonly type: ConsentType
  readonly granted: boolean
  /** Where it happened: `checkout`, `newsletter_form`, `account_settings`, `import`. */
  readonly source: string
  /** The wording version the customer actually agreed to. */
  readonly policy_version: string
  readonly occurred_at: Date
}

/* ── The log (§5.5) ──────────────────────────────────────────────────────── */

export const DELIVERY_STATES = {
  QUEUED: 'queued',
  SENT: 'sent',
  DELIVERED: 'delivered',
  BOUNCED: 'bounced',
  COMPLAINED: 'complained',
  FAILED: 'failed',
  /** Policy said no. Recorded, because a message not sent is a fact somebody will need. */
  SUPPRESSED: 'suppressed',
} as const

export type DeliveryState = (typeof DELIVERY_STATES)[keyof typeof DELIVERY_STATES]

export type NotificationLogEntry = {
  readonly id: string
  readonly event: MessageEvent
  readonly channel: Channel
  readonly template_id: string
  /** Hashed recipient — §5.5 says "recipient hash", and it means it. */
  readonly recipient_hash: string
  readonly state: DeliveryState
  readonly provider_message_id: string | null
  readonly attempts: number
  readonly suppression_reason: string | null
  readonly occurred_at: Date
}

export class MessagingPolicyError extends Error {
  override readonly name = 'MessagingPolicyError'
}
