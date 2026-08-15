import { model } from '@medusajs/framework/utils'

/**
 * One attempt to pay for one order — the join between our order and Razorpay's.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS TABLE EXISTS WHEN MEDUSA ALREADY HAS `payment`
 *
 * §5.1 is emphatic that the engine's `payment` / `payment_collection` are not to
 * be rebuilt, and they are not being rebuilt. What the engine's tables do not
 * hold is the **correspondence a webhook needs to resolve**: a signed
 * `payment.captured` arrives carrying `razorpay_order_id` and nothing else we
 * recognise, and the handler's first question is *which of our orders is this*.
 *
 * Answering it by scanning the engine's payment metadata is a query on a JSON
 * column on the money path. Answering it here is one indexed read, and the index
 * is unique, which is also what makes the webhook's replay protection a database
 * guarantee rather than an application convention.
 *
 * The second reason is `expected_amount_minor`. `checkAmount` in `@tmm/payments`
 * needs to know what the order was worth **when the Razorpay session was
 * created** — not what the cart says now. A cart mutated in a second tab between
 * session creation and payment is exactly the mismatch that check exists to
 * catch, and it can only be caught against a figure frozen at the earlier moment.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **One row per attempt, never updated in place to record a retry.** A customer
 * whose UPI mandate times out and who then pays by card produces two rows, and
 * both are wanted: the first is why §31.3's payment-failure alert fires, and the
 * pair is what a support conversation needs. Overwriting the first would leave the
 * business unable to see its own failure rate.
 *
 * @see packages/payments — signature verification, classification, `checkAmount`
 * @see apps/backend/src/api/hooks/razorpay/route.ts — the only reader on the hot path
 */
export const PaymentAttempt = model
  .define('payment_attempt', {
    id: model.id().primaryKey(),

    /** Our order. Not a foreign key — §4.2's module boundary. */
    order_id: model.text(),

    /**
     * Razorpay's order id (`order_MkV1abc`), created server-side before the
     * browser opens checkout (§11.1 step 2).
     *
     * Nullable for a COD attempt, which never opens a Razorpay session at all —
     * §11.2: COD is an order property, not a payment method. The row still exists
     * so that "how was this order meant to be paid for" has one answer in one
     * place.
     */
    razorpay_order_id: model.text().nullable(),

    /** Razorpay's payment id (`pay_MkV1xyz`). Null until a payment is attempted. */
    razorpay_payment_id: model.text().nullable(),

    /**
     * The method the customer chose, from `PAYMENT_METHODS` in `@tmm/checkout`.
     *
     * What they *chose*, not what Razorpay reports having used. The two can differ
     * — a wallet top-up that falls back to a card — and both are worth having:
     * this column is the funnel metric, and the webhook's `method` is the
     * settlement fact.
     */
    method: model.enum(['upi', 'card', 'netbanking', 'wallet', 'emi', 'cod']),

    /**
     * What the order was worth when this attempt was created. Integer paise.
     *
     * The reference `checkAmount` compares a webhook against. Frozen here
     * deliberately — see the header.
     */
    expected_amount_minor: model.number(),

    /**
     * `initiated` — the session exists; the customer may or may not have seen it.
     * `authorized` — a hold exists. **Not paid**; goods must not move.
     * `captured`  — the money is ours. The only state that pays for an order.
     * `failed`    — did not go through. §43.3's `payment_failed`.
     * `abandoned` — the reservation TTL expired with no outcome (§27.2). Distinct
     *               from `failed`: nothing went wrong, the customer left. The
     *               recovery message differs and so does what §31.3 should alert
     *               on, since a wave of abandonment is a checkout problem and a
     *               wave of failures is a gateway problem.
     */
    status: model
      .enum(['initiated', 'authorized', 'captured', 'failed', 'abandoned'])
      .default('initiated'),

    /**
     * §18.2's partial advance, when the COD policy required one. Integer paise,
     * zero otherwise.
     *
     * On the attempt rather than the order because it is a property of *how this
     * attempt settles*: the advance is prepaid through Razorpay and the balance is
     * collected by the courier, and the split has to survive on the record that
     * the courier's remittance is reconciled against.
     */
    advance_amount_minor: model.number().default(0),

    /**
     * Razorpay's failure reason, as classified. Null unless `status = failed`.
     *
     * Subject to §19's redaction rules: a reason code and a provider description,
     * never a card number, a VPA or a bank reference.
     */
    failure_reason: model.text().nullable(),

    /** When Razorpay confirmed capture. The moment the order became payable-for. */
    captured_at: model.dateTime().nullable(),
  })
  .indexes([
    /**
     * THE WEBHOOK'S ONLY LOOKUP, and the reason it is unique.
     *
     * Unique means one Razorpay order maps to one of ours, which the handler can
     * then rely on: a `payment.captured` cannot ambiguously match two attempts.
     * Partial on `deleted_at IS NULL` and on the column being present, because a
     * COD attempt has no Razorpay order and several nulls must not collide.
     */
    {
      on: ['razorpay_order_id'],
      unique: true,
      where: 'deleted_at IS NULL AND razorpay_order_id IS NOT NULL',
    },

    /** "How did this order's payments go" — support, and §31.3's failure rate. */
    { on: ['order_id'] },

    /**
     * The TTL sweeper's query: attempts still `initiated`, oldest first. Partial,
     * so the index holds the in-flight set rather than every payment the business
     * has ever taken.
     */
    { on: ['created_at'], where: "status = 'initiated' AND deleted_at IS NULL" },
  ])

export default PaymentAttempt
