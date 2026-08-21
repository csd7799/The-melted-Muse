/**
 * The cart's data contract (§18.1, roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A VIEW MODEL, FOR THE SAME REASON `ProductView` IS ONE
 *
 * Medusa's cart response is large, deeply nested, and phrased in the engine's
 * vocabulary — `item_total`, `shipping_methods[].amount`, prices in major units.
 * Handing it to a page means every component knows the engine's shape, and the
 * day a field moves the change is in fourteen files.
 *
 * So `from-store-cart.ts` maps once, at the boundary, and the pages render this.
 * The mapping is a pure function with its own tests, which is where the awkward
 * parts belong: the major→minor conversion, the difference between a cart with
 * no shipping method and one whose shipping is free, and the fact that a
 * Medusa line item carries the *product* title rather than a slug.
 *
 * EVERY MONEY FIELD IS IN PAISE
 *
 * Same rule as `ProductView`, and it matters more here: `@tmm/ui`'s
 * `assertMinorUnits` will reject a float, so a missed conversion fails at the
 * first render rather than becoming a ₹12.99 order for a ₹1,299 candle.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart · §18.2 Checkout · §43.4 paise, integer, everywhere
 */

import type { Currency } from '@tmm/ui/money';

/** One line in the cart. */
export interface CartLineView {
  /** Medusa's line item id — the handle for update and remove. */
  readonly id: string;
  readonly variantId: string;
  readonly productName: string;
  /**
   * The §9.3 slug, for a link back to the PDP.
   *
   * Optional because Medusa's line item carries `product_handle` only when the
   * product still exists. A line whose product was deleted is still a real line
   * with a real price — it renders without a link rather than not at all.
   */
  readonly productSlug?: string;
  /** "200 g / Amber glass". Absent on a product with a single variant. */
  readonly variantTitle?: string;
  readonly thumbnail?: string;
  readonly quantity: number;
  readonly unitAmountMinor: number;
  readonly lineTotalMinor: number;
}

/**
 * §18.1's summary.
 *
 * `shippingMinor` is `undefined`, not `0`, until a shipping method is chosen.
 * Zero means free delivery, and rendering "Delivery ₹0" before the customer has
 * given a pincode is a promise §6.1 forbids — the cart says "calculated at
 * checkout" instead, which is both true and the standard.
 */
export interface CartTotalsView {
  readonly subtotalMinor: number;
  readonly shippingMinor?: number;
  readonly taxMinor: number;
  readonly discountMinor: number;
  readonly totalMinor: number;
}

export interface AddressView {
  readonly firstName: string;
  readonly lastName: string;
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly province: string;
  readonly postalCode: string;
  readonly countryCode: string;
  readonly phone?: string;
}

export interface ShippingChoiceView {
  readonly id: string;
  readonly name: string;
  readonly amountMinor: number;
}

export interface CartView {
  readonly id: string;
  readonly currency: Currency;
  readonly lines: readonly CartLineView[];
  readonly totals: CartTotalsView;
  /**
   * Total units, not lines.
   *
   * The header badge says how many things are in the basket, and "2" for two of
   * the same candle is what a customer expects. Counting lines gives "1", which
   * reads as having lost one.
   */
  readonly itemCount: number;
  readonly email?: string;
  readonly shippingAddress?: AddressView;
  /** The chosen method's option id, for re-selecting it in the form. */
  readonly shippingOptionId?: string;
}

/** Is there anything to check out with? */
export function isEmpty(cart: CartView | undefined): boolean {
  return cart === undefined || cart.lines.length === 0;
}
