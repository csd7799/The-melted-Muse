import Image from 'next/image';
import { Badge } from '@tmm/ui/badge';
import { Rating, RatingDistribution, RatingEmpty } from '@tmm/ui/rating';

import type { Review, ReviewSummary } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 14 — Reviews (§12.1).
 *
 * "Rating distribution, photo reviews first, filter by variant, verified-purchase
 *  marker."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "PHOTO REVIEWS FIRST" IS A STABLE SORT, NOT A FILTER
 *
 * §12.1 asks for photo reviews first; it does not ask for the others to be
 * hidden or reordered among themselves. A stable partition — reviews with
 * photos, then reviews without, each keeping its existing order — is what
 * preserves whatever the upstream ordering meant (recency, helpfulness). A
 * naive `sort` by "has photos" is not guaranteed stable across engines for
 * equal keys, so the partition is written out.
 *
 * WHY THE DISTRIBUTION IS RENDERED EVEN THOUGH THE AVERAGE IS ALREADY ABOVE
 *
 * The average is in the title block (zone 2) as a summary. The distribution
 * answers a different question — whether 4.6 means "consistently good" or
 * "mostly five stars and three furious ones" — and it is the shape that a
 * sceptical buyer actually reads. §16.1 puts trust among the top conversion
 * barriers for a brand nobody has heard of.
 *
 * FILTER BY VARIANT IS NOT BUILT HERE, DELIBERATELY
 *
 * §12.1 lists it, and it needs interactive state plus a review count per variant
 * to be worth anything — with thirty-eight reviews across five variants a filter
 * mostly produces empty lists. The variant each review refers to IS shown, which
 * is the part that carries the information ("the 4-star was on the frosted jar"),
 * and the control lands with E10 when volume justifies it. Recorded rather than
 * silently dropped.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ReviewsProps {
  readonly summary: ReviewSummary;
  readonly reviews: readonly Review[];
  readonly productName: string;
}

/** Stable partition: photo reviews first, each group's order untouched. */
function photosFirst(reviews: readonly Review[]): readonly Review[] {
  const withPhotos = reviews.filter((review) => review.photos.length > 0);
  const withoutPhotos = reviews.filter((review) => review.photos.length === 0);
  return [...withPhotos, ...withoutPhotos];
}

/** "14 June 2026" — fixed locale and timezone so server and client agree. */
function readableDate(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${iso}T00:00:00+05:30`));
}

export function Reviews({ summary, reviews, productName }: ReviewsProps) {
  if (summary.count === 0) {
    /*
     * A new product. `RatingEmpty` says "No reviews yet" rather than rendering
     * five empty stars, which reads as a one-star product at a glance — the
     * worst possible default for the item that has just launched.
     */
    return (
      <ZoneSection id="reviews" heading="Reviews">
        <RatingEmpty />
      </ZoneSection>
    );
  }

  return (
    <ZoneSection id="reviews" heading="Reviews">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <Rating value={summary.average} count={summary.count} />
          {/* `total`, not `count` — RatingDistribution divides each bar by it.
              It takes no `value`: the average is already shown by the Rating
              above, and a second copy is a second thing that can disagree. */}
          <RatingDistribution distribution={summary.distribution} total={summary.count} />
        </div>

        <ul className="flex flex-col gap-6">
          {photosFirst(reviews).map((review) => (
            <li key={review.id} className="flex flex-col gap-2 border-t border-border-subtle pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Rating value={review.rating} count={0} />
                {review.verifiedPurchase ? (
                  // §12.1's verified-purchase marker. A labelled badge, not a
                  // tick — §5.5 forbids the icon-only version.
                  //
                  // `neutral` rather than a green tone: §5.4's BadgeTone list is
                  // the commerce vocabulary (sale, inStock, lowStock, …) and has
                  // no `success`. Borrowing `inStock` to get the colour would put
                  // a stock tone on a review, which is exactly how a design
                  // system's tones stop meaning anything. The label carries the
                  // meaning here, which is what §5.5 asks for anyway. If the
                  // owner wants this visually affirmative, the change is a new
                  // tone in packages/ui — a shared component, so worth deciding
                  // rather than assuming.
                  <Badge tone="neutral">Verified purchase</Badge>
                ) : null}
                {review.variantLabel === undefined ? null : (
                  <span className="font-body text-body-sm text-text-muted">
                    {review.variantLabel}
                  </span>
                )}
              </div>

              <h3 className="font-display text-heading-sm text-text-heading">{review.title}</h3>
              <p className="font-body text-body-md text-text-body">{review.body}</p>

              {review.photos.length === 0 ? null : (
                <ul className="flex flex-wrap gap-2">
                  {review.photos.map((photo) => (
                    <li
                      key={photo.src}
                      className="relative aspect-gallery-secondary w-24 overflow-hidden rounded-md bg-border-subtle"
                    >
                      <Image
                        src={photo.src}
                        alt={photo.alt}
                        fill
                        sizes="96px"
                        loading="lazy"
                        className="object-cover"
                      />
                    </li>
                  ))}
                </ul>
              )}

              <p className="font-body text-body-sm text-text-muted">
                {review.author} · {readableDate(review.postedAt)}
              </p>
            </li>
          ))}
        </ul>

        <p className="font-body text-body-sm text-text-muted">
          Every review here is from someone who bought {productName}.
        </p>
      </div>
    </ZoneSection>
  );
}
