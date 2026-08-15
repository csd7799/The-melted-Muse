import type { Currency } from '@tmm/ui/money';

import type { ProductImage } from '../catalogue/product-view.ts';

/**
 * The cart and checkout data contract (§18.1, §18.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CART IS SERVER-AUTHORITATIVE, AND THIS SHAPE IS A READ MODEL
 *
 * `TECHNICAL_ARCHITECTURE.md` §12: "cart — **server-authoritative** in the
 * commerce engine; cart id in an HttpOnly cookie ... §27.2's server-owns-price."
 * Nothing the browser sends decides a number here. Every amount below arrives
 * computed, in integer paise (§43.4), and the storefront's job is to render it.
 *
 * PERSONALISATION IS PART OF THE LINE, NOT AN ANNOTATION ON IT
 *
 * §18.1's first requirement: "personalisation visible on the line. Each custom
 * line shows its preview thumbnail and a summary of the personalisation, with an
 * **edit link that returns to the studio with the design loaded**."
 *
 * So `personalisation` carries a thumbnail, a human summary, a price and an edit
 * URL, and all four are required together when it is present. Modelling them as
 * four independent optional fields is how a line ships with a thumbnail and no
 * edit link — which is a customer who can see what they configured and cannot
 * change it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart
 * @see §18.2 Checkout
 * @see §14.3 Personalisation pricing — server-side, snapshot on order
 */

export interface LinePersonalisation {
  /** §18.1 — "its preview thumbnail". Rendered at a fixed ratio (§5.6). */
  readonly preview?: ProductImage;
  /** "Name: Ananya · Serif · Amber foil". What the customer configured, in words. */
  readonly summary: string;
  /**
   * §14.3, E4.6 — computed on the server, per area, and never sent by the
   * browser. Zero is a legitimate value here (a template with no price delta),
   * unlike on the PDP where absent means "not yet known".
   */
  readonly priceMinor: number;
  /** §18.1 — "an edit link that returns to the studio with the design loaded". */
  readonly editHref: string;
  /**
   * §14.4's scan status, surfaced because §18.1's line is where a customer finds
   * out. An asset still being checked is not a defect, but a cart that says
   * nothing about it becomes a checkout that refuses for no stated reason.
   */
  readonly assetStatus?: 'pending' | 'clean' | 'infected';
}

export interface CartLine {
  readonly id: string;
  /**
   * The engine's variant id for this line.
   *
   * E6's estimate asks about a **variant**, not a product: the date turns on
   * whether that variant is in stock — packed and dispatched — or made to order
   * and scheduled against `production_capacity` (§21.4). A product slug cannot
   * tell those apart, and a basket is exactly where the difference shows, since
   * one made-to-order line sets the date for the whole order.
   */
  readonly variantId: string;
  readonly productSlug: string;
  readonly name: string;
  readonly href: string;
  readonly variantLabel?: string;
  readonly image?: ProductImage;
  readonly unitPriceMinor: number;
  readonly compareAtMinor?: number;
  readonly quantity: number;
  /**
   * The ceiling the stepper enforces. Absent for a made-to-order line, which has
   * no stock to run out of — §21.3's bundles and §14's personalised items both
   * land here.
   */
  readonly maxQuantity?: number;
  readonly personalisation?: LinePersonalisation;
  /** §12.2 — a date, not a duration. Computed by E6 and shown per line. */
  readonly promisedDate?: string;
}

/**
 * §18.1's cart-level gift options.
 *
 * "Gift wrap, gift note, and hide-price flags apply per order and per item where
 * relevant." Phase 1 applies all three per order, which is what §8.1's
 * `hide_invoice` flag and §12.2's gift note already assume; per-item wrapping is
 * a Phase 2 conversation with a real packing cost behind it.
 */
export interface GiftOptions {
  readonly wrap: boolean;
  readonly note?: string;
  /** §8.1, §12.2 — the invoice is not enclosed. The single most-requested flag. */
  readonly hidePrice: boolean;
  readonly wrapPriceMinor: number;
  /** §18.2 — "a character limit and a preview". */
  readonly noteMaxCharacters: number;
}

export interface CartView {
  readonly id: string;
  readonly currency: Currency;
  readonly lines: readonly CartLine[];

  /** Goods including personalisation, before shipping, tax and discounts. */
  readonly subtotalMinor: number;
  /** §18.2 — itemised, never folded into the subtotal in the summary. */
  readonly personalisationMinor: number;
  readonly discountMinor: number;
  /** `undefined` until a pincode is known — §18.1's "shipping estimate". */
  readonly shippingMinor?: number;
  /** §26.2 — prices are quoted tax-inclusive in rupees, so this is disclosure. */
  readonly taxMinor: number;
  readonly totalMinor: number;

  readonly giftOptions: GiftOptions;
  /** An applied promotion code, for §18.1's "coupon" row. */
  readonly discountCode?: string;

  /**
   * The pincode the estimate was computed for, if the customer has entered one.
   * Held on the cart rather than in the browser so it survives §18.1's
   * cross-device requirement — "a customer who browses on a phone and pays on a
   * laptop must not lose their configuration".
   */
  readonly pincode?: string;
}
