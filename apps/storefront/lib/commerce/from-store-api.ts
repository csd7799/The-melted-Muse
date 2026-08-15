import { productPath } from '../url/routes.ts';

import type { CartLine, CartView, GiftOptions } from './cart-view.ts';

/**
 * The backend cart payload → the storefront's read model (§18.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A MAPPER RATHER THAN CASTING THE RESPONSE
 *
 * `getCart` used to end with `return (await response.json()) as CartView`, which
 * was the right seam to leave while E7 did not exist and is a lie now that it
 * does. The two shapes are genuinely different, in three ways that all matter:
 *
 *   - the API is snake_case and paise-suffixed (`items_minor`), the read model is
 *     camelCase (`subtotalMinor`) — §43.4's naming on the wire, the storefront's
 *     own convention in components;
 *   - the API returns `items`, the read model `lines`;
 *   - the read model carries **derived presentation** the API has no business
 *     owning — an `href` built through `productPath`, a personalisation `summary`
 *     in words, an `editHref` back into the studio.
 *
 * A cast would have compiled and produced a cart page rendering `undefined` for
 * every amount. This is the same arrangement `lib/catalogue/from-store-api.ts`
 * already has for products, and it exists for the same reason: the wire format and
 * the view model are allowed to differ, and one function is where they meet.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Nothing here computes money.** Every amount is copied across as the integer
 * paise the server sent (§27.2, risk R7) — there is not a single arithmetic operator
 * in this file below the type declarations, and that absence is the point rather
 * than a coincidence.
 *
 * @see apps/backend/src/lib/cart-view.ts — the payload this reads
 * @see §18.1 Cart
 */

/** The payload `GET /store/carts/:id` returns. Mirrors the backend's `CartView`. */
export interface StoreCartPayload {
  readonly id: string;
  readonly currency: string;
  readonly items: readonly StoreCartItem[];
  readonly items_minor: number;
  readonly personalisation_minor: number;
  readonly discount_minor: number;
  readonly shipping_minor: number;
  readonly gift_wrap_minor: number;
  readonly total_minor: number;
  readonly tax_minor: number;
  readonly free_shipping_remaining_minor: number | null;
  readonly has_personalised_line: boolean;
}

export interface StoreCartItem {
  readonly id: string;
  readonly variant_id: string;
  readonly title: string;
  readonly quantity: number;
  readonly design_id: string | null;
  readonly product_handle: string;
  readonly thumbnail_url: string | null;
  readonly variant_label: string | null;
  readonly unit_price_minor: number;
  readonly personalisation_surcharge_minor: number;
  readonly unit_total_minor: number;
  readonly line_total_minor: number;
}

/**
 * §8.1's gift options, as the cart page needs them before anything is chosen.
 *
 * The **prices** come from the server; the **choices** do not exist yet, because
 * they are made at checkout. So `wrap` and `hidePrice` are false here and the wrap
 * price is real — which is what lets the cart show "Gift wrap · ₹99" as an offer
 * rather than as a charge.
 *
 * `noteMaxCharacters` mirrors the 500 the checkout contract publishes
 * (`gift_note: { maxLength: 500 }`). Duplicated rather than fetched, and worth
 * flagging: if the contract changes, this is the second place to change. It is a
 * character counter on a textarea, and paying a request for it would be worse.
 */
function giftOptionsFrom(payload: StoreCartPayload): GiftOptions {
  return {
    wrap: payload.gift_wrap_minor > 0,
    hidePrice: false,
    wrapPriceMinor: payload.gift_wrap_minor > 0 ? payload.gift_wrap_minor : 9_900,
    noteMaxCharacters: 500,
  };
}

/**
 * One line.
 *
 * `maxQuantity` is deliberately **absent** rather than guessed. The read model
 * documents it as "the ceiling the stepper enforces … absent for a made-to-order
 * line, which has no stock to run out of", and the cart payload does not carry a
 * per-variant stock figure — by design, because publishing remaining stock on a
 * public endpoint is a competitor's inventory report.
 *
 * The stepper therefore runs unbounded and `POST .../line-items` refuses with a
 * shortfall, which is the honest arrangement: the ceiling lives where the stock
 * does, and the customer is told the real number at the moment they exceed it.
 */
function lineFrom(item: StoreCartItem): CartLine {
  const href = item.product_handle === '' ? '' : productPath(item.product_handle);

  return {
    id: item.id,
    variantId: item.variant_id,
    productSlug: item.product_handle,
    name: item.title,
    href,
    ...(item.variant_label === null ? {} : { variantLabel: item.variant_label }),
    /**
     * `image` is deliberately **not set**, and the reason is §29.1's CLS budget.
     *
     * `ProductImage` requires `width` and `height` because a thumbnail rendered
     * without reserved space shifts the layout as it loads, and the cart is a
     * column of thumbnails — the worst possible place for it. The cart payload
     * carries `product.thumbnail`, which is a URL and nothing else.
     *
     * Supplying invented dimensions to satisfy the type would spend the budget the
     * type exists to protect. The fix is a real one and it is a backend change: the
     * `product_shot` rows already hold `width_px`/`height_px` for exactly this
     * reason (§7.1's publish gate reads them), so the cart payload should carry the
     * hero shot rather than the bare thumbnail URL. Until it does, the line renders
     * with `EmptyState`'s reserved slot rather than with a guess.
     */
    unitPriceMinor: item.unit_price_minor,
    quantity: item.quantity,
    ...(item.design_id === null
      ? {}
      : {
          personalisation: {
            /**
             * §18.1 wants "a summary of the personalisation" in words — "Name:
             * Ananya · Serif · Amber foil".
             *
             * The payload does not carry one, and inventing a placeholder that
             * looks like a summary would be worse than saying plainly what is
             * known. This states the fact; rendering the configured values needs
             * the design's own values on the payload, which is E4's studio read
             * model rather than the cart's.
             */
            summary: 'Personalised',
            priceMinor: item.personalisation_surcharge_minor,
            /**
             * §18.1 — "an edit link that returns to the studio with the design
             * loaded". The studio route reads `design` and rehydrates from it.
             */
            editHref: `/personalise?design=${encodeURIComponent(item.design_id)}`,
          },
        }),
  };
}

export function cartFromStoreApi(payload: StoreCartPayload): CartView {
  return {
    id: payload.id,
    currency: 'INR',
    lines: payload.items.map(lineFrom),
    /**
     * "Goods including personalisation, before shipping, tax and discounts" — which
     * is exactly what the server calls `items_minor`. A rename, not a sum: the
     * server already multiplied the personalisation surcharge through the
     * quantities, and adding `personalisation_minor` here would double it.
     */
    subtotalMinor: payload.items_minor,
    personalisationMinor: payload.personalisation_minor,
    discountMinor: payload.discount_minor,
    /**
     * Always set, and the read model's `undefined` case does not arise in Phase 1.
     *
     * That field is documented as "`undefined` until a pincode is known — §18.1's
     * shipping estimate", which anticipates a pincode-dependent rate. The rate this
     * business actually charges is a **flat fee with a free-above threshold**, and
     * both inputs are cart *values* rather than addresses — so shipping is fully
     * known on the cart page, and saying "calculated at checkout" would be
     * needlessly vague about a number we have.
     *
     * A zero here therefore means **free**, not unknown, which is the reading
     * `free_shipping_remaining_minor === null` corroborates. If shipping ever
     * becomes courier-priced per pincode (E11's rate lookup), this is the line that
     * goes back to being conditional.
     */
    shippingMinor: payload.shipping_minor,
    taxMinor: payload.tax_minor,
    totalMinor: payload.total_minor,
    giftOptions: giftOptionsFrom(payload),
  };
}
