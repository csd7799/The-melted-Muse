import { cookies } from 'next/headers';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';

import type { CartView } from './cart-view.ts';
import { cartFromStoreApi, type StoreCartPayload } from './from-store-api.ts';
import { buildStaticCartView, readStaticCartState } from './static-cart.ts';

/**
 * The cart's data source (§18.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NO CART COOKIE MEANS NO CART, AND THAT IS A 200 WITH AN EMPTY STATE
 *
 * The cart id lives in an HttpOnly cookie — `TECHNICAL_ARCHITECTURE.md` §12 —
 * so a first-time visitor arriving at `/cart` has no cookie, no cart, and no
 * error. `undefined` here means "there is nothing in it", which the page renders
 * as §5.4's empty state with a route back into the shop.
 *
 * The cookie is HttpOnly deliberately: a cart id readable by browser JavaScript
 * is a cart id readable by anything injected into the page, and the cart carries
 * a customer's addresses by checkout time.
 *
 * WIRED TO E7 (2026-08-08)
 *
 * This function used to return `undefined` unconditionally, because cart creation
 * and line-item mutation did not exist. They do now, and the prediction that "the
 * body of `getCart` changes and no component does" held — every change is inside
 * this file and `from-store-api.ts`.
 *
 * One prediction did **not** hold, and it is worth recording rather than quietly
 * correcting. The plan was to call "Medusa's own `GET /store/carts/:id`". The route
 * this now calls is **ours**, at the same path: the engine's own cart endpoint
 * cannot compute a personalisation surcharge from
 * `personalisation_area.price_delta_minor`, cannot re-validate a design against a
 * template that may have changed, and cannot state §18.1's free-shipping progress.
 * All three are the reasons D1 chose a headless engine over a hosted checkout in
 * the first place.
 *
 * NO FIXTURE FALLBACK — the rule `get-product.ts` states. A backend that is down
 * must never produce a cart with invented lines and an invented total, because
 * the next thing the customer does with that total is pay it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart — cross-device persistence
 * @see §27.2 The server owns price
 * @see IMPLEMENTATION_ROADMAP.md E7
 */

/** The cart id cookie. HttpOnly, set by the backend, never written from here. */
export const CART_COOKIE = '_tmm_cart';

function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

export async function getCart(): Promise<CartView | undefined> {
  if (staticCatalogueEnabled()) {
    return buildStaticCartView(await readStaticCartState());
  }

  const store = await cookies();
  const cartId = store.get(CART_COOKIE)?.value;

  if (cartId === undefined || cartId === '') return undefined;

  const { url, key } = backend();

  const response = await fetch(`${url}/store/carts/${encodeURIComponent(cartId)}`, {
    headers: key === undefined ? {} : { 'x-publishable-api-key': key },
    /*
     * `no-store`, and this is the one place in the storefront where that is
     * right. Every other fetch is cached with a revalidation window because it
     * serves the same bytes to everyone; a cart is one person's, it changes on
     * every action they take, and a cached cart shown to its owner after they
     * removed a line is a support ticket. It is also the reason `/cart` is
     * excluded from the sitemap and blocked in robots.txt (§25.1).
     */
    cache: 'no-store',
  });

  /*
   * A cart id that no longer resolves is an expired or cleared cart, not an
   * error. The customer sees the empty state and a way back to the shop, which
   * is the truth — treating it as a 500 would show an error page to someone
   * whose only problem is that they came back a fortnight later.
   */
  if (response.status === 404) return undefined;

  if (!response.ok) {
    throw new Error(`Cart request failed: ${String(response.status)} ${response.statusText}`);
  }

  /*
   * Mapped, not cast. The wire format is snake_case integer paise and the read
   * model is camelCase with derived presentation — an `href` through `productPath`,
   * an `editHref` back into the studio. The cast this replaced compiled perfectly
   * and would have rendered `undefined` for every amount on the page.
   */
  return cartFromStoreApi((await response.json()) as StoreCartPayload);
}
