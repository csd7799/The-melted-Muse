import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'

import { PAYMENTS_MODULE } from '../../../../modules/payments'
import type PaymentsModuleService from '../../../../modules/payments/service'

/**
 * `POST /store/checkout/recover` — §18.2's promise, kept.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "THE CART AND THE PERSONALISATION ARE NEVER LOST"
 *
 * §18.2 states it and §43.3 turns it into an effect (`trigger_payment_recovery`)
 * hanging off `payment_failed`. This endpoint is where the customer lands.
 *
 * The failure it addresses is specific and common in India: a UPI mandate that
 * times out, a bank page that 500s, a card needing a second OTP that never
 * arrived. **Nothing about the cart is wrong.** Making the customer rebuild a
 * personalised design from scratch — choosing the font again, re-uploading the
 * photograph of their daughter — is how a recoverable failure becomes a lost sale,
 * so this returns the **cart id**, not a landing page.
 *
 * OUTSIDE AUTHENTICATION, DELIBERATELY — D6
 *
 * The same reasoning as the proof link: this arrives by email on a phone the
 * customer may never have logged in on, and putting it behind a login would cost
 * the recovery rate the endpoint exists for. The token is the credential: 256 bits
 * from `randomBytes`, single-purpose, expiring, and stored only as a SHA-256 hash
 * (see `models/recovery-link.ts`).
 *
 * WHY POST AND NOT GET
 *
 * It consumes the token — one use, then never again. A GET would be consumed by an
 * email client's link prefetcher, a corporate scanner or a chat app's preview
 * fetch, and the customer would arrive at a link somebody else's robot had already
 * spent. That failure is silent, unreproducible, and reads to the customer as "the
 * link you sent me doesn't work".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/checkout/src/recovery.ts — the schedule, and `checkRecoveryLink`
 * @see apps/backend/src/modules/payments/service.ts#claimRecoveryLink
 */

type RecoverBody = {
  token?: unknown
}

export async function POST(req: MedusaRequest<RecoverBody>, res: MedusaResponse): Promise<void> {
  const raw = req.body?.token

  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`token` is required.')
  }

  const payments: PaymentsModuleService = req.scope.resolve(PAYMENTS_MODULE)

  const claim = await payments.claimRecoveryLink({ token: raw.trim(), now: new Date() })

  if (!claim.ok) {
    /* ─────────────────────────────────────────────────────────────────────────
     * THREE REASONS, THREE DIFFERENT SENTENCES, ONE STATUS.
     *
     * §33.2 asks an error to state the problem and the remedy, and these three
     * remedies are genuinely different: retry, place the order again, or ask us.
     * Collapsing them into "invalid link" is the version that generates a support
     * ticket.
     *
     * All three answer **410 Gone** rather than 404. The distinction matters to a
     * client: 404 invites a retry against a URL that might work later, and none of
     * these ever will. `consumed` and `expired` are unambiguously gone, and
     * `unknown` is answered the same way deliberately — see below.
     * ───────────────────────────────────────────────────────────────────────── */

    const message =
      claim.reason === 'consumed'
        ? 'This link has already been used — your order was completed. Check your email for the ' +
          'confirmation, or contact us if it has not arrived.'
        : claim.reason === 'expired'
          ? 'This link has expired. Prices and stock move, so we stop these links after a few ' +
            'days rather than restore a basket we may no longer be able to send. Your items are ' +
            'still in the shop.'
          : 'This link is not one we recognise. Check that you copied the whole address from the ' +
            'email — they are long and easy to truncate.'

    /**
     * `unknown` is answered identically to the other two, and that is a security
     * decision rather than laziness.
     *
     * A distinct status or timing for "no such token" turns this endpoint into an
     * oracle: an attacker enumerating tokens learns which of their guesses exist.
     * With 256 bits of entropy that enumeration is hopeless anyway — but the
     * uniform answer costs nothing, and an oracle nobody can use today is still an
     * oracle in whatever this code becomes.
     *
     * The `reason` in the body is safe: the caller already holds the token, so
     * telling *them* what happened to *their own* token reveals nothing they could
     * not infer.
     */
    res.status(410).json({
      code: `recovery_link_${claim.reason}`,
      message,
      request_id: req.requestId,
    })
    return
  }

  /**
   * The cart, not the order.
   *
   * The order is sitting in `payment_failed` with its stock released, and it stays
   * there — it is the record of what happened, and §43.3 has no path back out of
   * that state. What the customer needs is the *cart*, which still holds every line
   * and every `design_id`, so they can check out again and get a new order.
   *
   * `order_id` is returned alongside it purely so the storefront can say "picking
   * up where you left off" with something to correlate in support.
   */
  res.status(200).json({
    cart_id: claim.cart_id,
    previous_order_id: claim.order_id,
    request_id: req.requestId,
  })
}
