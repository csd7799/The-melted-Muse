/**
 * Every cart operation the storefront performs (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE IS AND IS NOT
 *
 * It is the Medusa store-cart API expressed in this application's vocabulary:
 * one function per thing a customer can do, each returning a `CartView` rather
 * than an engine payload. It is *not* where policy lives — no copy, no
 * redirects, no cookies written on the happy path only. `actions.ts` owns those,
 * and keeping them out of here is what lets this file be read as a list of the
 * eleven calls the checkout depends on.
 *
 * THE REGION IS LOOKED UP, NOT CONFIGURED
 *
 * A cart cannot exist without a region, and the obvious shortcut is a
 * `MEDUSA_REGION_ID` environment variable. It is a bad one: the id is generated
 * by the seed, so it differs per environment, and a stale value produces a cart
 * in a region whose prices do not match the ones the PDP just showed. Asking
 * `GET /store/regions` costs one cached call and cannot go stale.
 *
 * §1 scopes the business to India and the seed creates exactly one INR region,
 * so "the INR region" is unambiguous. If a second ever appears, this throws
 * rather than guessing — a cart in the wrong region is wrong prices, and wrong
 * prices shown confidently is the failure mode worth stopping for.
 *
 * NO PRICE EVER CROSSES THIS BOUNDARY INBOUND
 *
 * Every function here sends ids and quantities. Never an amount. §27.2 calls a
 * client-supplied price "the single most commonly exploited weakness", and the
 * defence is not validation — it is that there is no parameter to exploit.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart · §18.2 Checkout · §27.2 the server recomputes always
 * @see IMPLEMENTATION_ROADMAP.md E7
 */

import { storeFetch, storeFetchOrNull } from '../backend/store-api.ts';
import type { CartView, ShippingChoiceView } from './cart-view.ts';
import type { OrderView } from './order-view.ts';
import {
  toAddress,
  toCartView,
  toLine,
  toShippingChoice,
  toTotals,
  type StoreCart,
  type StoreShippingOption,
} from './from-store-cart.ts';

/* ── Field selection ──────────────────────────────────────────────────────── */

/**
 * No `fields` parameter, deliberately.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * The tempting version of this function spells out every field the mapper
 * reads, on the reasoning that Medusa's defaults are not a contract. It is the
 * wrong call here, because `fields` *replaces* the default selection rather than
 * extending it, and the totals — `subtotal`, `tax_total`, `total`, and each
 * line's `total` — are computed rather than stored.
 *
 * So an explicit list that is one entry short does not 400. It returns a cart
 * whose totals are all zero, which renders as a real cart offering real products
 * for nothing. A wrong price shown confidently is the worst failure this
 * storefront has, and it is not worth risking to guard against a field being
 * renamed in a minor version — which `from-store-cart.test.ts` would catch as a
 * mapping change anyway.
 *
 * If a field ever does need adding, the `+` prefix extends the defaults instead
 * of replacing them: `?fields=+items.variant.sku`. Never a bare list.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function cartPath(cartId: string): string {
  return `/store/carts/${encodeURIComponent(cartId)}`;
}

/* ── Region ───────────────────────────────────────────────────────────────── */

interface StoreRegion {
  readonly id: string;
  readonly currency_code?: string | null;
  readonly name?: string | null;
}

export class CartConfigurationError extends Error {
  override readonly name = 'CartConfigurationError';
}

/**
 * The one region a cart may be created in.
 *
 * Cached for five minutes: regions change when someone edits them in the admin,
 * which is roughly never, and a fresh call on every add-to-cart is a round trip
 * spent re-learning a constant.
 */
export async function resolveRegionId(): Promise<string> {
  const { regions } = await storeFetch<{ regions: readonly StoreRegion[] }>({
    path: '/store/regions',
    next: { revalidate: 300, tags: ['regions'] },
  });

  const inr = regions.filter((region) => (region.currency_code ?? '').toLowerCase() === 'inr');

  if (inr.length === 0) {
    throw new CartConfigurationError(
      'No INR region exists on the backend, so a cart cannot be created. Run ' +
        '`npm run seed --workspace @tmm/backend` — §1 scopes this storefront to India ' +
        'and the seed creates that region.',
    );
  }

  if (inr.length > 1) {
    throw new CartConfigurationError(
      `${String(inr.length)} INR regions exist (${inr.map((r) => r.name ?? r.id).join(', ')}). ` +
        'Which one a cart belongs to decides its prices, so this refuses to guess — ' +
        'remove the duplicate in the admin, or teach this function how to choose.',
    );
  }

  // `inr[0]` is defined: length is exactly 1. `noUncheckedIndexedAccess` does
  // not know that, and the assertion is cheaper than restructuring the check.
  return inr[0]!.id;
}

/* ── Reading ──────────────────────────────────────────────────────────────── */

/**
 * Fetch a cart by id.
 *
 * `undefined` for a cart that is gone — which covers two real cases that look
 * the same from here: an id from a cookie older than the database behind it
 * (a reset local environment), and a cart that has already been completed into
 * an order. Both mean "start again", and neither is an error worth a 500.
 */
export async function fetchCart(cartId: string): Promise<CartView | undefined> {
  const payload = await storeFetchOrNull<{ cart: StoreCart }>({ path: cartPath(cartId) });
  return payload === undefined ? undefined : toCartView(payload.cart);
}

/* ── Writing ──────────────────────────────────────────────────────────────── */

/**
 * Create an empty cart.
 *
 * No `sales_channel_id`. Medusa derives it from the publishable key on the
 * request, and passing it here would be a second place that decision is made —
 * one that can disagree with the key and produce a cart scoped to a channel the
 * catalogue is not in, whose symptom is every variant reporting "not found".
 */
export async function createCart(): Promise<CartView> {
  const regionId = await resolveRegionId();
  const { cart } = await storeFetch<{ cart: StoreCart }>({
    path: '/store/carts',
    method: 'POST',
    body: { region_id: regionId },
  });
  return toCartView(cart);
}

export async function addLine(input: {
  readonly cartId: string;
  readonly variantId: string;
  readonly quantity: number;
}): Promise<CartView> {
  const { cart } = await storeFetch<{ cart: StoreCart }>({
    path: `/store/carts/${encodeURIComponent(input.cartId)}/line-items`,
    method: 'POST',
    // `variant_id` and `quantity`. No price — see the header note on §27.2.
    body: { variant_id: input.variantId, quantity: input.quantity },
  });
  return toCartView(cart);
}

export async function updateLine(input: {
  readonly cartId: string;
  readonly lineId: string;
  readonly quantity: number;
}): Promise<CartView> {
  const { cart } = await storeFetch<{ cart: StoreCart }>({
    path: `/store/carts/${encodeURIComponent(input.cartId)}/line-items/${encodeURIComponent(input.lineId)}`,
    method: 'POST',
    body: { quantity: input.quantity },
  });
  return toCartView(cart);
}

/**
 * Remove a line.
 *
 * Medusa's DELETE answers `{ parent: cart }` rather than `{ cart }` — the
 * deleted line is the subject and the cart is its parent. Re-reading is one
 * extra call and removes the need for anyone to remember that, which matters
 * because the wrong guess here produces `undefined.items` at render time rather
 * than a type error.
 */
export async function removeLine(input: {
  readonly cartId: string;
  readonly lineId: string;
}): Promise<CartView | undefined> {
  await storeFetch<unknown>({
    path: `/store/carts/${encodeURIComponent(input.cartId)}/line-items/${encodeURIComponent(input.lineId)}`,
    method: 'DELETE',
  });
  return fetchCart(input.cartId);
}

/* ── Checkout ─────────────────────────────────────────────────────────────── */

export interface ContactAndAddress {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly province: string;
  readonly postalCode: string;
  readonly phone: string;
}

/**
 * Attach the customer and where it is going.
 *
 * The billing address is set to the shipping address rather than collected
 * separately. §18.2 asks for "guest checkout, single scrollable page", and a
 * second address block is the largest single thing that could be removed from
 * one — for a gifting store where the two differ rarely and the customer can say
 * so at the point it matters. A separate billing address is a real requirement
 * for GST input-credit invoices (§30.4) and belongs with that work, not here.
 */
export async function setContactAndAddress(input: {
  readonly cartId: string;
  readonly details: ContactAndAddress;
}): Promise<CartView> {
  const { details } = input;
  const address = {
    first_name: details.firstName,
    last_name: details.lastName,
    address_1: details.line1,
    ...(details.line2 === undefined || details.line2 === ''
      ? {}
      : { address_2: details.line2 }),
    city: details.city,
    province: details.province,
    postal_code: details.postalCode,
    // §1 — India only. Not a form field, because a country select with one
    // option is a control that can only be got wrong.
    country_code: 'in',
    phone: details.phone,
  };

  const { cart } = await storeFetch<{ cart: StoreCart }>({
    path: `/store/carts/${encodeURIComponent(input.cartId)}`,
    method: 'POST',
    body: { email: details.email, shipping_address: address, billing_address: address },
  });
  return toCartView(cart);
}

/**
 * What this cart can actually be delivered by.
 *
 * Asked per cart rather than per region because a shipping option's availability
 * depends on the destination — which is why the checkout only shows these once
 * an address exists, and why the list is re-read after the address changes.
 */
export async function listShippingOptions(
  cartId: string,
): Promise<readonly ShippingChoiceView[]> {
  const { shipping_options: options } = await storeFetch<{
    shipping_options: readonly StoreShippingOption[];
  }>({
    path: `/store/shipping-options?cart_id=${encodeURIComponent(cartId)}`,
  });
  return options.map(toShippingChoice);
}

export async function chooseShipping(input: {
  readonly cartId: string;
  readonly optionId: string;
}): Promise<CartView> {
  const { cart } = await storeFetch<{ cart: StoreCart }>({
    path: `/store/carts/${encodeURIComponent(input.cartId)}/shipping-methods`,
    method: 'POST',
    body: { option_id: input.optionId },
  });
  return toCartView(cart);
}

/* ── Payment ──────────────────────────────────────────────────────────────── */

interface StorePaymentProvider {
  readonly id: string;
}

interface StorePaymentCollection {
  readonly id: string;
}

/**
 * Give the cart a payment collection with an active session.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A CART THAT IS NOT BEING PAID FOR STILL NEEDS THIS
 *
 * Medusa will not complete a cart without an authorised payment session, even
 * for a nil-cost or cash-on-delivery order. The session is where the engine
 * records *how* the money is expected to arrive, and an order with no answer to
 * that question has nowhere to hang a later refund or reconciliation.
 *
 * The provider is looked up rather than hardcoded to `pp_system_default`. Today
 * the seed attaches Medusa's built-in manual provider and that is what this
 * finds. When E7's Razorpay work lands, the same call finds Razorpay and this
 * function does not change — which is the point of asking.
 *
 * WHAT THIS IS NOT
 *
 * It is not payment. Nothing here takes money, and §43.3 is explicit that only a
 * signature-verified webhook may move an order out of `pending_payment`. A
 * manual session records an intention to pay on delivery; the order lands in the
 * lifecycle's `pending_payment` and stays there, which is correct rather than
 * incomplete.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function preparePayment(cartId: string): Promise<void> {
  const regionId = await resolveRegionId();

  const { payment_providers: providers } = await storeFetch<{
    payment_providers: readonly StorePaymentProvider[];
  }>({ path: `/store/payment-providers?region_id=${encodeURIComponent(regionId)}` });

  const provider = providers[0];
  if (provider === undefined) {
    throw new CartConfigurationError(
      'The region has no payment provider, so no order can be completed. Run ' +
        '`npm run seed --workspace @tmm/backend`, which attaches Medusa’s manual ' +
        'provider. Razorpay is roadmap E0.13 account work and replaces it.',
    );
  }

  const { payment_collection: collection } = await storeFetch<{
    payment_collection: StorePaymentCollection;
  }>({
    path: '/store/payment-collections',
    method: 'POST',
    body: { cart_id: cartId },
  });

  await storeFetch<unknown>({
    path: `/store/payment-collections/${encodeURIComponent(collection.id)}/payment-sessions`,
    method: 'POST',
    body: { provider_id: provider.id },
  });
}

/* ── Completion ───────────────────────────────────────────────────────────── */

export interface CompletedOrder {
  readonly id: string;
  readonly displayId?: number;
}

/**
 * The outcome of asking Medusa to complete a cart.
 *
 * A discriminated union rather than a throw, because a refusal here is routine
 * and actionable: the last unit sold while the customer was typing their
 * address. That is a sentence to put on the page, not a stack trace — and
 * modelling it as an error would push the one failure the customer can actually
 * recover from into the same path as a backend outage.
 */
export type CompletionResult =
  | { readonly ok: true; readonly order: CompletedOrder }
  | { readonly ok: false; readonly reason: string };

interface StoreCompleteResponse {
  readonly type?: string;
  readonly order?: { readonly id: string; readonly display_id?: number | null };
  readonly cart?: StoreCart;
  readonly error?: { readonly message?: string };
}

export async function completeCart(cartId: string): Promise<CompletionResult> {
  const payload = await storeFetch<StoreCompleteResponse>({
    path: `/store/carts/${encodeURIComponent(cartId)}/complete`,
    method: 'POST',
  });

  /*
   * Medusa answers 200 for both outcomes and discriminates on `type`. A refused
   * completion is `type: 'cart'` with the cart unchanged and an `error` beside
   * it — so treating a 200 as success is how an out-of-stock refusal becomes a
   * confirmation page for an order that does not exist.
   */
  if (payload.type === 'order' && payload.order !== undefined) {
    return {
      ok: true,
      order: {
        id: payload.order.id,
        ...(payload.order.display_id == null ? {} : { displayId: payload.order.display_id }),
      },
    };
  }

  return {
    ok: false,
    reason: payload.error?.message ?? 'The order could not be completed.',
  };
}

/* ── Reading a placed order ───────────────────────────────────────────────── */

interface StoreOrder extends StoreCart {
  readonly display_id?: number | null;
}

/**
 * Fetch a completed order for the confirmation page.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS READABLE BY ANYONE HOLDING THE ID, AND WHY THAT IS ACCEPTABLE
 *
 * `GET /store/orders/:id` needs no authentication. That is Medusa's design and
 * it is the same trade every guest checkout makes: a customer who has just
 * placed an order has no account to log into, and the confirmation has to be
 * reachable — from the page they land on, from the email, and from the browser
 * history an hour later.
 *
 * What makes it acceptable is that the id is a ULID with 80 bits of randomness,
 * so it cannot be guessed or walked. What would make it unacceptable is putting
 * `display_id` in the URL instead — `/order/1043` is enumerable, and enumerable
 * means every customer's address is one loop away. The two ids exist for
 * different jobs and this is the one that matters.
 *
 * §18.3's account order history is the authenticated route to the same data and
 * is where a customer who *has* an account should be sent.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function fetchOrder(orderId: string): Promise<OrderView | undefined> {
  const payload = await storeFetchOrNull<{ order: StoreOrder }>({
    path: `/store/orders/${encodeURIComponent(orderId)}`,
  });

  if (payload === undefined) return undefined;

  const order = payload.order;
  const address = toAddress(order.shipping_address);
  const method = (order.shipping_methods ?? [])[0];

  return {
    id: order.id,
    ...(order.display_id == null ? {} : { displayId: order.display_id }),
    // The same §1 reasoning as `toCartView`: one INR region, and a wrong
    // currency symbol on an order confirmation is a wrong receipt.
    currency: 'INR',
    ...(order.email == null || order.email === '' ? {} : { email: order.email }),
    lines: (order.items ?? []).map(toLine),
    /*
     * An order always has a shipping method — completion requires one — so
     * `toTotals` reports a real delivery figure here rather than the cart's
     * "calculated at checkout". That is the same function behaving correctly
     * for both cases, not a special case.
     */
    totals: toTotals(order),
    ...(address === undefined ? {} : { shippingAddress: address }),
    ...(method?.name == null ? {} : { shippingMethodName: method.name }),
  };
}
