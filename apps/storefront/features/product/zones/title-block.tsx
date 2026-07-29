import { Price } from '@tmm/ui/price';
import { Rating } from '@tmm/ui/rating';

import type { Currency } from '@tmm/ui/money';
import type { ReviewSummary } from '@/lib/catalogue/product-view.ts';

/**
 * Zone 2 — Title block (§12.1).
 *
 * "Product name, star rating with review count, price with any compare-at price,
 *  tax-inclusive note."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PAGE'S ONLY `<h1>` LIVES HERE
 *
 * Not in the gallery above it, which comes first visually but is not what the
 * page is about; and not in a header component, which would make every PDP's
 * `<h1>` the site name. §33.1's outline and §25.2's structured data both read
 * this heading, and §24's canonical title is derived from the same string.
 *
 * This zone therefore does NOT use `ZoneSection`: that wrapper exists to give a
 * zone an `<h2>` under the page heading, and the page heading cannot be under
 * itself.
 *
 * THE TAX NOTE IS NOT DECORATION
 *
 * §26.2 requires the displayed price to be what the customer pays. India is a
 * tax-inclusive market and a "+ GST" surprise at checkout is both a conversion
 * problem and, under the §30.4 consumer rules, a compliance one. `Price` takes
 * the note as a prop so it renders adjacent to the number rather than as a
 * footnote somewhere below the fold.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface TitleBlockProps {
  readonly name: string;
  readonly amountMinor: number;
  readonly compareAtMinor?: number;
  readonly currency: Currency;
  readonly reviewSummary: ReviewSummary;
}

export function TitleBlock({
  name,
  amountMinor,
  compareAtMinor,
  currency,
  reviewSummary,
}: TitleBlockProps) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="font-display text-heading-lg text-text-heading">{name}</h1>

      {/*
        Links to the reviews zone rather than opening anything. §12.1 places
        reviews far down the page; a rating that is not clickable makes the
        reader scroll past eight zones to find what it refers to.

        `RatingEmpty` is the zero-review case and lives in `Rating` itself, so a
        new product shows "No reviews yet" rather than five empty stars, which
        reads as a one-star product at a glance.
      */}
      <Rating
        value={reviewSummary.average}
        count={reviewSummary.count}
        href="#reviews"
      />

      <Price
        amountMinor={amountMinor}
        currency={currency}
        size="lg"
        {...(compareAtMinor === undefined ? {} : { compareAtMinor })}
        taxNote="Inclusive of all taxes"
      />
    </div>
  );
}
