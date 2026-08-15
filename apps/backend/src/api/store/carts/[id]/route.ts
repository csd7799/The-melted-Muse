import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'

import { cartView, emptyCartView } from '../../../../lib/cart-view'

/**
 * `GET /store/carts/{cartId}` — what §18.1's cart page renders.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * PRICES ARE RECOMPUTED ON EVERY READ, NOT STORED AND RETURNED
 *
 * That is the point of this endpoint rather than an incidental detail. §18.1 asks
 * for **cross-device persistence** — a cart built on a phone opened later on a
 * laptop — and the gap between those two moments is where a stored price goes
 * wrong: a template edited, a price list updated, a design whose personalisation
 * surcharge is no longer what it was.
 *
 * `loadPricedCart` re-derives every number from the current catalogue and the
 * current template on each read. So the cart a customer returns to on their laptop
 * shows what it would actually cost *now* — and if that differs from what they saw
 * this morning, they find out on the cart page rather than at the payment screen,
 * which is the difference §18.2 means by "no surprises at checkout".
 *
 * The cost is a handful of reads per cart view instead of one. At this business's
 * volume (§41.2, tens of orders a day) that is not a cost, and the storefront
 * caches nothing here deliberately: a cached cart is a stale price with a CDN in
 * front of it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/lib/cart-view.ts — the shared projection every cart
 *      endpoint answers with, and why it is shared
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  /*
   * `id`, not `cartId`, and the folder is `[id]` for the same reason.
   *
   * Medusa registers its own store cart routes at `/store/carts/:id`. A custom
   * route only OVERRIDES a core one when the registered path string matches
   * exactly — `/store/carts/:cartId` is a different path, so both were
   * registered and the core route, registered first, won every request.
   *
   * Nothing failed loudly. `GET /store/carts/:id` answered 200 with Medusa's
   * native `{ cart: … }` envelope instead of this file's `cartView`, so the
   * storefront's `cartFromStoreApi` read `payload.items` on a body whose items
   * were at `payload.cart.items` and the cart page 500'd. Worse, the R7 gate in
   * `line-items/route.ts` — "a request-body price is refused, not ignored" —
   * was never running: Medusa's own validator happened to reject `unit_price`
   * too, so the outcome looked right and the named refusal this repository
   * wrote was dead code.
   */
  const cartId = req.params['id']

  if (cartId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Cart id is required.')
  }

  const cartModule = req.scope.resolve(Modules.CART)

  /**
   * Existence is checked separately from emptiness, and the two answer differently.
   *
   * A cart id that was never issued — or was purged — is a **404**: the client is
   * holding a stale id in a cookie and should start a new cart. An existing cart
   * with nothing in it is a **200** with an empty cart, because that is a page the
   * customer is entitled to see.
   *
   * Collapsing them would mean a customer who emptied their cart getting "not
   * found", which reads as the site having lost something.
   */
  const cart = await cartModule
    .retrieveCart(cartId, { select: ['id'] })
    .catch(() => undefined)

  if (cart === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Cart \`${cartId}\` does not exist. It may have been purged (§30.3) — start a new one.`,
    )
  }

  const lines = await cartModule.listLineItems({ cart_id: cartId })

  if (lines.length === 0) {
    res.status(200).json(emptyCartView(cartId))
    return
  }

  res.status(200).json(await cartView(req.scope, cartId))
}
