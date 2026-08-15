'use client';

import { useState, useTransition } from 'react';

import { Button } from '@tmm/ui/button';
import { Field } from '@tmm/ui/field';
import { formatMoney, type Currency } from '@tmm/ui/money';

import { OrderPromiseNotice } from '@/components/delivery-promise-notice.tsx';
import {
  getOrderDeliveryPromise,
  type OrderLineRequest,
  type OrderPromiseResult,
} from '@/lib/delivery/get-order-promise.ts';

/**
 * §18.1 — "shipping estimate before checkout. Pincode entry in the cart returns
 * cost and delivery date. **Unexpected shipping cost is the most common
 * abandonment cause.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE BASKET'S DATE, NOT ONE LINE'S — AND THAT IS WHAT CHANGED WITH E6
 *
 * This panel used to call the single-line estimate with `productionLeadDays: 0`
 * and a comment saying so: "the cart's real lead time is the longest across its
 * lines… zero means stocked, packing only, which is optimistic for a basket
 * containing a personalised item."
 *
 * It is optimistic in the worst possible direction. A basket holding a candle
 * and an embroidered teddy arrives on the teddy's date, and a cart that promised
 * the candle's is a customer who finds out at the doorstep. §16.1 names deadline
 * risk the #1 conversion barrier; a promise that is wrong is worse than one that
 * is cautious.
 *
 * `getOrderDeliveryPromise` asks the backend once per distinct lead-time class —
 * which is exactly what §27.4's cache key was shaped for, so a ten-line basket
 * is two or three requests, and mostly cache hits the PDP already warmed — and
 * folds the answers with `computeOrderPromise` from `@tmm/delivery-promise`.
 * The fold is in the domain package, not here: §21.4 requires one implementation
 * of this rule, and "take the maximum date" is exactly the kind that looks too
 * small to test.
 *
 * A CLIENT COMPONENT, AND THE REASON IS THE INTERACTION RATHER THAN THE FETCH
 *
 * The estimate is computed by a server action — the same one the PDP calls, so
 * the shop's clock, the shop's cut-off and the shop's calendar decide the date
 * rather than the customer's device (§36.1). What needs the client is the
 * *result appearing without a navigation*: a customer checking two pincodes
 * should not lose their scroll position twice.
 *
 * `useTransition` rather than a loading boolean of our own: it gives the pending
 * state for free and, more usefully, keeps the previous answer on screen while
 * the next one resolves — so the panel does not flash empty between two
 * estimates.
 *
 * THE WORDING IS SHARED WITH THE PDP (§21.4)
 *
 * `OrderPromiseNotice` lives in `components/` and is the only place a promise
 * becomes sentences. §21.4 requires the date shown on the product page to be the
 * date enforced at checkout; one engine, one endpoint and one surface are what
 * make that structural rather than a matter of discipline.
 *
 * AN UNSERVICEABLE PINCODE IS AN ANSWER, NOT AN ERROR
 *
 * It is styled as information, and it says what to do next. §33.2: state the
 * problem *and* the remedy. A red error box for "we do not deliver there yet"
 * reads as the customer having done something wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart — shipping estimate before checkout
 * @see §12.2 A date, not a duration
 * @see §21.4 One implementation for PDP, cart and checkout
 * @see §33.2 Accessible errors
 */

export interface PincodeEstimateProps {
  readonly initialPincode?: string;
  readonly currency: Currency;
  /**
   * One entry per cart line. The order arrives on the slowest of them, and the
   * panel names which line that is — because "remove the cushion and it comes
   * on Tuesday" is an action, and a date alone is not.
   */
  readonly lines: readonly OrderLineRequest[];
}

export function PincodeEstimate({ initialPincode, currency, lines }: PincodeEstimateProps) {
  const [pincode, setPincode] = useState(initialPincode ?? '');
  const [result, setResult] = useState<OrderPromiseResult | undefined>(undefined);
  const [pending, startTransition] = useTransition();

  return (
    <section
      aria-labelledby="pincode-heading"
      className="rounded-md border border-border-subtle bg-surface-card p-5"
    >
      <h2 id="pincode-heading" className="font-display text-heading-sm text-text-heading">
        When will it arrive?
      </h2>

      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            setResult(await getOrderDeliveryPromise({ pincode, lines }));
          });
        }}
      >
        <div className="min-w-40 flex-1">
          <Field
            id="cart-pincode"
            name="pincode"
            label="Delivery pincode"
            value={pincode}
            onChange={(event) => {
              setPincode(event.target.value);
            }}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            required
          />
        </div>
        <Button type="submit" variant="secondary" loading={pending} loadingLabel="Checking">
          Check
        </Button>
      </form>

      {/*
        A live region, because the answer appears without a navigation and a
        screen-reader user would otherwise have no idea anything happened.
        `polite` rather than `assertive`: this is an answer to a question the
        customer just asked, not an interruption.
      */}
      <div aria-live="polite" className="mt-3 font-body text-body-sm">
        {result === undefined || result.status === 'empty_cart' ? null : result.status ===
          'invalid_pincode' ? (
          <p className="text-state-error">
            That is not a six-digit Indian pincode. Check the digits and try again.
          </p>
        ) : result.status === 'error' ? (
          <p className="text-state-error">
            {result.message} Message us on WhatsApp and we will confirm a date by hand.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <OrderPromiseNotice promise={result.promise} />
            {/*
              §18.1's other half — "returns cost AND delivery date". Shown only
              alongside a real date, because a delivery cost attached to a
              pincode we cannot reach is a number for a service we are not
              offering.
            */}
            {result.promise.serviceable ? (
              <p className="text-text-muted">
                Delivery {formatMoney(0, currency)} on orders over ₹999.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
