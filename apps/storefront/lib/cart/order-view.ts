/**
 * A placed order, as the confirmation page needs it (§18.2, roadmap E7/E8).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A SEPARATE MODEL FROM `CartView`, THOUGH THEY LOOK ALIKE
 *
 * The temptation is to reuse `CartView` — same lines, same totals, one less
 * field. It is the wrong call, and the reason is the difference the two types
 * exist to express: a cart is mutable and provisional, an order is neither.
 *
 * Sharing the type would put `id`, `lines` and `totals` behind one name that
 * sometimes means "what you might buy" and sometimes "what you bought", and the
 * first component to take a `CartView` and offer a Remove button on an order
 * would compile perfectly. §14.3's snapshot-on-order immutability is the same
 * principle one layer down.
 *
 * `displayId` IS WHAT THE CUSTOMER IS GIVEN
 *
 * Medusa keeps two identifiers: `id` (`order_01J...`, the primary key) and
 * `display_id` (a small incrementing integer). The URL uses the first because it
 * is unguessable; the page shows the second because "#1043" is what a customer
 * can read out over the phone. Showing the primary key instead is a support call
 * where someone spells a ULID one character at a time.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { Currency } from '@tmm/ui/money';

import type { AddressView, CartLineView, CartTotalsView } from './cart-view.ts';

export interface OrderView {
  readonly id: string;
  /** The human-facing number. Absent only on an order Medusa has not numbered. */
  readonly displayId?: number;
  readonly currency: Currency;
  readonly email?: string;
  readonly lines: readonly CartLineView[];
  readonly totals: CartTotalsView;
  readonly shippingAddress?: AddressView;
  /** The chosen method's name — "Standard delivery" — for the confirmation. */
  readonly shippingMethodName?: string;
}
