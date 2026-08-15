import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'
import { checkReservationFeasible, planReservation } from '@tmm/catalogue'

import { cartView, emptyCartView } from '../../../../../../lib/cart-view'
import { bundleComponentMap, stockedQuantities } from '../../../../../../lib/reservation-inputs'
import { CATALOGUE_MODULE } from '../../../../../../modules/catalogue'
import { PERSONALISATION_MODULE } from '../../../../../../modules/personalisation'
import type CatalogueModuleService from '../../../../../../modules/catalogue/service'
import type PersonalisationModuleService from '../../../../../../modules/personalisation/service'

/**
 * `PATCH` and `DELETE /store/carts/{cartId}/line-items/{lineId}` — §18.1's cart
 * controls.
 *
 * The quantity stepper and the remove button. Both return the whole cart rather
 * than a line, for the reason set out in `lib/cart-view.ts`: §18.1's free-shipping
 * progress is a **cart-level** number, and a client that had to recompute it after
 * a quantity change would be the second implementation of a rule that must have
 * one.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY REMOVING A LINE RELEASES THE DESIGN AND ADDING ONE ATTACHES IT
 *
 * `design.status` is what protects a design from §30.3's 30-day purge: `draft` and
 * `expired` are sweepable, `attached` is not. Add-to-cart promotes it; this
 * demotes it back to `draft` on removal.
 *
 * The failure of *not* demoting is slow and invisible. Every design a customer ever
 * put in a cart and took out again stays `attached` forever, so the purge never
 * touches it, and §30.3's retention promise quietly stops being true for the
 * largest category of design in the table — the abandoned ones.
 * ─────────────────────────────────────────────────────────────────────────────
 */

type PatchBody = Record<string, unknown>

/** The only key `PATCH` accepts. Same R7 posture as add-to-cart. */
const PERMITTED_KEYS: readonly string[] = ['quantity']

export async function PATCH(req: MedusaRequest<PatchBody>, res: MedusaResponse): Promise<void> {
  const { cartId, lineId } = requireParams(req)
  const body = req.body ?? {}

  const unexpected = Object.keys(body).filter((key) => !PERMITTED_KEYS.includes(key))

  if (unexpected.length > 0) {
    // The same refusal-not-omission rule as add-to-cart. A `unit_price` here would
    // be the more tempting attack of the two, because a line that already exists
    // looks like something whose price might be editable.
    res.status(422).json({
      code: 'unexpected_fields',
      message:
        'Only `quantity` may be changed on a cart line. Prices are computed server-side (§27.2, ' +
        '§43.4) and a price in this body is a schema violation, not a value that will be ignored.',
      fields: unexpected,
      request_id: req.requestId,
    })
    return
  }

  const quantity = body['quantity']

  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`quantity` must be a whole number of at least 1. To remove the line, use DELETE — a ' +
        'quantity of zero is a removal expressed as an edit, and the two want different answers ' +
        'about the design attached to it.',
    )
  }
  if (quantity > 50) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`quantity` above 50 is not something this checkout handles. For a bulk or corporate order, ' +
        'please get in touch.',
    )
  }

  const cartModule = req.scope.resolve(Modules.CART)
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  const lines = await cartModule.listLineItems({ cart_id: cartId })
  const target = lines.find((line) => line.id === lineId)

  if (target === undefined || typeof target.variant_id !== 'string') {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Line \`${lineId}\` is not in cart \`${cartId}\`.`,
    )
  }

  /* ── Availability for the WHOLE cart at the new quantity ─────────────────── *
   *
   * Not just for this line. Two lines of the same variant — the same product added
   * twice with different designs, which is the normal way somebody buys matching
   * gifts — both draw on one shelf, and checking this line alone would let the pair
   * exceed it. `planReservation` aggregates them, and it is the same function the
   * atomic reservation uses at checkout, so the two cannot disagree.               */

  const demandLines = lines
    .filter((line) => typeof line.variant_id === 'string')
    .map((line) => ({
      variant_id: line.variant_id as string,
      quantity: line.id === lineId ? quantity : Number(line.quantity),
    }))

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
    /* The cart is returned **unchanged** alongside the refusal, so the stepper can
     * snap back to the quantity that is actually in the cart rather than showing the
     * number the customer tried to reach. A stepper left displaying an unsaved
     * value is one that lies about what will be charged. */
    res.status(409).json({
      code: 'insufficient_stock',
      message: 'There is not enough stock for that quantity.',
      shortfalls: feasible.shortfalls,
      cart: await cartView(req.scope, cartId),
      request_id: req.requestId,
    })
    return
  }

  await cartModule.updateLineItems([{ selector: { id: lineId }, data: { quantity } }])

  res.status(200).json(await cartView(req.scope, cartId))
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { cartId, lineId } = requireParams(req)

  const cartModule = req.scope.resolve(Modules.CART)

  const lines = await cartModule.listLineItems({ cart_id: cartId })
  const target = lines.find((line) => line.id === lineId)

  if (target === undefined) {
    /* Idempotent. A line that is already gone is the outcome the caller wanted, and
     * a 404 here would make a double-tapped remove button look like a failure. The
     * cart is returned so the client re-renders from the truth either way. */
    res.status(200).json(await cartOrEmpty(req, cartId))
    return
  }

  const designId = designIdOf(target.metadata as Record<string, unknown> | null)

  await cartModule.deleteLineItems([lineId])

  /* ── Let the design go back to being purgeable (§30.3) ───────────────────── */

  if (designId !== null) {
    /**
     * Demoted only if no *other* line still carries it. A design can legitimately
     * be on two lines — the same engraved candle in two sizes — and demoting on the
     * first removal would expose the survivor to the purge.
     *
     * Read after the delete, so the line just removed is not counted.
     */
    const remaining = await cartModule.listLineItems({ cart_id: cartId })
    const stillUsed = remaining.some(
      (line) => designIdOf(line.metadata as Record<string, unknown> | null) === designId,
    )

    if (!stillUsed) {
      const personalisation: PersonalisationModuleService =
        req.scope.resolve(PERSONALISATION_MODULE)

      /**
       * `assertDesignsMutable` first, because a design that has reached `ordered`
       * must not be demoted: it belongs to a placed order, and dropping it to
       * `draft` would hand it to the 30-day purge while an order is waiting to be
       * produced from it.
       *
       * That is not a hypothetical ordering problem — it is what happens if a
       * customer removes a line from a *recovered* cart after the original order
       * was placed.
       */
      const [design] = await personalisation.listDesigns({ id: designId })

      if (design !== undefined && design.status === 'attached') {
        await personalisation.updateDesigns({ id: designId, status: 'draft' })
      }
    }
  }

  res.status(200).json(await cartOrEmpty(req, cartId))
}

/**
 * The cart, or the empty-cart shape.
 *
 * `loadPricedCart` throws on an empty cart — correctly, because it is the checkout
 * path's loader and an order with no lines invoices nothing. Removing the last line
 * is the one ordinary way to reach that state from here, so it is caught rather
 * than allowed to 500 on the most predictable interaction on the page.
 */
async function cartOrEmpty(req: MedusaRequest, cartId: string): Promise<unknown> {
  const cartModule = req.scope.resolve(Modules.CART)
  const remaining = await cartModule.listLineItems({ cart_id: cartId })

  return remaining.length === 0 ? emptyCartView(cartId) : cartView(req.scope, cartId)
}

function requireParams(req: MedusaRequest): { cartId: string; lineId: string } {
  // `id` and `line_id`, matching Medusa's own `/store/carts/:id/line-items/:line_id`
  // — see the note in `../../route.ts` for why the names decide whether this
  // route is reachable.
  const cartId = req.params['id']
  const lineId = req.params['line_id']

  if (cartId === undefined || lineId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Cart id and line id are required.')
  }

  return { cartId, lineId }
}

function designIdOf(metadata: Record<string, unknown> | null): string | null {
  const raw = metadata?.['design_id']
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null
}
