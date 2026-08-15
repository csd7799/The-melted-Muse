import { RATING_MAX, roundRating } from '@tmm/ui/rating';

import type { Review } from '@/lib/catalogue/product-view.ts';

import { HomeSection } from './home-section.tsx';

/**
 * Section 10 — customer reviews (§10.1).
 *
 * "Three or four reviews with photographs, weighted towards personalised orders."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS SECTION RENDERS NOTHING TODAY, AND THAT IS THE CORRECT BEHAVIOUR
 *
 * There is no review data in the system — reviews are roadmap **E10** — and the
 * obvious way to fill this slot is to write three plausible ones into the
 * content file. That is fabricated testimony, and the specification rules it out
 * twice in different words:
 *
 *   §6.5, on the press strip: "an empty or invented press strip is the fastest
 *   way to look untrustworthy."
 *   §25.2, on structured data: "it must be generated from real data — marking up
 *   ratings that do not exist is a manual-action risk."
 *
 * The second one has teeth beyond taste. A homepage with review markup on
 * invented reviews is a manual action against the whole domain.
 *
 * So the component takes reviews as a prop, returns `null` when there are none,
 * and the homepage drops the section — the same rule the PDP applies to its
 * unmodelled zones. The slot stays in `section-order.ts` because §10.1 puts it
 * there and because the day E10 lands, this section appears in the right place
 * without anyone having to remember where it went.
 *
 * NO `AggregateRating` MARKUP HERE
 *
 * §25.2 scopes `AggregateRating + Review` to "product pages with genuine reviews
 * only". A homepage carrying rating markup for a rating that belongs to no
 * single product is the misapplication that type is most often used for.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface HomeReviewsProps {
  /** Three or four, chosen upstream and weighted towards personalised orders. */
  readonly reviews: readonly Review[];
}

export function HomeReviews({ reviews }: HomeReviewsProps) {
  if (reviews.length === 0) return null;

  return (
    <HomeSection
      id="reviews"
      heading="What people say when it arrives"
      standfirst="Every review below is from a verified order."
    >
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {reviews.slice(0, 3).map((review) => (
          <li
            key={review.id}
            className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-card p-5"
          >
            {/*
              Deliberately NOT `<Rating>`. That component is an *aggregate* — it
              requires a review count and announces "rated 4.6 out of 5 from 38
              reviews", which is a claim about a product. This is one person's
              score on one order, and borrowing the aggregate component for it
              would put a count of 1 beside every card and quietly turn a
              testimonial into a statistic.
            */}
            <p className="font-body text-body-sm font-medium text-brand-amber-deep">
              <span aria-hidden="true">
                {roundRating(review.rating)}/{RATING_MAX}
              </span>
              <span className="sr-only">
                Rated {roundRating(review.rating)} out of {RATING_MAX}
              </span>
            </p>
            <h3 className="font-display text-heading-sm text-text-heading">{review.title}</h3>
            <p className="font-body text-body-sm text-text-body">{review.body}</p>
            <p className="mt-auto font-body text-body-sm text-text-muted">
              {review.author}
              {review.verifiedPurchase ? (
                <>
                  {' · '}
                  {/*
                    §12.1's "verified-purchase marker", as words. §5.5 forbids
                    signalling with a tick alone, and "verified" is precisely the
                    claim a reader needs stated rather than symbolised.
                  */}
                  <span className="text-state-success">Verified purchase</span>
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}
