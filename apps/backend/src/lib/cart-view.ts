import type { MedusaContainer } from '@medusajs/framework/types'
import {
  NO_GIFT_OPTIONS,
  computeCartTotals,
  type CartTotals,
  type GiftOptions,
  type ShippingPolicy,
} from '@tmm/checkout'

import { SUPPLY_TYPES, splitTaxInclusive } from '@tmm/tax-invoice'

import { loadPricedCart, type LoadedCart } from './checkout-cart'

/**
 * The one shape every cart endpoint answers with.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SHARED PROJECTION AND NOT THREE HAND-BUILT RESPONSES
 *
 * Four endpoints return a cart: `GET`, add-line, change-quantity and remove-line.
 * Written separately, they drift — and the way they drift is specific and costly.
 * §18.1 asks the cart to show **free-shipping progress**, which is a number
 * derived from the discounted subtotal against a threshold. Three of four
 * endpoints returning it and the fourth omitting it produces a cart where the
 * "₹400 more for free delivery" line vanishes when you change a quantity, which
 * reads as a bug in the offer rather than in the response.
 *
 * So the totals are computed in exactly one place, from `computeCartTotals`, and
 * every endpoint returns this.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Every number here is server-computed** (risk R7). `loadPricedCart` takes a
 * cart id and no prices; `computeCartTotals` takes no price either. There is no
 * path from a request body to a figure in this response.
 */

/**
 * §18.1's shipping policy, and §8.1's gift wrap price.
 *
 * Deliberately the same constants the checkout route uses, imported from one place
 * rather than declared twice. A cart that promises free shipping above ₹1,000 and
 * a checkout that charges it above ₹1,200 is the single most infuriating class of
 * e-commerce bug, and two copies of a threshold is how it happens.
 *
 * Both remain **owner inputs** — §42.1 lists the shipping and packaging economics
 * as outstanding commercial decisions. They are named constants rather than a
 * settings table precisely so that they are visible as unanswered.
 */
export const SHIPPING_POLICY: ShippingPolicy = {
  flat_rate_minor: 7_900,
  free_above_minor: 100_000,
}

export const GIFT_WRAP_PRICE_MINOR = 9_900

/** One line, as the storefront cart renders it. */
export type CartViewLine = {
  readonly id: string
  readonly variant_id: string
  readonly title: string
  readonly quantity: number
  readonly design_id: string | null
  /** §9.3's slug, for the link. Empty when the product could not be resolved. */
  readonly product_handle: string
  readonly thumbnail_url: string | null
  readonly variant_label: string | null
  readonly unit_price_minor: number
  readonly personalisation_surcharge_minor: number
  readonly unit_total_minor: number
  readonly line_total_minor: number
}

export type CartView = {
  readonly id: string
  readonly currency: 'INR'
  readonly items: readonly CartViewLine[]
  readonly items_minor: number
  readonly personalisation_minor: number
  readonly discount_minor: number
  readonly shipping_minor: number
  readonly gift_wrap_minor: number
  readonly total_minor: number
  /**
   * §26.2's tax disclosure: the GST already inside `total_minor`, not added to it.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * WHY THE CART CAN STATE THIS WITHOUT KNOWING THE DELIVERY ADDRESS
   *
   * The place of supply decides how tax is **split** — CGST + SGST within the
   * state, one IGST line across it — and not how much of it there is. The rate is
   * identical either way (§30.4), so the total tax component of a given inclusive
   * amount is the same number whichever it turns out to be.
   *
   * That is what makes disclosure possible on a page where no address has been
   * entered. `INTRA_STATE` is passed below purely because `splitTaxInclusive`
   * requires a supply type, and only `tax_minor` is read from the result — never
   * the split. The invoice computes the real split later, from the ship-to state
   * (§5.5: "place of supply derived from ship-to state").
   * ───────────────────────────────────────────────────────────────────────────
   */
  readonly tax_minor: number
  /**
   * §18.1's free-shipping progress, in paise. `null` when there is no offer, when
   * the cart already qualifies, or when the cart is empty.
   *
   * Returned as the **remaining amount** rather than as a percentage, because the
   * copy the customer needs is "₹400 more for free delivery" and a percentage
   * would have to be converted back into that by every caller.
   */
  readonly free_shipping_remaining_minor: number | null
  /** True if any line carries a design. §11.2's COD input, and §43.3's routing input. */
  readonly has_personalised_line: boolean
}

/**
 * Load a cart and project it.
 *
 * `gift` is optional because the cart page does not know about gift options — they
 * are chosen at checkout — and defaulting to none keeps the cart's total honest:
 * a cart that quoted a gift-wrap charge nobody had asked for would be lying about
 * what the customer owes.
 */
export async function cartView(
  container: MedusaContainer,
  cartId: string,
  gift: GiftOptions = NO_GIFT_OPTIONS,
): Promise<CartView> {
  const loaded = await loadPricedCart(container, cartId)
  const totals = computeCartTotals({
    lines: loaded.lines,
    shipping: SHIPPING_POLICY,
    gift,
    // From the engine's own promotion adjustments — §5.1 keeps the decision there
    // and this places the resulting money correctly relative to shipping and tax,
    // which is the half that goes wrong. See `discountsOf`.
    discounts: loaded.discounts,
  })

  return project(loaded, totals)
}

/** The projection itself, separated so a caller that already has both can reuse it. */
export function project(loaded: LoadedCart, totals: CartTotals): CartView {
  const byLine = new Map(totals.lines.map((line) => [line.line_id, line]))

  return {
    id: loaded.cart_id,
    currency: 'INR',
    items: loaded.lines.map((line) => {
      const priced = byLine.get(line.line_id)
      const shown = loaded.presentation.get(line.line_id)

      return {
        id: line.line_id,
        variant_id: line.variant_id,
        title: loaded.titles.get(line.line_id) ?? 'Item',
        quantity: line.quantity,
        design_id: line.design_id,
        product_handle: shown?.product_handle ?? '',
        thumbnail_url: shown?.thumbnail_url ?? null,
        variant_label: shown?.variant_label ?? null,
        unit_price_minor: line.unit_price_minor,
        personalisation_surcharge_minor: line.personalisation_minor,
        unit_total_minor: priced?.unit_total_minor ?? line.unit_price_minor,
        line_total_minor: priced?.line_total_minor ?? 0,
      }
    }),
    items_minor: totals.items_minor,
    personalisation_minor: totals.personalisation_minor,
    discount_minor: totals.discount_minor,
    shipping_minor: totals.shipping_minor,
    gift_wrap_minor: totals.gift_wrap_minor,
    total_minor: totals.grand_total.amountMinor,
    tax_minor: taxWithin(loaded, totals),
    free_shipping_remaining_minor: totals.free_shipping_remaining_minor,
    has_personalised_line: loaded.has_personalised_line,
  }
}

/**
 * The GST already inside the cart total — see the note on `CartView.tax_minor`.
 *
 * Computed per line at that line's own rate, because a cart can hold two rates and
 * a single blended rate applied to the total would be wrong for both. Shipping and
 * gift wrap are deliberately **excluded**: they are a composite supply taxed at the
 * goods' rate and apportioned across the lines, which the invoice does properly
 * from the frozen basis. Approximating that here would put a number on the cart
 * page that the invoice then contradicts by a paisa.
 */
function taxWithin(loaded: LoadedCart, totals: CartTotals): number {
  let tax = 0

  for (const line of totals.lines) {
    const rate = loaded.lines.find((candidate) => candidate.line_id === line.line_id)?.gst_rate_bps

    if (rate === undefined) continue

    tax += splitTaxInclusive({
      inclusive_minor: line.line_total_minor,
      rate_bps: rate,
      supply_type: SUPPLY_TYPES.INTRA_STATE,
    }).tax_minor
  }

  return tax
}

/**
 * The empty-cart answer.
 *
 * `loadPricedCart` **throws** on an empty cart, deliberately — it is called on the
 * checkout path, where an order with no lines reserves nothing and invoices
 * nothing. But an empty cart is a perfectly ordinary thing for the *cart page* to
 * render, so the read endpoints catch that and return this instead of a 500.
 *
 * Kept here rather than inlined at two call sites so the shape cannot diverge from
 * `CartView` — a cart page that receives `{ items: [] }` on one path and
 * `{ items: [], total_minor: 0 }` on another has to defend against both.
 */
export function emptyCartView(cartId: string): CartView {
  return {
    id: cartId,
    currency: 'INR',
    items: [],
    items_minor: 0,
    personalisation_minor: 0,
    discount_minor: 0,
    shipping_minor: 0,
    gift_wrap_minor: 0,
    total_minor: 0,
    tax_minor: 0,
    free_shipping_remaining_minor: null,
    has_personalised_line: false,
  }
}
