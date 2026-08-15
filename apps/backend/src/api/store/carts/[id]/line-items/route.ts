import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'
import { addToCartWorkflow } from '@medusajs/medusa/core-flows'
import { checkReservationFeasible, planReservation } from '@tmm/catalogue'

import { cartView } from '../../../../../lib/cart-view'
import { bundleComponentMap, stockedQuantities } from '../../../../../lib/reservation-inputs'
import { CATALOGUE_MODULE } from '../../../../../modules/catalogue'
import { PERSONALISATION_MODULE } from '../../../../../modules/personalisation'
import type CatalogueModuleService from '../../../../../modules/catalogue/service'
import type PersonalisationModuleService from '../../../../../modules/personalisation/service'

/**
 * `POST /store/carts/{cartId}/line-items` — **the cart↔design contract, gap G2.**
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ENDPOINT RISK R7 IS ABOUT
 *
 * The published contract has said this since E0.5, and it is worth quoting because
 * the implementation is a literal reading of it:
 *
 *   *"The request carries a `design_id` and never a price. […] A `price` field in
 *    this body is not merely ignored; it is a schema violation, so that an attempt
 *    is visible rather than silent."*
 *
 * **Ignoring a client-supplied price is not good enough**, and the reason is
 * operational rather than theoretical. An ignored field produces a 200: the
 * attacker learns nothing, and neither do we. A rejected field produces a 422 with
 * a named code, which lands in the logs — so a probe against the most commonly
 * exploited weakness in custom e-commerce (§27.2) is something somebody can *see*.
 *
 * The strictness is therefore implemented as an allow-list of three keys, not as a
 * check for a `price` key. `unit_price`, `amount`, `total`, `personalisation_price`
 * and whatever the next attempt is called are all refused by the same line.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT IS VALIDATED BEFORE A LINE IS ADDED, AND WHY EACH ONE
 *
 *   **The design exists and is mutable.** A design already `ordered` belongs to a
 *   placed order; re-attaching it would let a second order share a design that is
 *   about to be frozen for production (§28.2).
 *
 *   **Its assets are `clean`.** §5.2 is explicit — *"an asset may not attach to a
 *   cart until `clean`"*. This is the ClamAV gate from §14.4's pipeline, and the
 *   cart is where it has teeth: a design whose upload has not finished scanning
 *   must not become something a customer can pay for.
 *
 *   **Stock is available.** Advisory only — the guarantee is the atomic `UPDATE` at
 *   checkout — but §18.1's cart has to be able to say "only two left" *before*
 *   somebody enters their card details. Refusing here turns a failed payment into a
 *   refused add-to-cart, which is a much cheaper conversation.
 *
 * @see packages/catalogue — `planReservation`, `checkReservationFeasible`
 * @see packages/contracts/openapi.yaml — `addLineItem`
 */

/**
 * The only three keys this endpoint accepts.
 *
 * An allow-list rather than a deny-list, deliberately — see the header. Adding a
 * field to the contract means adding it here, which is the right amount of
 * friction for a body on the money path.
 */
const PERMITTED_KEYS: readonly string[] = ['variant_id', 'quantity', 'design_id']

type LineItemBody = Record<string, unknown>

export async function POST(req: MedusaRequest<LineItemBody>, res: MedusaResponse): Promise<void> {
  // `id`, matching Medusa's own `/store/carts/:id` — see the note in
  // `../route.ts` for why the parameter name is what makes this route run at all.
  const cartId = req.params['id']
  if (cartId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Cart id is required.')
  }

  const body = req.body ?? {}

  /* ── The R7 gate: refuse, do not ignore ─────────────────────────────────── */

  const unexpected = Object.keys(body).filter((key) => !PERMITTED_KEYS.includes(key))

  if (unexpected.length > 0) {
    /* A named refusal rather than a silent drop, so the attempt is visible in the
     * logs. §27.2 calls a client-supplied price "the single most commonly exploited
     * weakness in custom e-commerce builds"; a 200 that quietly ignored it would
     * tell us nothing about how often it is tried. */
    res.status(422).json({
      code: 'unexpected_fields',
      message:
        `This endpoint accepts only ${PERMITTED_KEYS.join(', ')}. Received: ` +
        `${unexpected.join(', ')}. Prices are computed server-side from the variant's price list ` +
        'and the template\'s personalisation areas (§27.2, §43.4) — a price in this body is a ' +
        'schema violation, not a value that will be ignored.',
      fields: unexpected,
      request_id: req.requestId,
    })
    return
  }

  const variantId = requireString(body['variant_id'], 'variant_id')
  const quantity = requireQuantity(body['quantity'])
  const designId = optionalString(body['design_id'])

  const cartModule = req.scope.resolve(Modules.CART)
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  /* ── The design gate (§5.2, §28.2) ──────────────────────────────────────── */

  if (designId !== null) {
    await assertDesignAttachable(req, designId)
  }

  /* ── Availability, advisory (§18.1, §21.4) ──────────────────────────────── *
   *
   * The existing lines are read and the new one merged in **before** the check,
   * which is the whole reason this is not a simple "is there one left?". Three
   * cart lines each asking that question about the same single unit all answer yes
   * unless they are aggregated first — `planReservation` is what aggregates them,
   * and it is the same function the atomic reservation at checkout uses, so the
   * cart and the checkout cannot disagree about what the cart demands.             */

  const existing = await cartModule.listLineItems({ cart_id: cartId })

  const demandLines = [
    ...existing
      .filter((item) => typeof item.variant_id === 'string')
      .map((item) => ({ variant_id: item.variant_id as string, quantity: Number(item.quantity) })),
    { variant_id: variantId, quantity },
  ]

  const bundles = await bundleComponentMap(
    catalogue,
    demandLines.map((line) => line.variant_id),
  )
  const plan = planReservation(demandLines, bundles)

  const stocked = await stockedQuantities(
    req.scope,
    plan.demands.map((demand) => demand.variant_id),
  )
  const held = await catalogue.heldQuantities(plan.demands.map((demand) => demand.variant_id))

  const feasible = checkReservationFeasible(
    plan,
    plan.demands.map((demand) => ({
      variant_id: demand.variant_id,
      stocked_quantity: stocked.get(demand.variant_id) ?? 0,
      reserved_quantity: held.get(demand.variant_id) ?? 0,
    })),
  )

  if (!feasible.ok) {
    res.status(409).json({
      code: 'insufficient_stock',
      message:
        'There is not enough stock for that quantity. The number available is below, and it ' +
        'accounts for items already in your cart.',
      shortfalls: feasible.shortfalls,
      request_id: req.requestId,
    })
    return
  }

  /* ── Add the line ───────────────────────────────────────────────────────── *
   *
   * No price is passed. The engine prices the line from its own price list, and
   * the personalisation surcharge is computed on every read by `loadPricedCart` —
   * never stored on the line.
   *
   * That last point is the one worth being explicit about: storing the surcharge
   * here would make it *stale*, because a template can change while a design sits
   * in a browser tab. §5.1 puts `personalisation_price` on line-item metadata as
   * the extension point, and this implementation deliberately declines to use it
   * for the price — `design_id` is stored, the price is derived. A stored number
   * would be the one an order was taken at, and it would be wrong.                */

  /**
   * `addToCartWorkflow`, not `cartModule.addLineItems`.
   *
   * The module method is low-level persistence and its type **requires
   * `unit_price`** — it writes the line exactly as told. The workflow is the layer
   * that resolves the price from the price list, applies the promotion engine's
   * adjustments and confirms variant inventory.
   *
   * That distinction is the whole of R7 at this call site. Calling the module
   * method would have forced this route to supply a price, and the only price it
   * could reach for is the one on the request — which is the exact attack §27.2
   * describes. The type error was the design telling us so, and the fix is to use
   * the layer that owns pricing rather than to satisfy the type.
   */
  await addToCartWorkflow(req.scope).run({
    input: {
      cart_id: cartId,
      items: [
        {
          variant_id: variantId,
          quantity,
          // `design_id` and nothing else. §5.1 names line-item metadata as the
          // cart↔design extension point; the surcharge is derived on read, never
          // stored here — see the note above this block.
          ...(designId === null ? {} : { metadata: { design_id: designId } }),
        },
      ],
    },
  })

  /**
   * Mark the design attached (§5.2's `status` enum).
   *
   * `draft → attached` is what stops the 30-day purge (§30.3) from deleting a
   * design a customer is in the middle of buying. `design(status, expires_at)` is
   * indexed for exactly that sweep, and a design left `draft` in a cart is one the
   * purge is entitled to remove from under them.
   */
  if (designId !== null) {
    const personalisation: PersonalisationModuleService =
      req.scope.resolve(PERSONALISATION_MODULE)
    await personalisation.updateDesigns({ id: designId, status: 'attached' })
  }

  res.status(200).json(await cartView(req.scope, cartId))
}

/**
 * May this design be attached to a cart?
 *
 * Throws rather than returning a verdict. Every failure here is a reason the line
 * must not be added, and a caller that had to inspect a result is a caller that
 * will forget to on the fifth edit.
 */
async function assertDesignAttachable(req: MedusaRequest, designId: string): Promise<void> {
  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  const [design] = await personalisation.listDesigns({ id: designId })

  if (design === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Design \`${designId}\` does not exist.`)
  }

  /**
   * `draft` and `attached` only. The contract says so, and §28.2 says why:
   *
   *   `ordered`  belongs to a placed order and is about to be frozen for
   *              production. Sharing it with a second cart would mean two orders
   *              pointing at one design, and the first proof approval would freeze
   *              it under the second.
   *   `expired`  was purged or is about to be (§30.3). Its assets may already be
   *              gone, so the order could be paid for and then not produced.
   */
  if (design.status !== 'draft' && design.status !== 'attached') {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Design \`${designId}\` is \`${String(design.status)}\` and cannot be added to a cart. ` +
        'A design that has been ordered belongs to that order and is about to be frozen for ' +
        'production (§28.2); an expired one may have had its uploads purged already (§30.3). ' +
        'Start a new design in the studio.',
    )
  }

  /* ── §5.2's hard rule: "an asset may not attach to a cart until `clean`" ─── */

  const assets = await personalisation.listDesignAssets({ design_id: designId })

  const unscanned = assets.filter((asset) => asset.scan_status !== 'clean')

  if (unscanned.length > 0) {
    const infected = unscanned.some((asset) => asset.scan_status === 'infected')

    /* 409 rather than 422 in both cases, because neither is a malformed request —
     * the request is fine and the *state* is not. The two messages differ because
     * the remedies are opposite: one is "wait", the other is "that file is never
     * going to work". */
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      infected
        ? `An upload on design \`${designId}\` failed the malware scan (§14.4). It cannot be used. ` +
            'Please upload a different file.'
        : `An upload on design \`${designId}\` is still being processed (§14.4's scan and ` +
            'resolution checks). Wait a moment and try again — the studio shows the progress.',
    )
  }

  /**
   * Moderation is deliberately **not** a gate here, and that is decision C3.
   *
   * The automated pre-screen (I5) *flags*; a human decides (§30.4). Blocking
   * add-to-cart on `moderation_status = passed` would mean a customer's own
   * photograph of their child sitting behind a machine's opinion before they can
   * even buy — and §30.3 notes those uploads are frequently of children, which is
   * exactly the category the pre-screen produces false positives on.
   *
   * The gate that matters is on **production**, not on the cart: a flagged design
   * reaches the proofing queue with its flag attached, and a person decides there.
   */
}

/* ── Validation ───────────────────────────────────────────────────────────── */

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `\`${field}\` is required.`)
  }
  return value.trim()
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/**
 * A whole number of units, at least one.
 *
 * An upper bound as well as a lower one, and it is not arbitrary: a quantity of
 * 100,000 passes every other check in this system, multiplies into an order total
 * that overflows nothing but means nothing, and is refused by the stock check for a
 * reason ("only 3 available") that misdescribes what happened. This is a made-to-
 * order gifting business; a cart line above fifty is a wholesale enquiry or a typo,
 * and both deserve a sentence rather than a stock shortfall.
 */
function requireQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`quantity` must be a whole number of at least 1.',
    )
  }
  if (value > 50) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`quantity` above 50 is not something this checkout handles. For a bulk or corporate order, ' +
        'please get in touch — we make these to order and a large run needs a conversation about ' +
        'lead time.',
    )
  }
  return value
}
