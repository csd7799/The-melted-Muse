/**
 * `@tmm/payments` — public surface.
 *
 * Roadmap **E7**. The provider-facing half of the purchase path: Razorpay
 * signature verification (§30.2, §43.4), the webhook vocabulary and its dedupe
 * key (§27.2), and the amount reconciliation that a verified signature does not
 * give you.
 *
 * Pure and zero-dependency apart from `node:crypto`, which is a built-in and not
 * an install. **Nothing here reads the environment** — every secret is a
 * parameter, which is what `scripts/check-env-example.mjs` requires of
 * `packages/` and what makes the verification testable against known vectors.
 *
 * No HTTP client lives here either. Creating a Razorpay order is a network call
 * and belongs in the backend module; what belongs in a pure package is the part
 * that decides whether to believe what came back.
 */

export {
  PaymentSignatureError,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from './signature.ts'

export {
  RAZORPAY_EVENTS,
  WEBHOOK_OUTCOMES,
  WebhookPayloadError,
  checkAmount,
  classifyWebhook,
  dedupeKeyFor,
  type AmountCheck,
  type RazorpayEvent,
  type RazorpayOrderEntity,
  type RazorpayPaymentEntity,
  type RazorpayRefundEntity,
  type RazorpayWebhookBody,
  type WebhookClassification,
  type WebhookOutcome,
} from './webhook.ts'
