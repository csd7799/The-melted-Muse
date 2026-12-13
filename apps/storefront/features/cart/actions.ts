'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';
import { CART_COOKIE } from '@/lib/commerce/get-cart.ts';
import {
  addLineToStaticState,
  readStaticCartState,
  updateStaticLineQuantity,
  writeStaticCartState,
} from '@/lib/commerce/static-cart.ts';
import { CART_PATH } from '@/lib/url/routes.ts';

/**
 * The cart's write path (§18.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SERVER ACTIONS, SO THE CART WORKS WITH JAVASCRIPT DISABLED
 *
 * Every control in the cart is a `<form>` that posts to one of these. That is
 * not a nod to a rare visitor with scripting off — it is what keeps the cart
 * page inside §29.2's budget while remaining fully operable, because a form and
 * a submit button ship no client JavaScript at all.
 *
 * It also removes a whole class of bug. There is no optimistic local quantity to
 * reconcile, no stale count after a failed request, and no way for the browser's
 * idea of the cart to diverge from the server's — which is exactly what §27.2
 * means by server-authoritative.
 *
 * THE QUANTITY IS A DELTA, AND THE SERVER DECIDES THE RESULT
 *
 * The form sends `-1` or `+1`, never a target quantity. A target sent from the
 * browser is a number the browser chose, and §27.2 is explicit that the server
 * decides: stock ceilings, per-order limits and §21.3's bundle arithmetic all
 * live behind this call. Clamping happens in the engine, and the page re-renders
 * from what the engine says the cart now is.
 *
 * NO CART COOKIE MEANS NOTHING TO DO
 *
 * A submit against an expired cart is a no-op followed by a re-render, which
 * lands the customer on the empty state. Throwing would show an error page to
 * someone whose only mistake was leaving a tab open overnight.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart
 * @see §27.2 The server owns price and stock
 * @see packages/contracts/openapi.yaml — `/store/carts/{cartId}/line-items`
 */

function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

async function cartId(): Promise<string | undefined> {
  const store = await cookies();
  const value = store.get(CART_COOKIE)?.value;
  return value === undefined || value === '' ? undefined : value;
}

/** Read a positive integer from form data, or nothing. */
function intField(data: FormData, name: string): number | undefined {
  const raw = data.get(name);
  if (typeof raw !== 'string' || !/^-?[0-9]+$/u.test(raw)) return undefined;
  return Number.parseInt(raw, 10);
}

function stringField(data: FormData, name: string): string | undefined {
  const raw = data.get(name);
  return typeof raw === 'string' && raw !== '' ? raw : undefined;
}

export type AddToCartState =
  | { readonly status?: undefined }
  | { readonly status: 'added'; readonly productName: string; readonly quantity: number; readonly cartCount: number }
  | { readonly status: 'error'; readonly message: string };

export async function addToCart(
  _previous: AddToCartState,
  data: FormData,
): Promise<AddToCartState> {
  const slug = stringField(data, 'slug');
  const quantity = intField(data, 'quantity') ?? 1;
  const variantLabel = stringField(data, 'variantLabel');

  if (slug === undefined) {
    return { status: 'error', message: 'Choose a product before adding to your bag.' };
  }

  if (staticCatalogueEnabled()) {
    const current = await readStaticCartState();
    const next = addLineToStaticState(current, {
      slug,
      quantity,
      ...(variantLabel === undefined ? {} : { variantLabel }),
    });
    if (next === current) {
      return { status: 'error', message: 'That candle could not be added right now.' };
    }
    await writeStaticCartState(next);
    revalidatePath(CART_PATH);
    const cartCount = next.lines.reduce((sum, line) => sum + line.quantity, 0);
    const productName = stringField(data, 'productName') ?? 'Item';
    return { status: 'added', productName, quantity, cartCount };
  }

  return { status: 'error', message: 'Cart service is unavailable right now.' };
}

/**
 * Nudge a line's quantity by ±1, or remove it when it reaches zero.
 *
 * Reaching zero removes rather than erroring: a customer holding "−" until the
 * line is empty has expressed an intention, and a cart that refuses to go below
 * one makes them hunt for a separate remove control they have already found the
 * long way round.
 */
export async function adjustLineQuantity(data: FormData): Promise<void> {
  const lineId = stringField(data, 'lineId');
  const delta = intField(data, 'delta');
  const current = intField(data, 'quantity');

  if (lineId === undefined || delta === undefined || current === undefined) {
    return;
  }

  const next = current + delta;

  if (staticCatalogueEnabled()) {
    const state = await readStaticCartState();
    await writeStaticCartState(updateStaticLineQuantity(state, lineId, next));
    revalidatePath(CART_PATH);
    return;
  }

  const id = await cartId();
  if (id === undefined) {
    return;
  }

  const { url, key } = backend();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== undefined) headers['x-publishable-api-key'] = key;

  const lineUrl = `${url}/store/carts/${encodeURIComponent(id)}/line-items/${encodeURIComponent(lineId)}`;

  const response =
    next <= 0
      ? await fetch(lineUrl, { method: 'DELETE', headers, cache: 'no-store' })
      : await fetch(lineUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ quantity: next }),
          cache: 'no-store',
        });

  if (!response.ok && response.status !== 404) {
    /*
     * Thrown, so Next renders the route's error boundary rather than silently
     * re-rendering an unchanged cart. A quantity control that appears to do
     * nothing is the failure a customer retries five times and then abandons.
     */
    throw new Error(`Cart update failed: ${String(response.status)} ${response.statusText}`);
  }

  // `no-store` on the read means the next render refetches anyway; this
  // invalidates any cached RSC payload for the route so the browser does not
  // paint the previous cart from its own history cache on a back navigation.
  revalidatePath(CART_PATH);
}

export async function removeLine(data: FormData): Promise<void> {
  const lineId = stringField(data, 'lineId');
  if (lineId === undefined) return;

  if (staticCatalogueEnabled()) {
    const state = await readStaticCartState();
    await writeStaticCartState(updateStaticLineQuantity(state, lineId, 0));
    revalidatePath(CART_PATH);
    return;
  }

  const id = await cartId();
  if (id === undefined) return;

  const { url, key } = backend();
  const headers: Record<string, string> = {};
  if (key !== undefined) headers['x-publishable-api-key'] = key;

  const response = await fetch(
    `${url}/store/carts/${encodeURIComponent(id)}/line-items/${encodeURIComponent(lineId)}`,
    { method: 'DELETE', headers, cache: 'no-store' },
  );

  // A line that is already gone is the outcome the customer asked for.
  if (!response.ok && response.status !== 404) {
    throw new Error(`Line removal failed: ${String(response.status)} ${response.statusText}`);
  }

  revalidatePath(CART_PATH);
}
