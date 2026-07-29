'use client';

import { Button } from '@tmm/ui/button';
import { Field } from '@tmm/ui/field';
import { useState } from 'react';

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
 * WHY THE COMPUTATION IS A SERVER ACTION
 *
 * `@tmm/delivery-promise` takes no clock; it is handed the shop-local date. That
 * date has to be the shop's, not the browser's — §36.1's cut-off is the
 * mechanism, and a customer in London would otherwise compute yesterday's.
 * `lib/delivery/get-promise.ts` stamps it server-side.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface DeliveryEstimateProps {
  /** Working days of production. 0 for a stocked item that only needs packing. */
  readonly productionLeadDays: number;
  /** Calendar days for proof approval. 0 when the product is not personalised. */
  readonly proofTurnaroundDays: number;
}

/** Render an ISO date the way a customer reads one: "Tuesday, 4 August". */
function readableDate(iso: string): string {
  // `en-IN` with an explicit timezone so server and client agree — a locale
  // difference here is a hydration mismatch on the one string that matters.
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${iso}T00:00:00+05:30`));
}

export function DeliveryEstimate({
  productionLeadDays,
  proofTurnaroundDays,
}: DeliveryEstimateProps) {
  const [pincode, setPincode] = useState('');
  const [result, setResult] = useState<PromiseResult | undefined>(undefined);
  const [pending, setPending] = useState(false);

  async function check(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    try {
      setResult(await getDeliveryPromise({ pincode, productionLeadDays, proofTurnaroundDays }));
    } finally {
      setPending(false);
    }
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
          ) : result.promise.serviceable ? (
            <p className="text-text-body">
              Arrives{' '}
              <strong className="text-text-heading">
                {readableDate(result.promise.promisedDate)}
              </strong>
              {result.promise.basis.missesFestiveDate === undefined ? null : (
                /* §38.2 — say plainly that it misses the date they are buying
                   for. A promise that quietly lands after Diwali is the single
                   worst output this engine can produce. */
                <span className="block text-text-body">
                  That is after {result.promise.basis.missesFestiveDate.name}. If you need it
                  sooner, message us and we will tell you what is possible.
                </span>
              )}
              {result.promise.codAvailable ? null : (
                <span className="block text-body-sm text-text-muted">
                  Cash on delivery is not available for this pincode.
                </span>
              )}
            </p>
          ) : (
            <p className="text-text-body">
              {result.promise.reason === 'pincode_not_serviceable'
                ? 'Our courier does not reach this pincode yet. Message us and we will find a way to get it to you.'
                : 'We are fully booked beyond our scheduling window for this item. Message us and we will work something out.'}
            </p>
          )}
        </div>
      </form>
    </ZoneSection>
  );
}
