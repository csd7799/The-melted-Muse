/**
 * The template catalogue — §23.1's messages, addressed by event and channel.
 *
 * D15: *"templates addressed by event and locale, dispatched through the outbox
 * (I4), with the channel a row rather than a branch."* This is that table. It
 * holds no copy: the body lives in a React Email component in the backend
 * (§12 — "version-controlled in the repository … because an email template edited
 * in a vendor UI is untested, unreviewed and unrevertable"). What lives here is
 * everything a *policy* needs to know about a message before deciding to send it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO PROPERTIES THAT ARE ASSERTED, NOT DOCUMENTED
 *
 *   - **Every event has a template on the guaranteed channel.** With WhatsApp
 *     deferred (D15) that means every event has an email template, and
 *     `templates.test.ts` fails if one is added without. A `proof_ready` with no
 *     deliverable template is an order that stalls to a C1 cancellation.
 *   - **`renders_without_images` is true for every transactional template.**
 *     §23.2: *"Every email must render usefully with images blocked"* — and §12
 *     names the proof-approval email as the one that must never fail to render.
 *     A large share of recipients block images by default, and an all-image email
 *     is invisible to them.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  CHANNELS,
  MESSAGE_CLASSES,
  MESSAGE_EVENTS,
  MessagingPolicyError,
  type Channel,
  type MessageClass,
  type MessageEvent,
} from './types.ts'

export type MessageTemplate = {
  readonly id: string
  readonly event: MessageEvent
  readonly channel: Channel
  readonly message_class: MessageClass
  /** Email only; null on a channel with no subject line. */
  readonly subject: string | null
  /** §23.2 — must read usefully with images blocked. */
  readonly renders_without_images: boolean
  /**
   * Variables the renderer requires. Checked before dispatch so a missing one is
   * a refused send rather than an email reading "Hello {{name}}".
   */
  readonly required_variables: readonly string[]
  /**
   * Exempt from the §23.2 frequency cap.
   *
   * True only where suppressing the message would break the purchase — the proof
   * loop above all. Every `true` here is a decision, which is why they are listed
   * rather than derived from the class: "transactional is exempt" would quietly
   * exempt a review invite, which is transactional and entirely skippable.
   */
  readonly cap_exempt: boolean
}

const EMAIL = CHANNELS.EMAIL

/**
 * The catalogue. Keyed by event, so `Record<MessageEvent, …>` makes it
 * exhaustive by type — a new event in `types.ts` does not compile until somebody
 * has decided how it is delivered.
 */
export const TEMPLATES: Readonly<Record<MessageEvent, readonly MessageTemplate[]>> = Object.freeze({
  [MESSAGE_EVENTS.ORDER_CONFIRMED]: [
    {
      id: 'email.order_confirmed.v1',
      event: MESSAGE_EVENTS.ORDER_CONFIRMED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Your order is confirmed — {{order_number}}',
      renders_without_images: true,
      required_variables: ['order_number', 'delivery_date', 'items'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PAYMENT_RECOVERY]: [
    {
      id: 'email.payment_recovery.v1',
      event: MESSAGE_EVENTS.PAYMENT_RECOVERY,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Your cart is still here — finish when you are ready',
      renders_without_images: true,
      // §18.2: the cart and the personalisation are never lost, so the link must
      // carry both. A recovery mail that drops the design is a new studio session.
      required_variables: ['recovery_url'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PROOF_READY]: [
    {
      id: 'email.proof_ready.v1',
      event: MESSAGE_EVENTS.PROOF_READY,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Please check your proof before we make it',
      /**
       * The proof image is the *subject* of this email and it will be blocked for
       * a large share of recipients. The template therefore leads with the link
       * and the deadline in text; §12 names this specific email as the one that
       * must never fail to render.
       */
      renders_without_images: true,
      required_variables: ['proof_url', 'respond_by', 'order_number'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PROOF_CHASE_FIRST]: [
    {
      id: 'email.proof_chase_first.v1',
      event: MESSAGE_EVENTS.PROOF_CHASE_FIRST,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Still waiting on your approval — {{order_number}}',
      renders_without_images: true,
      required_variables: ['proof_url', 'respond_by', 'order_number'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PROOF_CHASE_SECOND]: [
    {
      id: 'email.proof_chase_second.v1',
      event: MESSAGE_EVENTS.PROOF_CHASE_SECOND,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Last reminder — we cancel and refund if we do not hear back',
      renders_without_images: true,
      required_variables: ['proof_url', 'cancel_at', 'order_number'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PROOF_APPROVED]: [
    {
      id: 'email.proof_approved.v1',
      event: MESSAGE_EVENTS.PROOF_APPROVED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Approved — we are making it now',
      renders_without_images: true,
      required_variables: ['order_number', 'delivery_date'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.ORDER_CANCELLED_NO_RESPONSE]: [
    {
      id: 'email.order_cancelled_no_response.v1',
      event: MESSAGE_EVENTS.ORDER_CANCELLED_NO_RESPONSE,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'We have cancelled and refunded {{order_number}}',
      renders_without_images: true,
      required_variables: ['order_number', 'refund_amount_minor', 'refund_reference'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.ORDER_SHIPPED]: [
    {
      id: 'email.order_shipped.v1',
      event: MESSAGE_EVENTS.ORDER_SHIPPED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'On its way — {{order_number}}',
      renders_without_images: true,
      required_variables: ['order_number', 'courier', 'tracking_url', 'expected_delivery_date'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.ORDER_DELIVERED]: [
    {
      id: 'email.order_delivered.v1',
      event: MESSAGE_EVENTS.ORDER_DELIVERED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Delivered — {{order_number}}',
      renders_without_images: true,
      required_variables: ['order_number'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.INVOICE_ISSUED]: [
    {
      id: 'email.invoice_issued.v1',
      event: MESSAGE_EVENTS.INVOICE_ISSUED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Your invoice — {{invoice_number}}',
      renders_without_images: true,
      required_variables: ['invoice_number', 'invoice_url'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.REFUND_ISSUED]: [
    {
      id: 'email.refund_issued.v1',
      event: MESSAGE_EVENTS.REFUND_ISSUED,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'Your refund is on its way',
      renders_without_images: true,
      required_variables: ['order_number', 'refund_amount_minor', 'refund_reference'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.REVIEW_INVITE]: [
    {
      id: 'email.review_invite.v1',
      event: MESSAGE_EVENTS.REVIEW_INVITE,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.TRANSACTIONAL,
      subject: 'How was it?',
      renders_without_images: true,
      required_variables: ['review_url', 'product_title'],
      /**
       * **Not** cap-exempt, and this is the reason the flag is per template
       * rather than per class. A review invite is transactional in the sense that
       * it follows a purchase, and entirely skippable in the sense that nothing
       * breaks if the cap eats it. Suppressing a proof loses an order; suppressing
       * this loses a review.
       */
      cap_exempt: false,
    },
  ],
  [MESSAGE_EVENTS.LOW_STOCK]: [
    {
      id: 'email.low_stock.v1',
      event: MESSAGE_EVENTS.LOW_STOCK,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.OPERATIONAL,
      subject: 'Low stock: {{variant_count}} lines need attention',
      renders_without_images: true,
      required_variables: ['variant_count', 'lines'],
      // Capped deliberately: a festive morning can cross the threshold on twenty
      // lines in an hour, and twenty emails is how an owner learns to filter the
      // alert address (§34.4 — "nobody watches a dashboard at 11pm", and nobody
      // reads the twentieth alert either).
      cap_exempt: false,
    },
  ],
  [MESSAGE_EVENTS.PROOF_QUEUE_AGEING]: [
    {
      id: 'email.proof_queue_ageing.v1',
      event: MESSAGE_EVENTS.PROOF_QUEUE_AGEING,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.OPERATIONAL,
      subject: 'Proofs waiting: oldest is {{oldest_hours}}h',
      renders_without_images: true,
      required_variables: ['oldest_hours', 'pending_count'],
      /**
       * Cap-exempt, unlike low stock. §31.3 makes an ageing proof queue an
       * alert because it stalls orders on a deadline the customer was promised —
       * and the second day of a growing queue is exactly when a cap would eat
       * the warning.
       */
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.PAYMENT_FAILURE_SPIKE]: [
    {
      id: 'email.payment_failure_spike.v1',
      event: MESSAGE_EVENTS.PAYMENT_FAILURE_SPIKE,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.OPERATIONAL,
      subject: 'Payment failures above 15% for {{method}}',
      renders_without_images: true,
      required_variables: ['method', 'failure_rate', 'window_minutes'],
      cap_exempt: true,
    },
  ],
  [MESSAGE_EVENTS.RECONCILIATION_DISCREPANCY]: [
    {
      id: 'email.reconciliation_discrepancy.v1',
      event: MESSAGE_EVENTS.RECONCILIATION_DISCREPANCY,
      channel: EMAIL,
      message_class: MESSAGE_CLASSES.OPERATIONAL,
      subject: 'Settlement does not reconcile for {{settlement_date}}',
      renders_without_images: true,
      required_variables: ['settlement_date', 'difference_minor'],
      cap_exempt: true,
    },
  ],
})

/** Every template for an event, across channels. */
export function templatesFor(event: MessageEvent): readonly MessageTemplate[] {
  return TEMPLATES[event]
}

/**
 * The template for one event on one channel.
 *
 * Throws rather than returning null. A dispatcher that reaches this point has
 * already committed to sending something; "no template" is a deployment defect,
 * and the outbox row it fails on is preserved for a retry after the fix (I4).
 */
export function templateFor(event: MessageEvent, channel: Channel): MessageTemplate {
  const template = TEMPLATES[event].find((candidate) => candidate.channel === channel)

  if (template === undefined) {
    throw new MessagingPolicyError(
      `No \`${channel}\` template for \`${event}\`. Every event must have one on the guaranteed ` +
        'channel (§23.1); templates.test.ts asserts it, so this is a build that skipped its tests.',
    )
  }
  return template
}

/**
 * Variables the caller failed to supply.
 *
 * Returned rather than thrown so the dispatcher can log all of them at once —
 * fixing one, redeploying, and discovering the second is how a proof send takes
 * two hours instead of ten minutes.
 */
export function missingVariables(
  template: MessageTemplate,
  variables: Readonly<Record<string, unknown>>,
): readonly string[] {
  return template.required_variables.filter(
    (name) => variables[name] === undefined || variables[name] === null || variables[name] === '',
  )
}
