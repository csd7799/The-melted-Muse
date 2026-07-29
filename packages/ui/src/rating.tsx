/**
 * The Melted Muse — Rating display (§5.4)
 *
 * "Stars, count, and distribution bar. Links to reviews section."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * DISPLAY ONLY, AND THE COUNT IS NOT OPTIONAL
 *
 * This renders a rating; it does not collect one. Submitting a review is a form
 * (§5.4's Form field), not a variant of this.
 *
 * `count` is required because "4.8 stars" without it is the oldest misleading
 * pattern in ecommerce — 4.8 from five reviews and 4.8 from eight hundred are
 * different facts, and §30.4's honesty obligations do not stop at the review
 * widget. A product with no reviews renders `<RatingEmpty>` instead, which says
 * so plainly rather than drawing five hollow stars that read as a zero score.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Stars are drawn from text glyphs rather than an icon set: §29.2's bundle
 * budgets are real, and an icon dependency for two shapes is not worth it. They
 * are `aria-hidden` — the rating is announced as a sentence, because "★★★★☆"
 * read aloud is four words of noise.
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §5.5  Never signal with colour alone
 * @see §33.1 WCAG 2.2 AA
 */

import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

/** The scale every rating in the system uses. */
export const RATING_MAX = 5;

export interface RatingProps {
  /** Mean score, 0–5. Rounded to one decimal for display. */
  readonly value: number;
  /** How many reviews the mean is drawn from. Required — see the header note. */
  readonly count: number;
  /**
   * Optional distribution, five entries, index 0 = one star.
   *
   * §5.4 asks for the bar because a mean hides shape: 4.0 from uniformly good
   * reviews and 4.0 from a mix of fives and ones are different products.
   */
  readonly distribution?: readonly [number, number, number, number, number];
  /** Wraps the summary in a link to the reviews section, per §5.4. */
  readonly href?: string;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/** Round half-up to one decimal, so 4.25 reads as 4.3 rather than 4.2. */
export function roundRating(value: number): number {
  return Math.round(value * 10) / 10;
}

/** How many stars to fill, to the nearest half. */
export function filledStars(value: number): number {
  return Math.round(value * 2) / 2;
}

/**
 * The sentence assistive technology hears.
 *
 * Exported so the wording is testable and consistent everywhere a rating
 * appears — a product card and a product page must not describe the same score
 * differently.
 */
export function ratingLabel(value: number, count: number): string {
  const reviews = count === 1 ? '1 review' : `${count} reviews`;
  return `Rated ${roundRating(value)} out of ${RATING_MAX} from ${reviews}`;
}

const STAR_ROW = cx('inline-flex items-center gap-0.5 text-brand-amber-deep');

/** Compose the wrapper classes. Exported so the mapping is inspectable. */
export function ratingClasses(extra?: string): string {
  return cx('inline-flex flex-col gap-2', extra);
}

function Stars({ value }: { readonly value: number }) {
  const filled = filledStars(value);

  return (
    <span aria-hidden="true" className={STAR_ROW}>
      {Array.from({ length: RATING_MAX }, (_unused, index) => {
        const position = index + 1;
        /* Half stars are drawn as full: a half glyph at body-text size is not
           distinguishable, and the numeral beside it carries the precision. */
        return <span key={position}>{filled >= position - 0.5 ? '★' : '☆'}</span>;
      })}
    </span>
  );
}

export function Rating({ value, count, distribution, href, class: extraClass }: RatingProps) {
  const summary: ReactNode = (
    <span className="inline-flex items-center gap-2">
      <Stars value={value} />
      {/*
        The numeral is rendered as well as the stars — §5.5's "never signal with
        colour alone" extends to shape: a filled star and a hollow one differ by
        a thin outline that does not survive a small screen or low vision.
      */}
      <span className="font-body text-body-sm tabular-nums text-text-body">
        {roundRating(value).toFixed(1)}
      </span>
      <span className="font-body text-body-sm text-text-muted">
        {count === 1 ? '(1 review)' : `(${count} reviews)`}
      </span>
    </span>
  );

  return (
    <div className={ratingClasses(extraClass)}>
      {href === undefined ? (
        <span aria-label={ratingLabel(value, count)}>{summary}</span>
      ) : (
        <a
          href={href}
          aria-label={`${ratingLabel(value, count)}. Read the reviews.`}
          className={cx(
            'rounded-sm underline underline-offset-4',
            'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
            'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
          )}
        >
          {summary}
        </a>
      )}

      {distribution === undefined ? null : (
        <RatingDistribution distribution={distribution} total={count} />
      )}
    </div>
  );
}

/**
 * The distribution bars.
 *
 * A table rather than five divs: it IS tabular data, and the semantics give a
 * screen-reader user row-by-row navigation instead of a run-on sentence.
 */
export function RatingDistribution({
  distribution,
  total,
}: {
  readonly distribution: readonly [number, number, number, number, number];
  readonly total: number;
}) {
  return (
    <table className="w-full border-collapse font-body text-body-sm text-text-muted">
      <caption className="sr-only">Rating distribution</caption>
      <tbody>
        {[...distribution]
          .map((n, index) => ({ stars: index + 1, n }))
          .reverse()
          .map(({ stars, n }) => {
            /* Guard the empty case: a product can have a distribution of zeroes
               the moment before its first review lands. */
            const share = total === 0 ? 0 : Math.round((n / total) * 100);

            return (
              <tr key={stars}>
                <th scope="row" className="py-1 pr-2 text-left font-normal whitespace-nowrap">
                  {stars === 1 ? '1 star' : `${stars} stars`}
                </th>
                <td className="w-full py-1">
                  {/*
                    The bar is decorative; the percentage beside it is the datum.
                    A bar alone would be signalling with shape alone, which fails
                    for the same reason colour alone does (§5.5).
                  */}
                  <span aria-hidden="true" className="block h-2 w-full rounded-full bg-border-subtle">
                    <span
                      className="block h-2 rounded-full bg-brand-amber-deep"
                      style={{ width: `${share}%` }}
                    />
                  </span>
                </td>
                <td className="py-1 pl-2 text-right tabular-nums whitespace-nowrap">{`${share}%`}</td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}

/** Shown where a product has no reviews yet. Says so, rather than drawing zero. */
export function RatingEmpty({ class: extraClass }: { readonly class?: string }) {
  return (
    <span className={cx('font-body text-body-sm text-text-muted', extraClass)}>
      No reviews yet
    </span>
  );
}
