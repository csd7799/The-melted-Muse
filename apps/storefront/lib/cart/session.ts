/**
 * Which cart this browser is holding (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CART ID IS AN httpOnly COOKIE, NOT localStorage
 *
 * Every alternative puts the id where client JavaScript can read it, and the id
 * *is* the capability: anyone holding it can read the cart, change its lines and
 * complete it. §30.1's least privilege applies to a cart as much as to an admin
 * role, and an XSS that can read `localStorage` should not also be able to
 * hand someone else's basket to an attacker.
 *
 * httpOnly also means the browser never needs the id, which is what lets every
 * cart operation be a server action: the action reads the cookie, calls Medusa
 * with the storefront's publishable key, and returns a rendered view. No cart
 * identifier is ever in the page source, and §27.2's "the server recomputes
 * always" holds by construction rather than by review.
 *
 * WHY `sameSite: 'lax'` AND NOT `'strict'`
 *
 * A payment provider redirects back to the site with a top-level GET. Under
 * `strict` the browser withholds the cookie on that navigation, so the customer
 * returns from paying to an empty cart — the single worst moment to lose one.
 * `lax` sends it on top-level GETs and withholds it on cross-site POSTs, which
 * is the property that matters.
 *
 * THIRTY DAYS
 *
 * §18.1 asks for cross-device persistence, which is an account feature and
 * arrives with §18.3's account work. This is the other half — the same browser,
 * later — and thirty days is the span over which a gift purchase is actually
 * considered. It is deliberately not a session cookie: closing a tab is not a
 * decision to abandon a basket, and treating it as one is how a store loses the
 * abandoned-cart revenue §39.2 counts.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart · §27.1 the storefront holds no secrets · §30.1 least privilege
 */

import { cookies } from 'next/headers';

/**
 * Deliberately not prefixed `_medusa_`.
 *
 * The name is ours, because the storage is ours. Naming it after the engine
 * invites the assumption that Medusa's own SDK reads or writes it, and it does
 * not — nothing but this file touches it.
 */
export const CART_COOKIE = 'tmm_cart_id';

const THIRTY_DAYS_IN_SECONDS = 60 * 60 * 24 * 30;

/** The cart id this request carries, if any. */
export async function readCartId(): Promise<string | undefined> {
  const store = await cookies();
  const value = store.get(CART_COOKIE)?.value;
  // An empty cookie is treated as absent. A cleared-but-present cookie would
  // otherwise become `GET /store/carts/` — a 404 on every request, which reads
  // in the logs as a backend fault rather than as a customer with no cart.
  return value === undefined || value === '' ? undefined : value;
}

export async function writeCartId(cartId: string): Promise<void> {
  const store = await cookies();
  store.set(CART_COOKIE, cartId, {
    httpOnly: true,
    sameSite: 'lax',
    /*
     * Secure everywhere but local development. A `Secure` cookie is dropped on
     * plain http://localhost by some browsers, which would make the cart appear
     * not to persist on exactly the machine where it is being built.
     */
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: THIRTY_DAYS_IN_SECONDS,
  });
}

/**
 * Forget the cart.
 *
 * Called after an order completes, and after Medusa reports the cart gone. Not
 * called when a cart operation merely fails — a failed add is a cart the
 * customer still has, and clearing it there turns a transient backend error
 * into a lost basket.
 */
export async function clearCartId(): Promise<void> {
  const store = await cookies();
  store.delete(CART_COOKIE);
}
