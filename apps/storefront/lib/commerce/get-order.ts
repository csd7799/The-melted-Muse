import { cookies } from 'next/headers';

import type { Currency } from '@tmm/ui/money';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';

import { readStaticOrder } from './static-cart.ts';

/**
 * The order confirmation's data source (§9.2, §18.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CONFIRMATION IS READ WITHOUT A LOGIN, AND THAT IS A SECURITY DECISION
 *
 * §18.2 makes guest checkout mandatory, so the customer who reaches this page
 * has no account. The order id in the URL is therefore the only thing standing
 * between an anonymous request and someone else's order — and an id alone is a
 * guessable secret.
 *
 * So the read is scoped by a short-lived cookie the backend sets at checkout:
 * the confirmation is readable by the browser that placed the order, for as long
 * as that session lasts. A link forwarded to a colleague opens the sign-in
 * prompt rather than the order. That is the same reasoning D6 applies to proof
 * approval — "signed, single-purpose, expiring tokens, one order, one action" —
 * and the same reason `/order/[id]` is `noindex` and blocked in robots.txt.
 *
 * The email confirmation carries a signed link rather than a bare URL for the
 * same reason. That link is E7's to mint.
 *
 * WHAT EXISTS TODAY: nothing sets the cookie, because checkout is E7. So this
 * returns `undefined` and the page renders its "we cannot find that order"
 * state — which is the correct answer to a request for an order that was never
 * placed, and which is also exactly what someone probing ids should see.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Guest checkout
 * @see §25.1 robots.txt blocks this page
 * @see DECISIONS.md D6 — no session on a link
 */

/** Set by the backend at checkout. HttpOnly; the storefront only reads it. */
export const ORDER_SESSION_COOKIE = '_tmm_order_session';

export interface OrderLineView {
  readonly id: string;
  readonly name: string;
  readonly variantLabel?: string;
  readonly quantity: number;
  readonly amountMinor: number;
  readonly personalisationSummary?: string;
  /** §43.3's lifecycle state for this line, in the customer's words. */
  readonly requiresProof: boolean;
}

export interface OrderView {
  readonly id: string;
  /** The human order number, which is what a customer quotes in a message. */
  readonly displayNumber: string;
  readonly placedAt: string;
  readonly email: string;
  readonly currency: Currency;
  readonly lines: readonly OrderLineView[];
  readonly subtotalMinor: number;
  readonly personalisationMinor: number;
  readonly shippingMinor: number;
  readonly taxMinor: number;
  readonly totalMinor: number;
  readonly paymentMethod: string;
  /** §12.2 — a date, not a duration. */
  readonly promisedDate?: string;
  readonly shipTo: readonly string[];
  /** §9.2 — "tracking link". Absent until the parcel is handed over. */
  readonly trackingUrl?: string;
  readonly hideInvoice: boolean;
}

function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

export async function getOrder(id: string): Promise<OrderView | undefined> {
  if (staticCatalogueEnabled()) {
    return readStaticOrder(id);
  }

  const store = await cookies();
  const session = store.get(ORDER_SESSION_COOKIE)?.value;

  // No session, no order. Not an error — the page says so plainly and offers
  // the two ways back in (the email, or a message to us).
  if (session === undefined || session === '') return undefined;

  const { url, key } = backend();
  const headers: Record<string, string> = { cookie: `${ORDER_SESSION_COOKIE}=${session}` };
  if (key !== undefined) headers['x-publishable-api-key'] = key;

  const response = await fetch(`${url}/store/orders/${encodeURIComponent(id)}`, {
    headers,
    cache: 'no-store',
  });

  /*
   * 403 is folded into 404 on purpose. Distinguishing "this order exists but is
   * not yours" from "no such order" tells someone walking the id space which
   * ids are real, which is the enumeration §30.1 is about.
   */
  if (response.status === 404 || response.status === 403) return undefined;

  if (!response.ok) {
    throw new Error(`Order request failed: ${String(response.status)} ${response.statusText}`);
  }

  return (await response.json()) as OrderView;
}
