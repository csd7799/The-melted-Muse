import { buttonClasses } from '@tmm/ui/button';
import { formatMoney } from '@tmm/ui/money';

import type { Currency } from '@tmm/ui/money';
import type { PersonalisationOffer } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 4 — Personalisation entry (§12.1).
 *
 * "A clearly marked entry into the personalisation studio (§14), with a price
 *  delta shown before the customer commits."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A LINK, NOT A BUTTON — AND THE STUDIO IS NOT IMPORTED HERE
 *
 * `buttonClasses` on an `<a>` rather than a `<Button>`, because this navigates.
 * A `<button>` that pushes a route is unopenable in a new tab, invisible to a
 * middle click, and announced as a button when it behaves as a link.
 *
 * The more important half is what is absent: this file imports nothing from the
 * studio. E4.9 and risk R8 are both "the studio entered the PDP bundle" — the
 * studio is the heaviest thing in the application (canvas, fonts, image
 * pipeline) and §29.2's PDP budget cannot absorb it. A plain `href` to a
 * separate route is what keeps them apart, and it does so structurally rather
 * than by a bundler configuration someone can later relax.
 *
 * THE DELTA IS SHOWN BEFORE THE CUSTOMER COMMITS, NOT AFTER
 *
 * §12.1 is explicit about it and §6.1 forbids the alternative — a price that
 * grows after the customer has invested effort in a design is the "manufactured
 * urgency" pattern wearing a different hat. It is stated as "+ ₹149", adjacent
 * to the entry point, before a click.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface PersonalisationEntryProps {
  readonly offer: PersonalisationOffer;
  readonly currency: Currency;
  readonly productName: string;
}

export function PersonalisationEntry({
  offer,
  currency,
  productName,
}: PersonalisationEntryProps) {
  return (
    <ZoneSection id="personalisation-entry" heading="Make it personal">
      <div className="flex flex-col gap-3 rounded-md bg-surface-card p-4 shadow-rest">
        <p className="font-body text-body-md text-text-body">{offer.summary}</p>

        {/*
          The cost sentence appears only when both figures are known.

          The lead time sits beside the price because they are one decision:
          §12.2's promise is a date, and personalisation is the input that moves
          it most — a customer who learns about three extra days at checkout has
          been told too late to choose differently.

          When either is unknown the sentence is replaced rather than rendered
          with a zero in it. "Adds ₹0 and 0 working days" reads as a promise of
          free, instant personalisation; it is wrong on both counts, and the
          customer finds out in the studio. §6.1 forbids manufactured urgency and
          fake scarcity, and a manufactured *saving* is the same failure pointed
          the other way.
        */}
        <p className="font-body text-body-sm text-text-muted">
          {offer.priceDeltaMinor !== undefined && offer.leadTimeDays !== undefined ? (
            <>
              Adds {formatMoney(offer.priceDeltaMinor, currency)} and {offer.leadTimeDays} working
              days. You approve a proof before we make anything.
            </>
          ) : (
            <>
              The price and the delivery date are both shown before you commit. You approve a
              proof before we make anything.
            </>
          )}
        </p>

        <a
          href={offer.href}
          className={buttonClasses('secondary', 'md', 'self-start')}
        >
          Personalise this {productName.toLowerCase().includes('candle') ? 'candle' : 'gift'}
        </a>
      </div>
    </ZoneSection>
  );
}
