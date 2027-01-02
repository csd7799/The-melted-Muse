import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ORDER_EVENTS, EFFECTS, transition, ACTOR_ROLES } from '@tmm/order-lifecycle'
import type { OrderLifecycleState, TransitionOutcome } from '@tmm/order-lifecycle'
import {
  WEBHOOK_OUTCOMES,
  WebhookPayloadError,
  checkAmount,
  classifyWebhook,
  verifyWebhookSignature,
  type RazorpayWebhookBody,
} from '@tmm/payments'

import { issueInvoiceForOrder, sellerStateCodeFromEnv } from '../../../lib/issue-invoice'
import { COMPLIANCE_MODULE } from '../../../modules/compliance'
import { ORDER_LIFECYCLE_MODULE } from '../../../modules/order-lifecycle'
import { PAYMENTS_MODULE } from '../../../modules/payments'
import type ComplianceModuleService from '../../../modules/compliance/service'
import type OrderLifecycleModuleService from '../../../modules/order-lifecycle/service'
import type PaymentsModuleService from '../../../modules/payments/service'

/**
 * `POST /hooks/razorpay`
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONLY THING THAT PAYS FOR AN ORDER — §11.1 step 3, §30.2
 *
 * *"Fulfilment is triggered by the verified server-side webhook or a
 * server-to-server status check — **never** by a browser redirect. The redirect
 * only navigates the user."*
 *
 * This endpoint has been the missing piece of E7 since Sprint 0, and its absence
 * is recorded: `docs/archive/e0-10-sandbox-order.md` marks the E0.10 walk **PARTIAL**
 * because nothing could move an order out of `pending_payment`.
 * `guardPaymentSignatureVerified` has been in `@tmm/order-lifecycle` refusing the
 * transition for want of a boolean that nothing produced. This route produces it.
 *
 * THE FOUR THINGS THAT HAPPEN HERE, IN THIS ORDER, AND THE ORDER IS THE DESIGN
 *
 *   1. **Verify the HMAC over the RAW body.** Before anything else, including
 *      parsing. This is a public endpoint that grants goods: without the HMAC,
 *      anybody who can guess the shape can POST `payment.captured` and be shipped
 *      a parcel.
 *   2. **Deduplicate.** Razorpay retries on any non-2xx and delivers
 *      `payment.captured` and `order.paid` for one payment. §43.3 names a double
 *      charge one of the two most expensive failures in this business.
 *   3. **Reconcile the amount.** A verified signature proves Razorpay sent the
 *      message. It says nothing about whether the customer paid what the order
 *      says they owe — see `checkAmount`.
 *   4. **Transition, audit, and queue the effects in one transaction** (I4).
 *
 * WHY IT ANSWERS 200 FOR ALMOST EVERYTHING
 *
 * A non-2xx makes Razorpay retry. Retrying is right for a transient fault on our
 * side and wrong for everything else: an unknown Razorpay order will still be
 * unknown in ten minutes, an ignored event will still be ignorable, and a
 * duplicate is already handled. So the only non-2xx answers here are a bad
 * signature (401 — do not retry, fix the secret) and an unexpected exception
 * (which bubbles to a 500, and *should* be retried).
 *
 * An amount mismatch is the interesting case and it answers **200**: retrying
 * cannot fix it, a human must. It is audited and left for the exception queue.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/payments — verification, classification and the dedupe key
 * @see packages/order-lifecycle — the machine this hands the event to
 * @see docs/secrets.md — RAZORPAY_WEBHOOK_SECRET
 */

/** §43.4's key namespace for this endpoint. See `models/idempotency-key.ts`. */
const IDEMPOTENCY_SCOPE = 'webhook:razorpay'

/**
 * How long a claimed-but-unfinished delivery blocks its own redelivery.
 *
 * Shorter than the transition endpoint's 120s, because Razorpay's own retry
 * cadence is minutes: a window longer than the gap between retries would make
 * every retry answer "in progress" and never actually process the event.
 */
const IDEMPOTENCY_RECLAIM_SECONDS = 60

/** Effects this route never performs itself. Everything goes to the outbox (I4). */
const SYSTEM_ACTOR = { role: ACTOR_ROLES.SYSTEM, id: 'razorpay-webhook' } as const

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  /* ── 1. Verify, before parsing ──────────────────────────────────────────── *
   *
   * `rawBody` is preserved for this route by `bodyParser: { preserveRawBody:
   * true }` in `api/middlewares.ts`. It has to be: a JSON round-trip is not
   * byte-preserving — key order changes, whitespace goes, `1.0` becomes `1` — so
   * an HMAC taken over `JSON.stringify(req.body)` fails for requests that are
   * perfectly valid. `signature.test.ts` asserts exactly that.                  */

  const rawBody = (req as MedusaRequest & { rawBody?: Buffer | string }).rawBody

  if (rawBody === undefined) {
    // A deployment fault, not a bad request: the middleware that preserves the
    // raw body is not in place, so no signature can ever verify here. Answering
    // 401 would blame Razorpay for our own misconfiguration and hide it behind a
    // plausible-looking "bad signature" line in the logs.
    console.error(
      '[hooks/razorpay] rawBody is absent — preserveRawBody is not configured for this route. ' +
        'No signature can verify. See api/middlewares.ts.',
    )
    res.status(500).json({ code: 'raw_body_unavailable', message: 'Webhook cannot be verified.' })
    return
  }

  const signature = headerValue(req, 'x-razorpay-signature')
  const eventId = headerValue(req, 'x-razorpay-event-id')
  const secret = process.env['RAZORPAY_WEBHOOK_SECRET'] ?? ''

  let verified: boolean
  try {
    verified = verifyWebhookSignature({
      raw_body: rawBody,
      signature: signature ?? '',
      webhook_secret: secret,
    })
  } catch (error) {
    // `PaymentSignatureError` — the secret is unset. Deliberately NOT reported as
    // a failed signature: an unset RAZORPAY_WEBHOOK_SECRET would otherwise look
    // identical to a forged request, and every real payment would 401 while the
    // logs read "bad signature". 500 makes Razorpay retry, which is correct —
    // once the secret is deployed, the retry succeeds and no payment is lost.
    console.error(
      `[hooks/razorpay] cannot verify: ${error instanceof Error ? error.message : String(error)}`,
    )
    res.status(500).json({
      code: 'signature_verification_unavailable',
      message: 'Webhook verification is not configured.',
    })
    return
  }

  if (!verified) {
    // 401 and no retry. A signature that does not verify will not verify on the
    // fifth attempt either, and this is the one answer here that should make
    // somebody look at the dashboard.
    console.warn('[hooks/razorpay] signature did not verify; request refused.')
    res.status(401).json({ code: 'invalid_signature', message: 'Signature did not verify.' })
    return
  }

  /* ── Classify. Only now is the body trustworthy enough to read. ─────────── */

  let classified
  try {
    classified = classifyWebhook({
      body: req.body as RazorpayWebhookBody,
      event_id: eventId ?? '',
    })
  } catch (error) {
    if (error instanceof WebhookPayloadError) {
      // A signed body that is not a webhook. Worth a loud line — it means the
      // signing secret is shared with something that is not Razorpay — but not
      // worth a retry, because the next delivery will be the same bytes.
      console.error(`[hooks/razorpay] signed body is not a webhook: ${error.message}`)
      res.status(200).json({ received: true, acted: false, reason: 'unrecognised_payload' })
      return
    }
    throw error
  }

  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  /* ── 2. Deduplicate (§43.4, I4) ─────────────────────────────────────────── */

  const now = new Date()
  const claim = await compliance.beginIdempotent({
    scope: IDEMPOTENCY_SCOPE,
    key: classified.dedupe_key,
    now,
    reclaimAfterSeconds: IDEMPOTENCY_RECLAIM_SECONDS,
  })

  if (claim.outcome === 'replay') {
    // Answer the original, verbatim. A redelivery must be indistinguishable from
    // the first — and because that first answer is stored, Razorpay stops
    // retrying whatever it was.
    res.status(claim.response.status).json(claim.response.body)
    return
  }

  if (claim.outcome === 'in_flight') {
    // A concurrent delivery of the same event is still running. 200, not 409:
    // the work IS being done, and making Razorpay retry would only queue a
    // second attempt behind the first.
    res.status(200).json({ received: true, acted: false, reason: 'in_progress' })
    return
  }

  const respond = async (status: number, body: Record<string, unknown>): Promise<void> => {
    await compliance.completeIdempotent({
      scope: IDEMPOTENCY_SCOPE,
      key: classified.dedupe_key,
      response: { status, body },
    })
    res.status(status).json(body)
  }

  try {
    await handleVerifiedWebhook({ req, respond, classified, now, compliance })
  } catch (error) {
    // Retryable. Release the claim so Razorpay's next delivery is processed
    // rather than told "already in progress" by a request that has died.
    await compliance.abandonIdempotent({
      scope: IDEMPOTENCY_SCOPE,
      key: classified.dedupe_key,
    })
    throw error
  }
}

/** The webhook itself, once it is genuine and known to be new. */
async function handleVerifiedWebhook(input: {
  req: MedusaRequest
  respond: (status: number, body: Record<string, unknown>) => Promise<void>
  classified: ReturnType<typeof classifyWebhook>
  now: Date
  compliance: ComplianceModuleService
}): Promise<void> {
  const { req, respond, classified, now, compliance } = input

  if (classified.outcome === WEBHOOK_OUTCOMES.IGNORED) {
    // Recognised, deliberately not acted on, and *recorded* — the idempotency row
    // above is what makes "we saw this and chose not to act" a fact rather than
    // an absence. See `RAZORPAY_EVENTS`.
    await respond(200, { received: true, acted: false, reason: 'event_not_subscribed' })
    return
  }

  const payments: PaymentsModuleService = req.scope.resolve(PAYMENTS_MODULE)

  /* ── Which of our orders is this? ───────────────────────────────────────── */

  if (classified.razorpay_order_id === null) {
    // A payment or refund event carrying no Razorpay order. Nothing to resolve
    // against, and no amount of retrying produces one.
    console.warn('[hooks/razorpay] event carries no razorpay order id; nothing to resolve.')
    await respond(200, { received: true, acted: false, reason: 'no_order_reference' })
    return
  }

  const attempt = await payments.attemptByRazorpayOrder(classified.razorpay_order_id)

  if (attempt === null) {
    /* Unknown Razorpay order. This is a real, non-exceptional case: a session
     * created by another environment sharing the same Razorpay account — staging
     * firing at production, which §17.1's sandbox-credentials rule exists to
     * prevent and which happens anyway.
     *
     * 200 and stop. Retrying will not make the order appear, and a 500 here means
     * Razorpay retries a foreign event until it dead-letters. */
    console.warn(
      `[hooks/razorpay] no payment_attempt for razorpay order ${classified.razorpay_order_id}; ignoring.`,
    )
    await respond(200, { received: true, acted: false, reason: 'unknown_order' })
    return
  }

  /* ── Refunds: record, do not transition ─────────────────────────────────── *
   *
   * A refund settling does not move an order — the order was already moved to
   * `cancelled`, `cancelled_no_response` or `remake` by whatever decided to
   * refund, and §43.3 has no state for "refund landed". What a refund webhook
   * closes is the *effect*: the outbox row that owed `refund_payment` is what was
   * outstanding, and this is the confirmation it completed.
   *
   * So it is audited and it stops. Inventing a transition here would create a
   * state change §43.3 does not define, which is the quiet policy authorship the
   * lifecycle package exists to prevent.                                        */

  if (
    classified.outcome === WEBHOOK_OUTCOMES.REFUND_PROCESSED ||
    classified.outcome === WEBHOOK_OUTCOMES.REFUND_FAILED
  ) {
    const failed = classified.outcome === WEBHOOK_OUTCOMES.REFUND_FAILED

    await compliance.recordTransition({
      audit: {
        actor_id: SYSTEM_ACTOR.id,
        actor_role: 'system',
        action: failed ? 'refund_failed' : 'refund_processed',
        entity_type: 'order',
        entity_id: attempt.order_id,
        before: null,
        after: {
          razorpay_refund_id: classified.razorpay_refund_id,
          razorpay_payment_id: classified.razorpay_payment_id,
          amount_minor: classified.amount_minor,
        },
        ip: null,
        occurred_at: now,
      },
      // A failed refund is money we owe and have not returned. It needs a human,
      // and the exception queue is how §36.1 surfaces one — so it is queued as an
      // effect rather than left as an audit line nobody reads.
      effects: failed
        ? [
            {
              topic: EFFECTS.ESCALATE_TO_CALL,
              payload: {
                order_id: attempt.order_id,
                reason: 'refund_failed',
                razorpay_refund_id: classified.razorpay_refund_id,
                occurred_at: now.toISOString(),
              },
              available_at: now,
            },
          ]
        : [],
    })

    await respond(200, { received: true, acted: true, outcome: classified.outcome })
    return
  }

  /* ── 3. Reconcile the amount ────────────────────────────────────────────── *
   *
   * Only for a confirmation. A failure carries whatever the customer tried to
   * pay, which is not required to match — and refusing to record a failure
   * because its amount was odd would leave the order stuck in `pending_payment`
   * until the sweeper abandoned it, replacing a clean "payment failed" with a
   * silent timeout.                                                            */

  if (classified.outcome === WEBHOOK_OUTCOMES.PAYMENT_CONFIRMED) {
    const amount = checkAmount({
      expected_minor: attempt.expected_amount_minor,
      received_minor: classified.amount_minor,
      received_currency: classified.currency,
    })

    if (!amount.ok) {
      /* Signature valid, money wrong. Almost certainly ours: a cart mutated in a
       * second tab between session creation and payment.
       *
       * The order does NOT move to `paid`. Marking it paid would fulfil a
       * short-paid order; marking it failed would tell a customer who has been
       * charged that their payment failed. Both are worse than stopping.
       *
       * 200, because retrying cannot fix it — a human must, and the escalation
       * effect is what puts it in front of one. */
      console.error(
        `[hooks/razorpay] amount mismatch on order ${attempt.order_id}: ` +
          `expected ${String(amount.expected_minor)}, received ${String(amount.received_minor)} ` +
          `${String(amount.received_currency)} (${amount.reason}).`,
      )

      await compliance.recordTransition({
        audit: {
          actor_id: SYSTEM_ACTOR.id,
          actor_role: 'system',
          action: 'payment_amount_mismatch',
          entity_type: 'order',
          entity_id: attempt.order_id,
          before: { expected_amount_minor: amount.expected_minor },
          after: {
            received_amount_minor: amount.received_minor,
            received_currency: amount.received_currency,
            reason: amount.reason,
            razorpay_payment_id: classified.razorpay_payment_id,
          },
          ip: null,
          occurred_at: now,
          reason:
            'Payment settled for an amount that does not match the order. The order has NOT been ' +
            'marked paid and has NOT been marked failed; both would be wrong. A human must reconcile.',
        },
        effects: [
          {
            topic: EFFECTS.ESCALATE_TO_CALL,
            payload: {
              order_id: attempt.order_id,
              reason: 'payment_amount_mismatch',
              expected_amount_minor: amount.expected_minor,
              received_amount_minor: amount.received_minor,
              occurred_at: now.toISOString(),
            },
            available_at: now,
          },
        ],
      })

      await respond(200, { received: true, acted: false, reason: amount.reason })
      return
    }
  }

  /* ── Settle the attempt, once ───────────────────────────────────────────── *
   *
   * The compare-and-swap inside `settleAttempt` is the second half of replay
   * protection: the idempotency key stops the same delivery being applied twice,
   * and this stops two *different* events racing on one row. Razorpay will send
   * `payment.failed` after `payment.captured` for a retried payment, in that
   * order, and a failure must not un-capture a settled attempt.                 */

  const confirmed = classified.outcome === WEBHOOK_OUTCOMES.PAYMENT_CONFIRMED

  const settled = await payments.settleAttempt({
    attemptId: attempt.id,
    status: confirmed ? 'captured' : 'failed',
    razorpayPaymentId: classified.razorpay_payment_id,
    failureReason: confirmed ? null : classified.failure_reason,
    at: now,
  })

  if (!settled) {
    // Already terminal. Not an error and not worth a retry: whichever event got
    // here first did the work, and doing it again would emit the effects twice.
    await respond(200, {
      received: true,
      acted: false,
      reason: 'attempt_already_settled',
      order_id: attempt.order_id,
    })
    return
  }

  /* ── 4. Move the order through the machine ──────────────────────────────── */

  const lifecycle: OrderLifecycleModuleService = req.scope.resolve(ORDER_LIFECYCLE_MODULE)
  const [record] = await lifecycle.listOrderLifecycles({ order_id: attempt.order_id })

  if (record === undefined) {
    // An attempt whose order has no lifecycle row. Not recoverable by retrying,
    // and a genuine data fault worth escalating rather than swallowing.
    console.error(
      `[hooks/razorpay] order ${attempt.order_id} has a payment attempt but no lifecycle record.`,
    )
    await respond(200, { received: true, acted: false, reason: 'no_lifecycle_record' })
    return
  }

  const event = confirmed ? ORDER_EVENTS.PAYMENT_CONFIRMED : ORDER_EVENTS.PAYMENT_FAILED

  const outcome: TransitionOutcome = transition({
    state: record.lifecycle_state as OrderLifecycleState,
    event,
    context: {
      orderId: attempt.order_id,
      hasPersonalisedLine: record.has_personalised_line,
      proofRoundsUsed: record.proof_rounds_used,
      chaseAttemptsMade: record.chase_attempts_made,
      /**
       * THE BOOLEAN THIS WHOLE ROUTE EXISTS TO PRODUCE.
       *
       * `true` here and nowhere else in the codebase. The admin transition
       * endpoint passes `false` deliberately — §43.4: money confirmations arrive
       * from Razorpay, never from a person clicking a button — and
       * `guardPaymentSignatureVerified` refuses `payment_confirmed` without it.
       *
       * It is `true` because the HMAC verified at the top of this function, and
       * for no other reason. Nothing between there and here can set it.
       */
      paymentSignatureVerified: true,
    },
    actor: SYSTEM_ACTOR,
    occurredAt: now.toISOString(),
  })

  if (!outcome.ok) {
    /* The machine refused. Usually benign and usually one thing: the order has
     * already left `pending_payment`, because a redelivery under a different
     * dedupe key got here first or an operator cancelled it.
     *
     * Audited — a refused money event is exactly the kind of thing somebody asks
     * about three weeks later — and answered 200, because retrying will produce
     * the same refusal. */
    await compliance.recordTransition({
      audit: {
        actor_id: SYSTEM_ACTOR.id,
        actor_role: 'system',
        action: 'payment_webhook_refused',
        entity_type: 'order',
        entity_id: attempt.order_id,
        before: { lifecycle_state: outcome.from },
        after: { event, refusal_code: outcome.code, refused: true },
        ip: null,
        occurred_at: now,
      },
      effects: [],
    })

    await respond(200, {
      received: true,
      acted: false,
      reason: outcome.code,
      order_id: attempt.order_id,
    })
    return
  }

  /* Write order is load-bearing, for the reason set out at length in the
   * transition endpoint (OQ11): the lifecycle row cannot join compliance's
   * transaction across the §4.2 module boundary, so the state moves first. The
   * surviving failure mode is an order that moved with no audit row — recoverable
   * — rather than effects dispatched for a transition that never happened, which
   * on this path would mean a confirmation email for an unpaid order. */

  const applied = await lifecycle.applyTransition({
    id: record.id,
    expectedState: outcome.from,
    nextState: outcome.to,
    incrementProofRound: false,
    resetChaseAttempts: false,
  })

  if (applied === null) {
    // Lost the race; nothing was written. 200 — the winner did the work.
    await respond(200, {
      received: true,
      acted: false,
      reason: 'state_changed_concurrently',
      order_id: attempt.order_id,
    })
    return
  }

  await compliance.recordTransition({
    audit: {
      actor_id: SYSTEM_ACTOR.id,
      actor_role: 'system',
      action: 'order_transitioned',
      entity_type: 'order',
      entity_id: attempt.order_id,
      before: { lifecycle_state: outcome.from },
      after: {
        lifecycle_state: outcome.to,
        event,
        effects: outcome.effects,
        razorpay_payment_id: classified.razorpay_payment_id,
      },
      ip: null,
      occurred_at: now,
    },
    // Everything the machine named. Nothing is performed inline on this path:
    // every effect a payment causes touches money, a queue or a customer.
    effects: outcome.effects.map((topic) => ({
      topic,
      payload: {
        order_id: attempt.order_id,
        from: outcome.from,
        to: outcome.to,
        event,
        actor_role: SYSTEM_ACTOR.role,
        actor_id: SYSTEM_ACTOR.id,
        occurred_at: now.toISOString(),
      },
      available_at: now,
    })),
  })

  /* ── The tax invoice (§30.4, G7) ─────────────────────────────────────────── *
   *
   * Issued here, after the order is `paid`, and **never before**: a tax invoice is
   * a document asserting a supply was made for a consideration received, so
   * numbering one against an unpaid order would put a claim in a statutory series
   * that is not yet true.
   *
   * ─────────────────────────────────────────────────────────────────────────────
   * A FAILED INVOICE MUST NOT UN-PAY AN ORDER
   *
   * This runs *after* the transition and its failure is swallowed to a log line,
   * which is the opposite of the posture everywhere else in this route — so it is
   * argued rather than assumed.
   *
   * The money has arrived and the order has moved. Throwing here would answer 500,
   * Razorpay would retry, the idempotency key would replay the stored response…
   * except there is no stored response yet, so the retry would re-run the
   * transition, find it already applied, and answer "already settled" — leaving the
   * order paid, the customer emailed, and the invoice never attempted again.
   *
   * Paid-but-uninvoiced is a recoverable state a human or a job finishes in an
   * afternoon. There is no recoverable state on the other side of a 500 here.
   * ───────────────────────────────────────────────────────────────────────────── */

  let invoiceNumber: string | null = null

  if (confirmed) {
    const sellerState = sellerStateCodeFromEnv()

    if (sellerState === null) {
      console.error(
        `[hooks/razorpay] TMM_SELLER_GST_STATE_CODE is unset, so order ${attempt.order_id} is paid ` +
          `and cannot be invoiced. No number has been consumed. See docs/secrets.md.`,
      )
    } else {
      const issued = await issueInvoiceForOrder(req.scope, {
        orderId: attempt.order_id,
        sellerStateCode: sellerState,
        now,
      }).catch((error: unknown) => ({
        ok: false as const,
        reason: error instanceof Error ? error.message : String(error),
      }))

      if (issued.ok) {
        invoiceNumber = issued.number
      } else {
        console.error(
          `[hooks/razorpay] order ${attempt.order_id} is paid but not invoiced: ${issued.reason}`,
        )
      }
    }
  }

  await respond(200, {
    received: true,
    acted: true,
    order_id: attempt.order_id,
    from: outcome.from,
    to: outcome.to,
    effects: outcome.effects,
    // Null when the order is paid and the invoice could not be issued. Surfaced in
    // the response rather than only logged, so a reconciliation job can ask this
    // endpoint's own record what happened.
    invoice_number: invoiceNumber,
  })
}

/** A single header value, whichever way the proxy delivered it. */
function headerValue(req: MedusaRequest, name: string): string | undefined {
  const raw = req.headers[name]
  if (Array.isArray(raw)) return raw[0]
  return typeof raw === 'string' ? raw : undefined
}
