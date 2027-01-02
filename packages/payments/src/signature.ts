/**
 * §30.2 / §43.4 — Razorpay signature verification.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "A PAYMENT EVENT WITHOUT A VERIFIED SIGNATURE IS NOT A PAYMENT EVENT"
 *
 * That sentence is already in the codebase — `packages/order-lifecycle/src/
 * context.ts` — and `guardPaymentSignatureVerified` already refuses to move an
 * order to `paid` without the boolean. **This file is what produces that
 * boolean**, and until now nothing did, which is why `docs/archive/e0-10-sandbox-order.md`
 * records the E0.10 walk as PARTIAL: it cannot get past `pending_payment`.
 *
 * The attack this closes is not exotic. `POST /hooks/razorpay` is a public
 * endpoint that grants goods. Anyone who can guess its shape can post
 * `{"event":"payment.captured", ...}` and, without verification, be shipped a
 * parcel. The HMAC is the only thing standing between that request and the
 * warehouse.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * TWO DIFFERENT SIGNATURES, WHICH ARE ROUTINELY CONFUSED
 *
 *   **The webhook signature** (`X-Razorpay-Signature`) is
 *   `HMAC_SHA256(raw_request_body, webhook_secret)`. It is the one that matters:
 *   §11.1 step 3 says fulfilment is triggered by the verified server-side
 *   webhook, never by a browser redirect.
 *
 *   **The checkout handshake signature** comes back to the *browser* from
 *   Razorpay Checkout and is `HMAC_SHA256(razorpay_order_id + "|" +
 *   razorpay_payment_id, key_secret)`. Different message, different key. It is
 *   verified so the redirect page can say something truthful, and it must never
 *   be the thing that moves an order to `paid` — it arrives over a channel the
 *   customer controls.
 *
 * Both are here, named apart, so a call site cannot pick the wrong one by
 * reaching for the only function available.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Thrown when verification cannot be *attempted* — an empty secret, a signature
 * that is not hex.
 *
 * Deliberately distinct from returning `false`. `false` means "this request was
 * not signed by Razorpay", which is an attack or a misconfiguration on their
 * side and answers 400. A throw means "we are not in a position to check", which
 * is a deployment fault on ours and must not be reported to the caller as a
 * failed signature — a missing `RAZORPAY_WEBHOOK_SECRET` would otherwise look
 * exactly like a forged request, and every real payment would silently 400 while
 * the logs said "bad signature".
 */
export class PaymentSignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentSignatureError'
  }
}

/**
 * Verify `X-Razorpay-Signature` against the **raw** request body.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * `raw_body` MUST BE THE BYTES AS RECEIVED
 *
 * Not the parsed object, and not `JSON.stringify` of the parsed object. A JSON
 * round-trip is not byte-preserving: key order can change, whitespace goes,
 * non-ASCII may be re-escaped, and `1.0` becomes `1`. Every one of those
 * produces a different HMAC over identical data, so a re-serialised body fails
 * verification for a request that was perfectly valid.
 *
 * The route must therefore read the body as a string or Buffer *before* any JSON
 * middleware touches it. This signature takes `string | Buffer` and nothing
 * else — an object parameter here would make the wrong thing the easy thing.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function verifyWebhookSignature(input: {
  readonly raw_body: string | Buffer
  readonly signature: string
  readonly webhook_secret: string
}): boolean {
  assertSecret(input.webhook_secret, 'RAZORPAY_WEBHOOK_SECRET')

  const expected = createHmac('sha256', input.webhook_secret)
    .update(typeof input.raw_body === 'string' ? Buffer.from(input.raw_body, 'utf8') : input.raw_body)
    .digest('hex')

  return constantTimeEquals(expected, input.signature)
}

/**
 * Verify the signature Razorpay Checkout hands back to the browser.
 *
 * **This must never be what moves an order to `paid`** (§11.1 step 3, §30.2).
 * It travels through the customer's browser, so a customer who abandons at the
 * bank page and closes the tab produces no callback at all — the webhook still
 * arrives and the order still completes. Treating this as the trigger makes
 * fulfilment depend on a redirect, which is the failure §30.2 names.
 *
 * What it is legitimately for: letting the return page say "payment received"
 * without waiting for the webhook, and refusing to say it when the parameters
 * were tampered with on the way back.
 */
export function verifyCheckoutSignature(input: {
  readonly razorpay_order_id: string
  readonly razorpay_payment_id: string
  readonly signature: string
  readonly key_secret: string
}): boolean {
  assertSecret(input.key_secret, 'RAZORPAY_KEY_SECRET')

  if (input.razorpay_order_id === '' || input.razorpay_payment_id === '') {
    throw new PaymentSignatureError(
      'A checkout signature covers `order_id|payment_id`. An empty component would make the ' +
        'message ambiguous — `a|` and `|a` are different payments with the same digest input if ' +
        'either side is allowed to be empty.',
    )
  }

  const expected = createHmac('sha256', input.key_secret)
    .update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`, 'utf8')
    .digest('hex')

  return constantTimeEquals(expected, input.signature)
}

/**
 * Compare two hex digests without leaking their difference through timing.
 *
 * `===` on strings short-circuits at the first differing character, which lets
 * an attacker with enough samples recover a valid signature one nibble at a
 * time. That attack is impractical over the public internet and completely
 * practical against a service behind a fast local network, and the fix costs
 * nothing.
 *
 * Length is compared first and *not* in constant time, deliberately: the length
 * of a SHA-256 hex digest is public information (it is always 64), so a wrong
 * length is a malformed request rather than a partially-correct guess.
 * `timingSafeEqual` also throws on mismatched lengths, so the check has to
 * happen either way.
 */
function constantTimeEquals(expected: string, provided: string): boolean {
  if (typeof provided !== 'string' || provided.length !== expected.length) return false

  const expectedBytes = Buffer.from(expected, 'utf8')
  const providedBytes = Buffer.from(provided, 'utf8')

  // Buffer.from on a non-ASCII string can produce a different byte length from
  // the character length checked above. Re-check rather than let timingSafeEqual
  // throw on a request an attacker chose the encoding of.
  if (expectedBytes.length !== providedBytes.length) return false

  return timingSafeEqual(expectedBytes, providedBytes)
}

function assertSecret(secret: string, name: string): void {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new PaymentSignatureError(
      `${name} is empty. Verification cannot be attempted without it, and reporting that as a ` +
        'failed signature would make a missing deployment secret indistinguishable from a forged ' +
        'request — every real payment would 400 while the logs read "bad signature". ' +
        'See docs/secrets.md.',
    )
  }
}
