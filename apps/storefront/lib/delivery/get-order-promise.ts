'use server';

import { computeOrderPromise, type OrderLinePromise, type OrderPromise } from '@tmm/delivery-promise';

import { getDeliveryPromise } from './get-promise.ts';

/**
 * The **order's** delivery promise, for §18.1's cart and §18.2's checkout.
 *
 * E6 requires the promise to be "surfaced on PDP, cart, and checkout". A cart is
 * not one line: it is a candle that ships tomorrow beside an embroidered cushion
 * that needs a proof approved and four working days of stitching. The order
 * arrives on the slowest of them.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE FOLD IS NOT DONE HERE — IT IS DONE IN THE DOMAIN PACKAGE
 *
 * `computeOrderPromise` in `@tmm/delivery-promise` decides which date wins,
 * whether COD survives, and which festival the order misses. It is pure and
 * covered. This file only fetches and hands it the lines.
 *
 * The alternative — a `Math.max` over dates written inline in a cart component —
 * is a second implementation of the rule §21.4 requires to have exactly one, and
 * it is the kind that looks too small to test.
 *
 * ONE REQUEST PER LEAD-TIME CLASS, NOT PER LINE
 *
 * §27.4 keys the backend's cache by pincode + lead-time class precisely because
 * every product sharing a class produces the same date for a pincode. A ten-line
 * cart usually holds two or three classes, so it is two or three requests — and
 * they are the *same* requests the PDP already warmed, so they mostly hit.
 *
 * Deduplication is on `(variant_id, personalised)` rather than on the class
 * itself, because the storefront does not know a variant's lead time — the
 * backend derives it from stock state. Two lines of the same variant are one
 * request either way, which is the common case a cart actually produces
 * (a candle and the same candle personalised are two variants, and correctly two).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart — "pincode estimate in cart"
 * @see §18.2 Checkout — single scrollable page, one delivery date
 * @see §21.4 The PDP's date is the date enforced at checkout
 */

export interface OrderLineRequest {
  /** The caller's own identifier — a cart line id. Returned untouched. */
  readonly lineId: string;
  /** Shown beside the date, so the cart can name the line that sets it. */
  readonly label: string;
  readonly variantId: string;
  readonly personalised?: boolean;
}

export type OrderPromiseResult =
  | { readonly status: 'ok'; readonly promise: OrderPromise }
  | { readonly status: 'invalid_pincode' }
  | { readonly status: 'empty_cart' }
  | { readonly status: 'error'; readonly message: string };

const UNAVAILABLE = 'We could not work out a date for this order. Message us and we will confirm one.';

export async function getOrderDeliveryPromise(request: {
  readonly pincode: string;
  readonly lines: readonly OrderLineRequest[];
}): Promise<OrderPromiseResult> {
  if (request.lines.length === 0) {
    // An empty cart has no delivery date, and inventing one would put a promise
    // on a page with nothing to promise. The domain package throws on this; the
    // storefront turns it into a state the cart can render.
    return { status: 'empty_cart' };
  }

  /* Distinct (variant, personalised) pairs — see the header note on why. */
  const distinct = new Map<string, { variantId: string; personalised: boolean }>();
  for (const line of request.lines) {
    const personalised = line.personalised === true;
    distinct.set(`${line.variantId}|${String(personalised)}`, {
      variantId: line.variantId,
      personalised,
    });
  }

  const fetched = await Promise.all(
    [...distinct.entries()].map(async ([key, ask]) => {
      const result = await getDeliveryPromise({
        pincode: request.pincode,
        variantId: ask.variantId,
        personalised: ask.personalised,
      });
      return [key, result] as const;
    }),
  );

  const byKey = new Map(fetched);

  /*
   * One bad answer fails the whole thing rather than being folded in as a
   * pessimistic line.
   *
   * A line whose estimate errored has no date, and treating "we could not ask"
   * as "it will be late" would quietly turn an outage into a slipped promise on
   * every basket containing that item. `invalid_pincode` is reported as such
   * because it is the customer's to fix; anything else is ours.
   */
  for (const result of byKey.values()) {
    if (result.status === 'invalid_pincode') return { status: 'invalid_pincode' };
    if (result.status === 'error') return { status: 'error', message: result.message };
  }

  const lines: OrderLinePromise[] = [];

  for (const line of request.lines) {
    const key = `${line.variantId}|${String(line.personalised === true)}`;
    const result = byKey.get(key);

    // Unreachable: every key was populated above. Guarded rather than asserted,
    // because the alternative is a crash on the cart page for a mistake in the
    // deduplication above, and this is the safe direction to be wrong in.
    if (result === undefined || result.status !== 'ok') {
      return { status: 'error', message: UNAVAILABLE };
    }

    lines.push({ lineId: line.lineId, label: line.label, promise: result.promise });
  }

  return { status: 'ok', promise: computeOrderPromise(lines) };
}
