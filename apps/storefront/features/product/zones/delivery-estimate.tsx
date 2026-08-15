'use client';

import { Button } from '@tmm/ui/button';
import { Field } from '@tmm/ui/field';
import { useState } from 'react';

import { DeliveryPromiseNotice } from '@/components/delivery-promise-notice.tsx';
import { getDeliveryPromise, type PromiseResult } from '@/lib/delivery/get-promise.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 5 — Delivery estimate (§12.1).
 *
 * "A real date range computed from pincode, stock status, and personalisation
 *  lead time. Not '3–5 days'."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ZONE RENDERS BEFORE A PINCODE IS ENTERED, AND THAT IS THE POINT
 *
 * The empty state is not a placeholder waiting for input — it is the zone doing
 * its job. §16.1 names deadline risk as the #1 conversion barrier, so the page
 * has to raise the question ("when will this arrive?") even from a customer who
 * would not have thought to ask, and be visibly ready to answer it.
 *
 * The heading is therefore a question, and the field is visible rather than
 * behind a "check delivery" disclosure.
 *
 * NO DATE IS SHOWN THAT WE CANNOT STAND BEHIND
 *
 * There is deliberately no default estimate for an unknown pincode. A national
 * average would be a date a customer plans a birthday around, and the whole
 * reason §12.2 demands a date rather than a duration is that a date is a promise.
 * An unserviceable pincode says so plainly (§33.2 — state the problem and the
 * remedy), rather than degrading to a vaguer version of a promise.
 *
 * WHAT CHANGED WHEN E6's DATA LANDED
 *
 * This zone used to be handed `productionLeadDays` and `proofTurnaroundDays` and
 * a server action computed the date from constants in the storefront. It is
 * handed a **variant id** now, and the backend decides: the date turns on
 * whether that variant is in stock — packed and dispatched — or made to order
 * and scheduled against `production_capacity` (§21.4). A product-level lead time
 * cannot tell those apart, and the version that tried showed a stocked candle
 * the made-to-order date.
 *
 * The sentences moved to `components/delivery-promise-notice.tsx` so the cart
 * and checkout say exactly what this says (§21.4, §4.1).
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface DeliveryEstimateProps {
  /**
   * The engine's variant id. Absent only when the payload carried no variants —
   * in which case the zone says it cannot answer rather than asking about a
   * variant that does not exist.
   */
  readonly variantId?: string;
  /** Whether this line will carry a design — it adds the proof-turnaround allowance. */
  readonly personalised: boolean;
}

export function DeliveryEstimate({ variantId, personalised }: DeliveryEstimateProps) {
  const [pincode, setPincode] = useState('');
  const [result, setResult] = useState<PromiseResult | undefined>(undefined);
  const [pending, setPending] = useState(false);

  async function check(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (variantId === undefined) return;

    setPending(true);
    try {
      setResult(await getDeliveryPromise({ pincode, variantId, personalised }));
    } finally {
      setPending(false);
    }
  }

  if (variantId === undefined) {
    /*
     * Rendered rather than omitted. §12.1 puts this zone in a fixed order and
     * `zone-order.ts` asserts it; dropping the section would move every zone
     * below it and hide the fact that something is wrong with the payload.
     */
    return (
      <ZoneSection id="delivery-estimate" heading="When will it arrive?">
        <p className="font-body text-body-md text-text-body">
          We cannot work out a date for this item right now. Message us and we will confirm one.
        </p>
      </ZoneSection>
    );
  }

  return (
    <ZoneSection id="delivery-estimate" heading="When will it arrive?">
      <form onSubmit={check} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field
            id="delivery-pincode"
            label="Delivery pincode"
            helper="Six digits — we will give you a date, not a range."
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pincode}
            onChange={(event) => setPincode(event.target.value)}
            class="grow"
            {...(result?.status === 'invalid_pincode'
              ? { error: 'Enter a 6-digit pincode, for example 411001.' }
              : {})}
          />
          <Button type="submit" variant="secondary" loading={pending} loadingLabel="Checking">
            Check
          </Button>
        </div>

        {/*
          `aria-live` because the answer replaces itself in place. Without it a
          screen-reader user submits the form and is told nothing happened.
          `polite` rather than `assertive`: this is an answer to a question they
          asked, not an interruption.
        */}
        <div aria-live="polite" className="font-body text-body-md">
          {result === undefined || result.status === 'invalid_pincode' ? null : result.status ===
            'error' ? (
            <p className="text-text-body">{result.message}</p>
          ) : (
            <DeliveryPromiseNotice promise={result.promise} />
          )}
        </div>
      </form>
    </ZoneSection>
  );
}
