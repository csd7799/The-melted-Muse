/**
 * Creating a Razorpay order — the one network call E7's checkout path makes.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A FILE AND NOT A LINE IN THE ROUTE
 *
 * Three reasons, and the third is the one that matters most:
 *
 *   1. **`@tmm/payments` must stay pure.** It verifies signatures and classifies
 *      webhooks against known vectors with no network and no environment, which
 *      is what lets `scripts/check-env-example.mjs` assert that nothing in
 *      `packages/` reads `process.env`. An HTTP client there would end that.
 *
 *   2. **One place reads the keys.** §17.1 requires sandbox credentials
 *      everywhere except production, and a key read at two call sites is a key
 *      that is right at one of them.
 *
 *   3. **It is a port, so the checkout route is testable.** `createRazorpayOrder`
 *      is injected into the route rather than imported by it, which means the
 *      checkout path can be exercised end to end against a fixture — no Razorpay
 *      account, no network, no sandbox rate limit. §32 asks for high coverage on
 *      money logic, and money logic behind an un-fakeable `fetch` does not get it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * DECISIONS.md records the account already exists (2026-08-07); what remains is
 * the sandbox key pair and, before go-live, the webhook signing secret. See
 * `docs/secrets.md`.
 */

/** What the checkout route needs back to open hosted checkout in the browser. */
export type RazorpayOrder = {
  /** `order_MkV1abc`. Written to `payment_attempt.razorpay_order_id`. */
  readonly id: string
  /** Integer paise, echoed back. Checked against what we asked for. */
  readonly amount: number
  readonly currency: string
}

/**
 * The port. One function, injected — see reason (3) above.
 *
 * `receipt` carries **our** order id, so a Razorpay dashboard row can be traced
 * back without a database. `notes` deliberately carries nothing else: §19's
 * redaction rules apply to anything sent to a third party, and a gift note or a
 * personalisation string in a payment provider's metadata is both a data-
 * protection problem and permanent.
 */
export type CreateRazorpayOrder = (input: {
  readonly amountMinor: number
  readonly receipt: string
  readonly notes?: Readonly<Record<string, string>>
}) => Promise<RazorpayOrder>

export class RazorpayError extends Error {
  readonly status: number | undefined

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'RazorpayError'
    this.status = status
  }
}

/** Razorpay's REST base. Not configurable: there is one, and it is not per-tenant. */
const RAZORPAY_API = 'https://api.razorpay.com/v1'

/**
 * The real implementation.
 *
 * `amount` is sent in **paise**, which is Razorpay's own unit and therefore the
 * same integer minor unit §43.4 requires everywhere we own. This boundary needs no
 * conversion, and that is worth stating precisely because the *other* boundary
 * does: Medusa's own order API takes major units as decimals (see the note in
 * `scripts/e0-10-sandbox-order.ts`). Two providers, two conventions, and only one
 * of them agrees with ours.
 */
export function razorpayOrderCreator(config: {
  readonly keyId: string
  readonly keySecret: string
  /** Injected so a test can drive this without a network. Defaults to global fetch. */
  readonly fetchImpl?: typeof fetch
}): CreateRazorpayOrder {
  if (config.keyId === '' || config.keySecret === '') {
    throw new RazorpayError(
      'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must both be set before a payment session can be ' +
        'opened. Refusing at construction rather than at the first checkout, so a misconfigured ' +
        'deploy fails on boot instead of on a customer. See docs/secrets.md.',
    )
  }

  const doFetch = config.fetchImpl ?? fetch
  const authorization = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`

  return async (input) => {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor < 100) {
      // Razorpay's own floor is ₹1. Refused here rather than sent, so the failure
      // names the real cause instead of arriving as a provider validation error.
      throw new RazorpayError(
        `Refusing to open a payment session for ${String(input.amountMinor)} paise. Amounts are ` +
          'whole paise (§43.4) and Razorpay will not accept less than 100 (₹1).',
      )
    }

    const response = await doFetch(`${RAZORPAY_API}/orders`, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({
        amount: input.amountMinor,
        currency: 'INR',
        receipt: input.receipt,
        /**
         * Capture automatically.
         *
         * The alternative — authorise now, capture later — is the wrong shape for
         * this business. `payment.authorized` is a hold, not money (see
         * `RAZORPAY_EVENTS`), and a two-step flow means either shipping against a
         * hold or holding a customer's funds while a proof is approved. §11.1
         * pays for the order at checkout and refunds if the proof is never
         * approved (C1), which needs the money captured.
         */
        payment_capture: 1,
        ...(input.notes === undefined ? {} : { notes: input.notes }),
      }),
    })

    if (!response.ok) {
      // The provider's message is included because it is genuinely diagnostic
      // ("amount exceeds maximum permitted", "order receipt already exists") and
      // contains nothing about the customer.
      const detail = await response.text().catch(() => '')
      throw new RazorpayError(
        `Razorpay refused to create an order (HTTP ${String(response.status)}): ${detail.slice(0, 500)}`,
        response.status,
      )
    }

    const body = (await response.json()) as Partial<RazorpayOrder>

    if (typeof body.id !== 'string' || typeof body.amount !== 'number') {
      throw new RazorpayError(
        'Razorpay returned 200 with no usable order id. Refusing to record a payment attempt ' +
          'against a session that may not exist.',
      )
    }

    /**
     * Check the echo.
     *
     * Razorpay returns the amount it recorded, and it is the amount the customer
     * will be charged. If it is not the amount we asked for, the session is wrong
     * and the mismatch would surface much later — as a `checkAmount` failure on
     * the webhook, after the customer has paid, when the only remedies are a
     * refund and an apology. One comparison here turns that into a clean failure
     * before the browser ever opens checkout.
     */
    if (body.amount !== input.amountMinor) {
      throw new RazorpayError(
        `Razorpay recorded ${String(body.amount)} paise for a session we opened at ` +
          `${String(input.amountMinor)}. Refusing to proceed — the customer would be charged the ` +
          'wrong amount and the webhook would reject their own payment.',
      )
    }

    return { id: body.id, amount: body.amount, currency: body.currency ?? 'INR' }
  }
}

/**
 * Build the creator from the environment, or explain what is missing.
 *
 * Returns `null` rather than throwing when the keys are absent, so a development
 * store with no Razorpay credentials still boots and still serves COD checkouts —
 * which is the whole of the flow that does not need a provider. A prepaid checkout
 * on such a store gets a clear 503 from the route rather than a crash at import,
 * and the difference matters: the seed script, the migrations and `medusa build`
 * all load this tree.
 */
export function razorpayFromEnv(): CreateRazorpayOrder | null {
  const keyId = process.env['RAZORPAY_KEY_ID'] ?? ''
  const keySecret = process.env['RAZORPAY_KEY_SECRET'] ?? ''

  if (keyId === '' || keySecret === '') return null

  return razorpayOrderCreator({ keyId, keySecret })
}
