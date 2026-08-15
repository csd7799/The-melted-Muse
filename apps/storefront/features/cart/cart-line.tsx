import Image from 'next/image';

import { Badge } from '@tmm/ui/badge';
import { ImageSlot } from '@tmm/ui/image-slot';
import { formatMoney, type Currency } from '@tmm/ui/money';
import { Price } from '@tmm/ui/price';

import type { CartLine as CartLineData } from '@/lib/commerce/cart-view.ts';

/**
 * One cart line (§18.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §18.1's FIRST REQUIREMENT, IN FULL
 *
 * "Personalisation visible on the line. Each custom line shows its **preview
 * thumbnail** and a **summary of the personalisation**, with an **edit link that
 * returns to the studio with the design loaded**."
 *
 * All three, and the third is the one most often missing. A cart that shows what
 * was configured and offers no way to change it forces the customer to remove
 * the line and start again — on the one item in the basket that took them five
 * minutes to make. The edit link carries the design id, so the studio opens on
 * their work rather than on a blank template (E4.7).
 *
 * THE PERSONALISATION PRICE IS SHOWN ON THE LINE, NOT ONLY IN THE SUMMARY
 *
 * §18.2 requires it itemised in the order summary; showing it here as well is
 * what makes the summary reconcilable. A customer comparing a ₹1,448 line
 * against the ₹1,299 they remember from the PDP needs the ₹149 to be visible at
 * the point of confusion, not four rows further down.
 *
 * A LINE WITH AN UNSCANNED ASSET SAYS SO
 *
 * §14.4's pipeline may still be running when the customer reaches the cart, and
 * §5.2's rule is that an asset may not attach to a cart until `clean`. Saying
 * nothing here produces a checkout that refuses with no explanation the customer
 * can act on — §33.2: state the problem *and* the remedy.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart
 * @see §14.4 The upload pipeline
 * @see §33.2 Accessible errors — problem and remedy
 */

export interface CartLineProps {
  readonly line: CartLineData;
  readonly currency: Currency;
  /**
   * The quantity control. Passed in rather than rendered here so this stays a
   * server component: the stepper is the only interactive part of a line, and
   * §29.2's budgets are not spent shipping a whole line to the client to get it.
   */
  readonly quantityControl: React.ReactNode;
  readonly removeControl: React.ReactNode;
}

export function CartLine({ line, currency, quantityControl, removeControl }: CartLineProps) {
  const personalisation = line.personalisation;
  const lineTotalMinor =
    (line.unitPriceMinor + (personalisation?.priceMinor ?? 0)) * line.quantity;

  return (
    <li className="flex gap-4 border-b border-border-subtle py-6 last:border-b-0">
      <div className="w-24 shrink-0 sm:w-32">
        <ImageSlot ratio="productCard" radius="md">
          {line.image === undefined ? null : (
            <Image
              src={line.image.src}
              alt={line.image.alt}
              fill
              sizes="128px"
              loading="lazy"
              className="object-cover"
            />
          )}
        </ImageSlot>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <h3 className="font-display text-heading-sm text-text-heading">
            <a
              href={line.href}
              className="rounded-md outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
            >
              {line.name}
            </a>
          </h3>
          <p className="font-body text-body-md font-medium text-text-heading">
            {formatMoney(lineTotalMinor, currency)}
          </p>
        </div>

        {line.variantLabel === undefined ? null : (
          <p className="font-body text-body-sm text-text-muted">{line.variantLabel}</p>
        )}

        {/*
          The unit price is shown only when the quantity is more than one.
          "₹1,448 · ₹1,448 each" is noise; "₹2,896 · ₹1,448 each" is the
          arithmetic the customer is checking.
        */}
        {line.quantity > 1 ? (
          <p className="font-body text-body-sm text-text-muted">
            {formatMoney(line.unitPriceMinor + (personalisation?.priceMinor ?? 0), currency)} each
          </p>
        ) : null}

        {personalisation === undefined ? null : (
          <div className="mt-1 flex gap-3 rounded-md bg-border-subtle p-3">
            {personalisation.preview === undefined ? null : (
              <div className="w-14 shrink-0">
                <ImageSlot ratio="gallerySecondary" radius="sm">
                  <Image
                    src={personalisation.preview.src}
                    alt={personalisation.preview.alt}
                    fill
                    sizes="56px"
                    loading="lazy"
                    className="object-cover"
                  />
                </ImageSlot>
              </div>
            )}

            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-body text-body-sm text-text-body">
                <span className="font-medium text-text-heading">Personalised: </span>
                {personalisation.summary}
              </p>

              {personalisation.priceMinor > 0 ? (
                <p className="font-body text-body-sm text-text-muted">
                  Personalisation {formatMoney(personalisation.priceMinor, currency)}
                </p>
              ) : null}

              {/*
                §14.4 — an asset still being checked, said plainly. `pending` is
                not an error and is not styled as one; `infected` is, and it
                names the remedy rather than only the refusal.
              */}
              {personalisation.assetStatus === 'pending' ? (
                <Badge tone="madeToOrder">Checking your upload — usually under a minute</Badge>
              ) : null}
              {personalisation.assetStatus === 'infected' ? (
                <p className="font-body text-body-sm text-state-error">
                  We could not accept this file. Open the studio and upload a different image to
                  continue.
                </p>
              ) : null}

              <a
                href={personalisation.editHref}
                className={
                  'inline-flex min-h-[var(--tmm-target-minimum)] items-center self-start rounded-md ' +
                  'font-body text-body-sm text-text-heading underline underline-offset-4 ' +
                  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep'
                }
              >
                Edit personalisation
                <span className="sr-only"> for {line.name}</span>
              </a>
            </div>
          </div>
        )}

        {/*
          §12.2 — "a date, not a duration", carried down from the PDP so the
          promise the customer bought on is the promise the cart repeats.
        */}
        {line.promisedDate === undefined ? null : (
          <p className="font-body text-body-sm text-text-muted">
            Arrives by <strong className="text-text-body">{line.promisedDate}</strong>
          </p>
        )}

        {line.compareAtMinor !== undefined && line.compareAtMinor > line.unitPriceMinor ? (
          <Price
            amountMinor={line.unitPriceMinor}
            compareAtMinor={line.compareAtMinor}
            currency={currency}
            size="sm"
          />
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-4">
          {quantityControl}
          {removeControl}
        </div>
      </div>
    </li>
  );
}
