import { createHash, randomUUID } from 'node:crypto'

import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'
import { createOrderWorkflow } from '@medusajs/medusa/core-flows'
import { planReservation } from '@tmm/catalogue'
import {
  ALL_PAYMENT_METHODS,
  DEFAULT_TTL_POLICY,
  LAUNCH_COD_POLICY,
  computeCartTotals,
  decideCod,
  isPrepaid,
  reservationExpiry,
  type GiftOptions,
  type PaymentMethod,
  type ShippingPolicy,
} from '@tmm/checkout'
import { ACTOR_ROLES, ORDER_EVENTS, openOrder } from '@tmm/order-lifecycle'

import { loadPricedCart } from '../../../lib/checkout-cart'
import { freezeDesign } from '../../../lib/design-snapshot'
import { issueInvoiceForOrder, sellerStateCodeFromEnv } from '../../../lib/issue-invoice'
import { razorpayFromEnv } from '../../../lib/razorpay-orders'
import { bundleComponentMap, stockedQuantities } from '../../../lib/reservation-inputs'
import { CATALOGUE_MODULE } from '../../../modules/catalogue'
import { COMPLIANCE_MODULE } from '../../../modules/compliance'
import { DELIVERY_MODULE } from '../../../modules/delivery'
import { ORDER_LIFECYCLE_MODULE } from '../../../modules/order-lifecycle'
import { PAYMENTS_MODULE } from '../../../modules/payments'
import { PERSONALISATION_MODULE } from '../../../modules/personalisation'
import type CatalogueModuleService from '../../../modules/catalogue/service'
import type ComplianceModuleService from '../../../modules/compliance/service'
import type DeliveryModuleService from '../../../modules/delivery/service'
import type OrderLifecycleModuleService from '../../../modules/order-lifecycle/service'
import type PaymentsModuleService from '../../../modules/payments/service'
import type PersonalisationModuleService from '../../../modules/personalisation/service'

/**
 * `POST /store/checkout` — §11.1's five steps, in order.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ORDER OF OPERATIONS IS THE DESIGN, AND IT IS NOT NEGOTIABLE
 *
 * §11.1 step 1: *"Client requests checkout with an idempotency key. Server
 * recomputes every price, revalidates every personalisation constraint (§27.2),
 * reserves stock atomically with a TTL, creates the order in `pending_payment`."*
 *
 *   1. **Idempotency first.** Before a single row is written. §43.3 names a double
 *      charge one of the two most expensive failures in this business, and a
 *      customer double-tapping a payment button on a slow phone is the common
 *      case, not the exotic one.
 *   2. **Recompute everything.** `loadPricedCart` takes a cart id and no prices.
 *      This is risk R7 and the defence is that there is no parameter to attack.
 *   3. **Decide COD** — server-side, from value × pincode × custom-item flag
 *      (§18.2, §20.1). Never a client assertion.
 *   4. **Reserve atomically, with a TTL.** Before the order exists, so a cart that
 *      cannot be fulfilled never becomes an order at all.
 *   5. **Create the order at `pending_payment`, then open the payment session.**
 *
 * WHY THE RESERVATION COMES BEFORE THE ORDER
 *
 * The reverse order is the intuitive one — you have an order id to reserve
 * against — and it is wrong. It creates an order for a cart whose stock has
 * already gone, which has to be immediately cancelled and refunded if the
 * customer pays in the meantime. Reserving first means an oversell is a clean 409
 * with nothing written.
 *
 * The cost is that the reservation needs an id before the order has one, so it
 * uses a **checkout id** minted here and carried onto the order. That indirection
 * is the price of the guarantee and it is cheap.
 *
 * WHY THE RAZORPAY SESSION COMES LAST
 *
 * It is the only step that leaves our database. Everything before it can be rolled
 * back or swept; a Razorpay order cannot be un-created. Opening it last means the
 * only orphan possible is a Razorpay session with no order behind it — which costs
 * nothing, expires on its own, and is invisible to the customer. The opposite
 * order leaves a paid customer with no order.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/checkout — totals, COD, the TTL
 * @see packages/contracts/openapi.yaml — the published contract
 * @see apps/backend/src/api/hooks/razorpay/route.ts — what pays for what this creates
 */

/** §43.4's key namespace for this endpoint. */
const IDEMPOTENCY_SCOPE = 'checkout'

/**
 * How long a claimed-but-unfinished checkout blocks its own retry.
 *
 * Longer than the transition endpoint's 120s, because this one makes a network
 * call to Razorpay. A claim still held after five minutes means the process died,
 * not that Razorpay is slow.
 */
const IDEMPOTENCY_RECLAIM_SECONDS = 300

/**
 * §18.1's shipping policy.
 *
 * A constant with a name rather than an empty settings table, and the honesty is
 * the point: §42.1 lists the shipping and packaging economics as owner decisions
 * still outstanding, so these are **placeholders that are visible as such**. A
 * one-row config table would imply somebody had configured them.
 *
 * ₹79 flat, free above ₹1,000. Both are owner inputs before launch.
 */
const SHIPPING_POLICY: ShippingPolicy = { flat_rate_minor: 7_900, free_above_minor: 100_000 }

/** §8.1's gift wrap. Same status as the shipping numbers above — an owner input. */
const GIFT_WRAP_PRICE_MINOR = 9_900

type CheckoutBody = {
  cart_id?: unknown
  email?: unknown
  phone?: unknown
  shipping_address?: unknown
  billing_address?: unknown
  payment_method?: unknown
  requested_delivery_date?: unknown
  gift_note?: unknown
  gift_wrap?: unknown
  hide_invoice?: unknown
  consents?: unknown
}

/** The parts of an address this route needs. Validated, never trusted. */
type Address = {
  readonly first_name: string
  readonly last_name: string
  readonly address_1: string
  readonly city: string
  readonly province_code: string
  readonly postal_code: string
  readonly phone: string | null
}

export async function POST(req: MedusaRequest<CheckoutBody>, res: MedusaResponse): Promise<void> {
  const body = req.body ?? {}

  /* ── Validate the request shape ─────────────────────────────────────────── *
   *
   * Note what is NOT read from this body: any price, any total, any tax, any
   * shipping amount, and any assertion that COD is allowed. §43.4 — "request-body
   * prices ignored" — is implemented as an absence, so there is nothing to
   * ignore.                                                                    */

  const cartId = requireString(body.cart_id, 'cart_id')
  const email = requireString(body.email, 'email')
  const method = requirePaymentMethod(body.payment_method)
  const shippingAddress = requireAddress(body.shipping_address, 'shipping_address')

  const giftNote = optionalString(body.gift_note, 'gift_note', 500)
  const giftWrap = body.gift_wrap === true
  const hideInvoice = body.hide_invoice === true

  /* ── 1. Idempotency, before anything is written (§43.4) ─────────────────── */

  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const rawKey = req.headers['idempotency-key']
  const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : ''

  if (idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`Idempotency-Key` is required and must be 16–128 characters (§43.4). Generate one per ' +
        'checkout attempt — a UUID is fine — and reuse it when retrying that same attempt. ' +
        'It is what stops a double-tapped payment button becoming two orders.',
    )
  }

  const now = new Date()
  const claim = await compliance.beginIdempotent({
    scope: IDEMPOTENCY_SCOPE,
    key: idempotencyKey,
    now,
    reclaimAfterSeconds: IDEMPOTENCY_RECLAIM_SECONDS,
  })

  if (claim.outcome === 'replay') {
    // The original answer, verbatim, including its status. A replayed refusal must
    // not come back as a success — and a replayed *success* must come back with the
    // same Razorpay session, or the customer opens a second one.
    res.status(claim.response.status).json(claim.response.body)
    return
  }

  if (claim.outcome === 'in_flight') {
    res.status(409).json({
      code: 'request_in_progress',
      message:
        'A checkout carrying this Idempotency-Key is still running. Wait for it rather than ' +
        'retrying — retrying is what this header exists to make safe.',
      request_id: req.requestId,
    })
    return
  }

  const respond = async (status: number, payload: Record<string, unknown>): Promise<void> => {
    await compliance.completeIdempotent({
      scope: IDEMPOTENCY_SCOPE,
      key: idempotencyKey,
      response: { status, body: payload },
    })
    res.status(status).json(payload)
  }

  try {
    await runCheckout({
      req,
      respond,
      now,
      cartId,
      email,
      method,
      shippingAddress,
      giftNote,
      giftWrap,
      hideInvoice,
      phone: optionalString(body.phone, 'phone', 20),
      compliance,
    })
  } catch (error) {
    // Retryable. Release the claim so the customer's next attempt is processed
    // rather than told "already in progress" by a request that has died.
    await compliance.abandonIdempotent({ scope: IDEMPOTENCY_SCOPE, key: idempotencyKey })
    throw error
  }
}

async function runCheckout(input: {
  req: MedusaRequest<CheckoutBody>
  respond: (status: number, body: Record<string, unknown>) => Promise<void>
  now: Date
  cartId: string
  email: string
  method: PaymentMethod
  shippingAddress: Address
  giftNote: string | null
  giftWrap: boolean
  hideInvoice: boolean
  phone: string | null
  compliance: ComplianceModuleService
}): Promise<void> {
  const { req, respond, now, cartId, email, method, shippingAddress, compliance } = input

  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)
  const delivery: DeliveryModuleService = req.scope.resolve(DELIVERY_MODULE)
  const payments: PaymentsModuleService = req.scope.resolve(PAYMENTS_MODULE)
  const lifecycle: OrderLifecycleModuleService = req.scope.resolve(ORDER_LIFECYCLE_MODULE)

  /* ── 2. Recompute every number, server-side (R7, §27.2) ─────────────────── */

  const cart = await loadPricedCart(req.scope, cartId)

  const gift: GiftOptions = {
    gift_wrap: input.giftWrap,
    gift_wrap_price_minor: GIFT_WRAP_PRICE_MINOR,
    gift_note: input.giftNote,
    hide_invoice: input.hideInvoice,
  }

  const totals = computeCartTotals({
    lines: cart.lines,
    shipping: SHIPPING_POLICY,
    gift,
    /**
     * The engine's applied promotions, as amounts. §5.1 keeps the *decision* in
     * Medusa's `promotion` module; `computeCartTotals` owns the *placement* —
     * items → discount → shipping decided on the discounted value → gift wrap.
     *
     * That ordering is the part that goes wrong, and it is asserted: a coupon that
     * lifts a cart over the free-shipping threshold must not also buy the shipping.
     */
    discounts: cart.discounts,
  })

  /* ── 3. COD, decided here and nowhere else (§18.2, §20.1, §11.2) ────────── */

  let codAdvanceMinor = 0

  if (!isPrepaid(method)) {
    /**
     * The courier's capability and our policy are two different things, composed
     * here. `pincode_serviceability.cod_available` can only ever take COD away;
     * the value ceiling, the personalised-item rule and the blocklist are applied
     * on top of it.
     */
    const [serviceability] = await delivery.listPincodeServiceabilities({
      pincode: shippingAddress.postal_code,
    })

    const codInputs = await payments.codInputsFor({
      pincode: shippingAddress.postal_code,
      // Hashed, never the address or the phone. §19's redaction rules apply to
      // anything persisted or logged for analysis, and this value is both.
      identityHash: identityHashFor(email),
      // An absent serviceability row means "nobody has confirmed we can reach
      // here", which is not the same as "COD is fine". §5.4's own rule.
      codServiceable: serviceability?.cod_available === true,
      now,
    })

    const decision = decideCod({
      lines: cart.lines,
      order_total_minor: totals.grand_total.amountMinor,
      policy: LAUNCH_COD_POLICY,
      destination: codInputs.destination,
      customer: codInputs.customer,
    })

    if (!decision.allowed) {
      /* Every reason, not the first — so a customer refused for value *and* for a
       * personalised line does not remove ₹2,000 of goods and get refused again
       * for something nobody mentioned. Nothing has been written at this point. */
      await respond(409, {
        code: 'cod_not_available',
        message:
          'Cash on delivery is not available for this order. Choose a prepaid method to continue.',
        refusals: decision.refusals,
        request_id: req.requestId,
      })
      return
    }

    codAdvanceMinor = decision.advance_minor
  }

  /* ── 4. Reserve atomically, with a TTL, BEFORE the order exists (§27.2) ─── */

  /**
   * The reservation's owner id, minted before the order.
   *
   * See the header on why the reservation precedes the order. This id is carried
   * onto the order's metadata so the two are joinable, and it is what
   * `releaseReservations` is later called with.
   */
  const checkoutId = `chk_${randomUUID()}`

  const bundleComponents = await bundleComponentMap(
    catalogue,
    cart.lines.map((line) => line.variant_id),
  )

  const plan = planReservation(
    cart.lines.map((line) => ({ variant_id: line.variant_id, quantity: line.quantity })),
    bundleComponents,
  )

  const stocked = await stockedQuantities(
    req.scope,
    plan.demands.map((demand) => demand.variant_id),
  )

  const reservation = await catalogue.reserveAtomically({
    order_id: checkoutId,
    demands: plan.demands,
    stocked,
    // COD gets `null` — a confirmed order's hold does not time out. See the long
    // note in `reservationExpiry`.
    expires_at: reservationExpiry(method, now, DEFAULT_TTL_POLICY),
  })

  if (!reservation.ok) {
    // An oversell, refused with nothing written. This is the whole reason the
    // reservation comes before the order.
    await respond(409, {
      code: 'insufficient_stock',
      message: 'Some items in your cart are no longer available in the quantity requested.',
      shortfalls: reservation.shortfalls,
      request_id: req.requestId,
    })
    return
  }

  /* ── 4b. Freeze every design, before the order exists (E4.7, §14.3) ─────── */

  /**
   * The snapshot is taken **before** the order, and the ordering is the point.
   *
   * `freezeDesign` refuses when a design and its template have drifted apart —
   * a value for an area the template no longer defines, an asset the snapshot
   * cannot copy. Those are conditions under which the order cannot be produced
   * as configured, and they are far cheaper to discover here, with nothing
   * written and the card not yet charged, than in the proofing queue where the
   * remedy is a refund and an apology.
   *
   * The reservation is already held at this point, and a throw below releases
   * nothing — that is the existing behaviour for every failure between the
   * reservation and the order, and the TTL sweeper is what recovers it (§27.2).
   */
  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  /** Cart line id → its design. Read by the order-line builder below, by id. */
  const designByLine = new Map<string, string>()
  const frozen = new Map<string, Awaited<ReturnType<typeof freezeDesign>>>()

  for (const line of cart.lines) {
    if (line.design_id === null) continue

    designByLine.set(line.line_id, line.design_id)

    // Keyed by design, not by line: two lines may legitimately carry the same
    // design — the same personalised candle bought twice as two separate lines —
    // and freezing it twice would take two snapshots at two instants of the same
    // artwork, with two different hashes and therefore two artefact jobs.
    if (frozen.has(line.design_id)) continue
    frozen.set(line.design_id, await freezeDesign(req.scope, line.design_id, now))
  }

  /* ── 5a. Create the order ───────────────────────────────────────────────── */

  const regionModule = req.scope.resolve(Modules.REGION)
  const [region] = await regionModule.listRegions({ currency_code: 'inr' }, { take: 1 })

  if (region === undefined) {
    // Release what was just held. The alternative is stock locked away by a
    // configuration fault, invisible until somebody counts a shelf.
    await catalogue.releaseReservations(checkoutId)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      'No INR region is configured, so an order cannot be created. See OQ19 — the development ' +
        'database was still Medusa\'s starter store, which priced in EUR.',
    )
  }

  const { result: created } = await createOrderWorkflow(req.scope).run({
    input: {
      region_id: region.id,
      email,
      currency_code: 'inr',
      /**
       * Major units at this boundary, and only at this boundary — the same
       * conversion `checkout-cart.ts` documents in reverse. `unit_total_minor`
       * already includes the personalisation surcharge, so the engine's own total
       * agrees with ours line for line.
       */
      items: totals.lines.map((line) => {
        /*
         * By `line_id`, not by index.
         *
         * `computeCartTotals` happens to map positionally today, so
         * `cart.lines[i]` and `totals.lines[i]` line up — but that is an
         * implementation detail of a pure function in another package, and the
         * failure if it ever stops holding is silent and severe: one customer's
         * artwork frozen onto another customer's line. The id is already on both
         * shapes; using it costs a Map and removes the assumption.
         */
        const designId = designByLine.get(line.line_id) ?? null

        return {
          title: cart.titles.get(line.line_id) ?? 'Item',
          quantity: line.quantity,
          unit_price: line.unit_total_minor / 100,
          /**
           * **E4.7 — the design, and the specification it was composed against,
           * carried onto the order line.**
           *
           * ───────────────────────────────────────────────────────────────────
           * WITHOUT THIS, THE LINK FROM AN ORDER TO ITS ARTWORK DOES NOT EXIST
           *
           * `design_id` lives on the *cart* line's metadata (§5.1, gap G2) and
           * the order was previously created from title, quantity and price
           * alone — so the association was dropped at the moment it started to
           * matter. `proof.order_line_item_id` has nothing to resolve, the
           * proofing queue cannot find the artwork for a paid order, and the
           * design's own `status` would sit at `attached` forever.
           *
           * WHY THE SNAPSHOT IS HERE AND NOT ON THE PROOF ROW
           *
           * §28.2 stores `design_snapshot` on `proof`, and it still will. The
           * question this answers is *when the copy is taken*, and §14.3 is
           * about a **placed order**: "later edits to the template must never
           * alter what a placed order looks like."
           *
           * A proof is rendered after payment confirms, by a queued job that is
           * still a stub (OQ29). The window between the money being agreed and
           * that render running is unbounded — minutes on a quiet day, longer
           * when the queue backs up in a festive week (§38.3). An owner editing
           * a template inside that window would change what a paid order prints,
           * and nothing would record that it had happened.
           *
           * So the specification is frozen at the same instant as the price,
           * exactly as `invoice_basis` is above and for the same reason. Proof
           * generation reads this rather than re-deriving it.
           * ───────────────────────────────────────────────────────────────────
           */
          ...(designId === null
            ? {}
            : {
                metadata: {
                  design_id: designId,
                  design_snapshot: frozen.get(designId)?.snapshot,
                  snapshot_hash: frozen.get(designId)?.hash,
                },
              }),
        }
      }),
      metadata: {
        checkout_id: checkoutId,
        cart_id: cartId,
        // §8.1 and §12.2's order properties, carried where the packing slip and
        // the invoice renderer can read them.
        hide_invoice: input.hideInvoice,
        gift_wrap: input.giftWrap,
        ...(input.giftNote === null ? {} : { gift_note: input.giftNote }),
        ship_to_state_code: shippingAddress.province_code,
        /**
         * THE FROZEN INVOICE BASIS — §28.2's snapshot rule, applied to tax.
         *
         * Everything `buildInvoice` needs, captured **now**, at the moment the
         * amount was agreed. A snapshot, never a reference — the same rule
         * `proof.design_snapshot` follows, and for a sharper reason here.
         *
         * The invoice is issued later, when the webhook confirms payment. Rebuilding
         * its basis at that moment would read the cart and the catalogue as they are
         * *then*: a cart the customer has since edited in another tab, a variant
         * whose GST rate the owner corrected this morning, a template that has
         * changed. Every one of those produces an invoice that does not match what
         * the customer was charged — and the amount charged is the one number that
         * cannot be revised.
         *
         * So the tax basis is fixed at the same instant as the price, and the
         * webhook does arithmetic on it rather than re-deriving it. Subject to §19:
         * ids, codes, quantities and integer paise only — no address, no gift note,
         * no personalisation text.
         */
        invoice_basis: {
          ship_to_state_code: shippingAddress.province_code,
          hide_invoice: input.hideInvoice,
          charged_minor: totals.grand_total.amountMinor,
          discount_minor: totals.discount_minor,
          charges: [
            { kind: 'shipping', amount_minor: totals.shipping_minor },
            { kind: 'gift_wrap', amount_minor: totals.gift_wrap_minor },
          ],
          lines: cart.lines.map((line, index) => ({
            line_id: line.line_id,
            description: cart.titles.get(line.line_id) ?? 'Item',
            hsn_code: line.hsn_code,
            quantity: line.quantity,
            unit_inclusive_minor: totals.lines[index]?.unit_total_minor ?? 0,
            gst_rate_bps: line.gst_rate_bps,
          })),
        },
      },
    },
  })

  const orderId = (created as { id: string }).id

  /* Re-point the reservations from the checkout id onto the order id, so every
   * later reader — the sweeper, the cancellation path, §18's reconciliation —
   * finds them by the id it already has. */
  await catalogue.reassignReservations({ from: checkoutId, to: orderId })

  /* ── 5a-ii. Freeze the source documents (E4.7, §14.3) ───────────────────── */

  /**
   * `attached → ordered`, which is what arms the database trigger.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * TWO HALVES, AND NEITHER IS SUFFICIENT ALONE
   *
   * The snapshot above copies the *specification* — geometry, fonts, DPI,
   * colour profile — so a later template edit cannot change what this order
   * prints. This transition freezes the *values*: `design_frozen_once_ordered`
   * refuses every subsequent UPDATE to the row, so the customer's own text and
   * asset references cannot be edited out from under the snapshot either.
   *
   * Values without their specification are not a design, and a specification
   * with values that can still change is not a record of anything. §14.3 needs
   * both.
   *
   * WHY IT IS **AFTER** THE ORDER AND NOT BEFORE
   *
   * The trigger makes this a one-way door: once a design is `ordered`, nothing
   * can move it back, including this route's own error paths. Freezing before
   * the order would mean a failure during order creation left the customer's
   * design permanently unusable — they would return to the studio, find it
   * frozen, and have to start again, for a failure that was ours.
   *
   * The cost of this ordering is the opposite and smaller window: an order that
   * exists while its design is still `attached`. What that permits is the same
   * design being added to a second cart in the seconds before this line runs —
   * and `assertDesignAttachable` would allow it. It is recoverable (the second
   * order fails to freeze and is refused), where the other way round is not.
   *
   * IT DOES NOT THROW. The order exists, the reservation is held and the
   * customer is about to be sent to a payment page. A failed status update is a
   * bookkeeping problem — the snapshot is already frozen onto the line, so what
   * gets printed is settled either way — and turning it into a 500 here would
   * abandon a paid-for order to protect a flag. It is audited instead, loudly,
   * because a design left `attached` after its order is placed is reachable by
   * the §30.3 purge and by a second cart.
   * ─────────────────────────────────────────────────────────────────────────
   */
  for (const designId of frozen.keys()) {
    try {
      await personalisation.updateDesigns({ id: designId, status: 'ordered' })
    } catch (error) {
      await compliance.recordTransition({
        audit: {
          actor_id: null,
          actor_role: 'system',
          action: 'design.freeze_failed',
          entity_type: 'design',
          entity_id: designId,
          before: { status: 'attached' },
          after: null,
          ip: null,
          occurred_at: now,
          reason:
            `Order ${orderId} was created but design ${designId} could not be moved to ` +
            '`ordered`, so §14.3\'s freeze trigger is not armed on it. The order will still ' +
            'print correctly — the snapshot on its line is frozen — but this design is still ' +
            'editable and is still visible to the §30.3 purge. ' +
            (error instanceof Error ? error.message : String(error)),
        },
        effects: [],
      })
    }
  }

  /* ── 5b. Open the lifecycle at `pending_payment` (§43.3's first row) ────── */

  /**
   * `openOrder`, not `transition`. §43.3's first row has no source state — there
   * is no order to move — so the machine exposes it separately, and using it here
   * is what keeps `pending_payment` unreachable by any other means.
   */
  const opened = openOrder({
    context: { orderId, hasPersonalisedLine: cart.has_personalised_line },
    actor: { role: ACTOR_ROLES.CUSTOMER, id: email },
    occurredAt: now.toISOString(),
  })

  if (!opened.ok) {
    // `openOrder` has no guard and cannot refuse; this narrows the union rather
    // than covering a real case.
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      'openOrder refused, which the machine has no way to do.',
    )
  }

  await lifecycle.createOrderLifecycles({
    order_id: orderId,
    lifecycle_state: opened.to,
    has_personalised_line: cart.has_personalised_line,
    proof_rounds_used: 0,
    chase_attempts_made: 0,
  })

  /* ── 5c. Record the attempt, then open the payment session ──────────────── */

  const [attempt] = await payments.createPaymentAttempts([
    {
      order_id: orderId,
      razorpay_order_id: null,
      razorpay_payment_id: null,
      method,
      /**
       * THE FIGURE THE WEBHOOK WILL BE CHECKED AGAINST.
       *
       * Frozen here, at session creation. A cart mutated in a second tab between
       * now and payment is exactly the mismatch `checkAmount` exists to catch, and
       * it can only be caught against a number recorded at this moment.
       */
      expected_amount_minor: totals.grand_total.amountMinor,
      advance_amount_minor: codAdvanceMinor,
      status: 'initiated' as const,
      failure_reason: null,
      captured_at: null,
    },
  ])

  if (attempt === undefined) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${orderId} was created but no payment attempt could be recorded. A signed webhook ` +
        'would have nothing to resolve against, so the order could never be paid for.',
    )
  }

  await compliance.recordTransition({
    audit: {
      actor_id: email,
      actor_role: 'customer',
      action: 'order_opened',
      entity_type: 'order',
      entity_id: orderId,
      before: null,
      after: {
        lifecycle_state: opened.to,
        event: ORDER_EVENTS.CHECKOUT_SUBMITTED,
        effects: opened.effects,
        payment_method: method,
        // Amounts, no personal data (§19). The gift note and the address are
        // deliberately absent from the audit payload.
        grand_total_minor: totals.grand_total.amountMinor,
        cod_advance_minor: codAdvanceMinor,
        has_personalised_line: cart.has_personalised_line,
      },
      ip: firstForwardedFor(req),
      occurred_at: now,
    },
    /**
     * `reserve_stock_with_ttl` is the effect §43.3 names on this row, and it has
     * already been performed above — atomically, which is the only way it can be
     * performed at all. It is still queued, for the same reason the TTL sweeper
     * queues its release: an effect the machine named gets a row, and the handler
     * is idempotent. A route that filtered the machine's own effects would be a
     * route quietly disagreeing with it.
     */
    effects: opened.effects.map((topic) => ({
      topic,
      payload: {
        order_id: orderId,
        checkout_id: checkoutId,
        to: opened.to,
        event: ORDER_EVENTS.CHECKOUT_SUBMITTED,
        occurred_at: now.toISOString(),
      },
      available_at: now,
    })),
  })

  /* ── COD: no session to open. §11.2 — it is not a payment method. ───────── */

  if (!isPrepaid(method) && codAdvanceMinor === 0) {
    /* ── The COD invoice, issued here because no webhook will ever arrive ───── *
     *
     * §11.2: COD is an order property, not a payment method. There is no Razorpay
     * session, so `POST /hooks/razorpay` — which is what invoices a prepaid order —
     * never fires for this order at all.
     *
     * Without this block, every COD order would be uninvoiced, and the invoice
     * series would silently contain only the prepaid half of the business. That is
     * a gap of exactly the kind G7 exists to prevent, arrived at by omission rather
     * than by a race.
     *
     * **Issuing at placement rather than at collection is a deliberate reading.** A
     * tax invoice must accompany the goods (Rule 46 read with the e-way bill rules),
     * and for COD the goods leave before the money arrives — so the document is
     * raised when the supply is committed, which is now. If the parcel is refused,
     * the reversal is a credit note against this invoice, which is the correct
     * treatment and the reason `buildCreditNote` exists.
     *
     * Failure is logged and swallowed, for the same reason as in the webhook: the
     * order is confirmed, and un-confirming it because a document could not be
     * numbered would be worse than a paid-but-uninvoiced order somebody finishes by
     * hand.                                                                        */

    let codInvoiceNumber: string | null = null
    const sellerState = sellerStateCodeFromEnv()

    if (sellerState === null) {
      console.error(
        `[checkout] TMM_SELLER_GST_STATE_CODE is unset, so COD order ${orderId} is confirmed and ` +
          'cannot be invoiced. No number has been consumed.',
      )
    } else {
      const issued = await issueInvoiceForOrder(req.scope, {
        orderId,
        sellerStateCode: sellerState,
        now,
      }).catch((error: unknown) => ({
        ok: false as const,
        reason: error instanceof Error ? error.message : String(error),
      }))

      if (issued.ok) {
        codInvoiceNumber = issued.number
      } else {
        console.error(`[checkout] COD order ${orderId} is confirmed but not invoiced: ${issued.reason}`)
      }
    }

    await respond(201, {
      order_id: orderId,
      lifecycle_state: opened.to,
      payment_method: method,
      amount_minor: totals.grand_total.amountMinor,
      currency: 'INR',
      cod: { advance_minor: 0, on_delivery_minor: totals.grand_total.amountMinor },
      invoice_number: codInvoiceNumber,
      // No `payment_session`. The storefront must branch on its absence rather
      // than receiving an empty object it might try to open.
      reservation_expires_at: null,
      request_id: req.requestId,
    })
    return
  }

  /* ── Prepaid, or a COD advance: open the Razorpay session (§11.1 step 2) ── */

  const createRazorpayOrder = razorpayFromEnv()

  if (createRazorpayOrder === null) {
    /* No keys configured. The order exists at `pending_payment` and its stock is
     * held with a TTL, so nothing is lost: the sweeper releases it and the
     * customer is told plainly. Deliberately NOT rolled back — an order that
     * reached this point is real, and deleting it would hide a deployment fault
     * that needs to be visible. */
    await respond(503, {
      code: 'payments_unavailable',
      message: 'Online payment is temporarily unavailable. Please try again shortly.',
      order_id: orderId,
      request_id: req.requestId,
    })
    return
  }

  /** The advance for a COD order, or the whole amount for a prepaid one. */
  const sessionAmountMinor = codAdvanceMinor > 0 ? codAdvanceMinor : totals.grand_total.amountMinor

  const session = await createRazorpayOrder({
    amountMinor: sessionAmountMinor,
    receipt: orderId,
    // Ids only. §19 — no gift note, no personalisation text, no address goes to a
    // third party, and nothing here is permanent on their side that should not be.
    notes: { order_id: orderId, checkout_id: checkoutId },
  })

  await payments.updatePaymentAttempts({
    id: attempt.id,
    razorpay_order_id: session.id,
  })

  await respond(201, {
    order_id: orderId,
    lifecycle_state: opened.to,
    payment_method: method,
    amount_minor: totals.grand_total.amountMinor,
    currency: 'INR',
    ...(codAdvanceMinor > 0
      ? {
          cod: {
            advance_minor: codAdvanceMinor,
            on_delivery_minor: totals.grand_total.amountMinor - codAdvanceMinor,
          },
        }
      : {}),
    payment_session: {
      provider: 'razorpay',
      razorpay_order_id: session.id,
      amount_minor: session.amount,
      currency: session.currency,
      /**
       * The publishable key id. Safe to return — it is designed to be embedded in
       * a browser, which is the whole basis of hosted fields keeping PCI at
       * SAQ-A (§30.2). `RAZORPAY_KEY_SECRET` never leaves the server.
       */
      key_id: process.env['RAZORPAY_KEY_ID'] ?? '',
    },
    /**
     * §27.2's reservation window, told to the client so the checkout page can show
     * it honestly rather than letting a customer discover it by being refused.
     */
    reservation_expires_at: reservationExpiry(method, now, DEFAULT_TTL_POLICY)?.toISOString() ?? null,
    request_id: req.requestId,
  })
}

/* ── Validation helpers ───────────────────────────────────────────────────── */

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `\`${field}\` is required.`)
  }
  return value.trim()
}

function optionalString(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `\`${field}\` must be a string.`)
  }
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (trimmed.length > maxLength) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`${field}\` must be ${String(maxLength)} characters or fewer.`,
    )
  }
  return trimmed
}

function requirePaymentMethod(value: unknown): PaymentMethod {
  if (typeof value !== 'string' || !ALL_PAYMENT_METHODS.includes(value as PaymentMethod)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`payment_method\` must be one of: ${ALL_PAYMENT_METHODS.join(', ')}.`,
    )
  }
  return value as PaymentMethod
}

/**
 * The shipping address, validated.
 *
 * `province_code` is required and is not optional politeness: it is the **place of
 * supply**, and §30.4 derives the entire CGST/SGST-versus-IGST decision from it.
 * An order accepted without it is an order that cannot be lawfully invoiced, and
 * discovering that after payment is a refund.
 */
function requireAddress(value: unknown, field: string): Address {
  if (typeof value !== 'object' || value === null) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `\`${field}\` is required.`)
  }

  const raw = value as Record<string, unknown>
  const postal = requireString(raw['postal_code'], `${field}.postal_code`)

  if (!/^[1-9][0-9]{5}$/.test(postal)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`${field}.postal_code\` must be a six-digit Indian pincode. Serviceability, the delivery ` +
        'date and COD availability are all keyed on it.',
    )
  }

  return {
    first_name: requireString(raw['first_name'], `${field}.first_name`),
    last_name: requireString(raw['last_name'], `${field}.last_name`),
    address_1: requireString(raw['address_1'], `${field}.address_1`),
    city: requireString(raw['city'], `${field}.city`),
    province_code: requireString(raw['province_code'], `${field}.province_code`),
    postal_code: postal,
    phone: optionalString(raw['phone'], `${field}.phone`, 20),
  }
}

/**
 * A stable, non-reversible identity for the COD risk list.
 *
 * §19 and §20.1 together: the list has to recognise a repeat refuser, and it must
 * not hold their email to do it. Lower-cased first so that `A@b.com` and `a@b.com`
 * are the same person to the blocklist, which is the point of having one.
 *
 * Deliberately unsalted. A salt would make the hash unlinkable across deploys,
 * and linkability *is* the feature here — an unsalted digest of an email is not a
 * secret worth protecting so much as an identifier worth not storing in the clear.
 */
function identityHashFor(email: string): string {
  return `sha256:${createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex')}`
}

function firstForwardedFor(req: MedusaRequest): string | null {
  const forwarded = req.headers['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
  const first = value?.split(',')[0]?.trim()
  return first !== undefined && first !== '' ? first : (req.socket.remoteAddress ?? null)
}
