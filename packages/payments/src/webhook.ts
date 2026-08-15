/**
 * §11.1 / §27.2 / §43.4 — what a Razorpay webhook means, and what to do with it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE THINGS A WEBHOOK HANDLER HAS TO GET RIGHT
 *
 *   1. **Is it real?**      `signature.ts`. Nothing here runs before that.
 *   2. **Have I seen it?**  Razorpay retries on any non-2xx, and will happily
 *                           deliver the same event several times. §43.3 names a
 *                           double charge one of the two most expensive failures
 *                           in this business, so the dedupe key is picked here
 *                           and stored in `idempotency_key` before anything acts.
 *   3. **What does it mean?** An event name is not a lifecycle event. Razorpay
 *                           emits a dozen kinds, most of which this business does
 *                           not care about, and translating them one-to-one is
 *                           how an order ends up moved by an event nobody
 *                           intended to handle.
 *
 * This file is (2) and (3). It performs nothing: it classifies, and the route
 * writes the outbox row (I4).
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Thrown when a webhook body is not shaped like a Razorpay webhook at all. */
export class WebhookPayloadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebhookPayloadError'
  }
}

/**
 * The Razorpay events this system subscribes to.
 *
 * Deliberately a short list. Every event enabled in the Razorpay dashboard that
 * is not handled here arrives, is classified `ignored`, and is answered 200 —
 * which is correct and is *not* the same as being ignored silently: an
 * unrecognised event is still deduplicated and still logged, so enabling one by
 * accident is visible rather than inert.
 */
export const RAZORPAY_EVENTS = {
  /**
   * The money is ours. **This is the only event that pays for an order.**
   *
   * Not `payment.authorized`: an authorised payment is a hold on the customer's
   * card that has not been taken. With auto-capture on (which is how this
   * account is configured) the two arrive together, and treating `authorized` as
   * payment would ship goods against a hold that can still fail to capture.
   */
  PAYMENT_CAPTURED: 'payment.captured',

  /**
   * The order's full amount has been paid. Emitted alongside `payment.captured`
   * for a single-payment order, which is every order here.
   *
   * Handled as a confirmation too, and the deduplication is what stops the pair
   * from being counted twice — see `dedupeKeyFor`, which keys on the Razorpay
   * *order*, not on the event name.
   */
  ORDER_PAID: 'order.paid',

  /** The customer's payment did not go through. §43.3's `payment_failed`. */
  PAYMENT_FAILED: 'payment.failed',

  /** A refund we initiated has settled. Closes the loop on §11.3 and C7. */
  REFUND_PROCESSED: 'refund.processed',

  /** A refund we initiated did not settle. Needs a human; it is money owed. */
  REFUND_FAILED: 'refund.failed',
} as const

export type RazorpayEvent = (typeof RAZORPAY_EVENTS)[keyof typeof RAZORPAY_EVENTS]

/**
 * What the event means to *this* system, in its own vocabulary.
 *
 * Names match `@tmm/order-lifecycle`'s events where one exists, so the route
 * hands the machine a value it already understands rather than translating a
 * second time at the call site.
 */
export const WEBHOOK_OUTCOMES = {
  PAYMENT_CONFIRMED: 'payment_confirmed',
  PAYMENT_FAILED: 'payment_failed',
  REFUND_PROCESSED: 'refund_processed',
  REFUND_FAILED: 'refund_failed',
  /** Recognised as a Razorpay event, deliberately not acted on. Answer 200. */
  IGNORED: 'ignored',
} as const

export type WebhookOutcome = (typeof WEBHOOK_OUTCOMES)[keyof typeof WEBHOOK_OUTCOMES]

/**
 * The parts of a Razorpay webhook body this system reads.
 *
 * A narrow projection, not their full schema: a payload type that mirrored
 * theirs would have to be maintained against a vendor's release notes, and every
 * field in it would look like something we depend on.
 */
export type RazorpayWebhookBody = {
  readonly event: string
  readonly payload?: {
    readonly payment?: { readonly entity?: RazorpayPaymentEntity }
    readonly order?: { readonly entity?: RazorpayOrderEntity }
    readonly refund?: { readonly entity?: RazorpayRefundEntity }
  }
}

export type RazorpayPaymentEntity = {
  readonly id?: string
  readonly order_id?: string
  /** Integer paise. Razorpay's own unit, which is the same as ours (§43.4). */
  readonly amount?: number
  readonly currency?: string
  readonly method?: string
  readonly error_code?: string | null
  readonly error_description?: string | null
}

export type RazorpayOrderEntity = {
  readonly id?: string
  readonly amount?: number
  readonly amount_paid?: number
  readonly currency?: string
  /** Our own order id, set when the Razorpay order is created. */
  readonly receipt?: string | null
}

export type RazorpayRefundEntity = {
  readonly id?: string
  readonly payment_id?: string
  readonly amount?: number
  readonly currency?: string
}

/** The classification a route acts on. */
export type WebhookClassification = {
  readonly outcome: WebhookOutcome
  /** The value written to `idempotency_key`. See `dedupeKeyFor`. */
  readonly dedupe_key: string
  /** Razorpay's order id, when the event carries one. */
  readonly razorpay_order_id: string | null
  readonly razorpay_payment_id: string | null
  readonly razorpay_refund_id: string | null
  /** Integer paise, when the event carries an amount. */
  readonly amount_minor: number | null
  readonly currency: string | null
  /** Present on `payment.failed`; what to log and, redacted, what to tell the customer. */
  readonly failure_reason: string | null
}

/**
 * Classify a **verified** webhook body.
 *
 * `event_id` is Razorpay's `X-Razorpay-Event-Id` header. It is passed in rather
 * than read from the body because it is not in the body — and because a handler
 * that had to invent a key from the payload would produce a different key for
 * two deliveries of the same event, which is the opposite of deduplication.
 */
export function classifyWebhook(input: {
  readonly body: RazorpayWebhookBody
  readonly event_id: string
}): WebhookClassification {
  const { body, event_id } = input

  if (typeof body !== 'object' || body === null || typeof body.event !== 'string') {
    throw new WebhookPayloadError(
      'Webhook body has no `event` string. This is not a Razorpay webhook, and it reached this ' +
        'function with a valid signature — which means the secret is shared with something else.',
    )
  }

  const payment = body.payload?.payment?.entity
  const order = body.payload?.order?.entity
  const refund = body.payload?.refund?.entity

  const razorpay_order_id = payment?.order_id ?? order?.id ?? null
  const razorpay_payment_id = payment?.id ?? refund?.payment_id ?? null
  const razorpay_refund_id = refund?.id ?? null

  const entity = payment ?? refund ?? order
  const amount_minor = typeof entity?.amount === 'number' ? entity.amount : null
  const currency = typeof entity?.currency === 'string' ? entity.currency : null

  const outcome = outcomeFor(body.event)

  return {
    outcome,
    dedupe_key: dedupeKeyFor({ event_id, outcome, razorpay_order_id, razorpay_refund_id }),
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_refund_id,
    amount_minor,
    currency,
    failure_reason:
      payment?.error_description ?? payment?.error_code ?? null,
  }
}

function outcomeFor(event: string): WebhookOutcome {
  switch (event) {
    case RAZORPAY_EVENTS.PAYMENT_CAPTURED:
    case RAZORPAY_EVENTS.ORDER_PAID:
      return WEBHOOK_OUTCOMES.PAYMENT_CONFIRMED
    case RAZORPAY_EVENTS.PAYMENT_FAILED:
      return WEBHOOK_OUTCOMES.PAYMENT_FAILED
    case RAZORPAY_EVENTS.REFUND_PROCESSED:
      return WEBHOOK_OUTCOMES.REFUND_PROCESSED
    case RAZORPAY_EVENTS.REFUND_FAILED:
      return WEBHOOK_OUTCOMES.REFUND_FAILED
    default:
      return WEBHOOK_OUTCOMES.IGNORED
  }
}

/**
 * The key written to `idempotency_key` before anything acts.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NOT SIMPLY `event_id`
 *
 * Razorpay's event id deduplicates *redeliveries of one event*, which is most of
 * the problem. It does not deduplicate the other case: `payment.captured` and
 * `order.paid` are **two different events, with two different ids, describing one
 * payment**, and both classify as `payment_confirmed`. Keyed on the event id
 * alone, the second one is a fresh request that confirms an already-confirmed
 * order — and the compare-and-swap in `applyTransition` refuses it as an illegal
 * transition, so a perfectly normal payment produces an error in the logs on
 * every single order.
 *
 * So a confirmation is keyed on the thing it is about — the Razorpay order — and
 * everything else on the event id. A refund is keyed on the refund id for the
 * same reason from the other direction: two refunds against one payment are two
 * separate obligations and must not collapse into one.
 *
 * The event id remains the fallback whenever the payload carries no identity to
 * key on, which is exactly when there is nothing to double-apply anyway.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function dedupeKeyFor(input: {
  readonly event_id: string
  readonly outcome: WebhookOutcome
  readonly razorpay_order_id: string | null
  readonly razorpay_refund_id: string | null
}): string {
  if (input.event_id === '') {
    throw new WebhookPayloadError(
      'The webhook carried no `X-Razorpay-Event-Id`. Without it a redelivery cannot be told from ' +
        'a new event, and §43.4 requires the money path be idempotent — refuse rather than guess.',
    )
  }

  if (input.outcome === WEBHOOK_OUTCOMES.PAYMENT_CONFIRMED && input.razorpay_order_id !== null) {
    return `payment_confirmed:${input.razorpay_order_id}`
  }
  if (
    (input.outcome === WEBHOOK_OUTCOMES.REFUND_PROCESSED ||
      input.outcome === WEBHOOK_OUTCOMES.REFUND_FAILED) &&
    input.razorpay_refund_id !== null
  ) {
    return `${input.outcome}:${input.razorpay_refund_id}`
  }

  return `event:${input.event_id}`
}

/* ── Amount reconciliation ────────────────────────────────────────────────── */

export type AmountCheck =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly reason: 'amount_mismatch' | 'currency_mismatch' | 'amount_missing'
      readonly expected_minor: number
      readonly received_minor: number | null
      readonly received_currency: string | null
    }

/**
 * Does the webhook say the customer paid what the order says they owe?
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A VERIFIED SIGNATURE IS NOT AN ANSWER TO THIS QUESTION
 *
 * The signature proves Razorpay sent the message; it says nothing about whether
 * the amount matches *our* record. The mismatch this catches is ours, not an
 * attacker's: an order whose Razorpay session was created, then whose cart was
 * mutated by a second tab before payment completed. The customer pays ₹1,299 for
 * a cart that now totals ₹2,598, the signature verifies perfectly, and the order
 * fulfils short-paid.
 *
 * Razorpay quotes amounts in paise, which is the same integer minor unit §43.4
 * requires everywhere — so this is an exact integer comparison and there is no
 * tolerance to argue about. A tolerance here would be a rounding budget for
 * exactly the bug it is meant to find.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function checkAmount(input: {
  readonly expected_minor: number
  readonly received_minor: number | null
  readonly received_currency: string | null
}): AmountCheck {
  const { expected_minor, received_minor, received_currency } = input

  if (received_minor === null || !Number.isInteger(received_minor)) {
    return {
      ok: false,
      reason: 'amount_missing',
      expected_minor,
      received_minor,
      received_currency,
    }
  }
  if (received_currency !== 'INR') {
    return {
      ok: false,
      reason: 'currency_mismatch',
      expected_minor,
      received_minor,
      received_currency,
    }
  }
  if (received_minor !== expected_minor) {
    return {
      ok: false,
      reason: 'amount_mismatch',
      expected_minor,
      received_minor,
      received_currency,
    }
  }

  return { ok: true }
}
