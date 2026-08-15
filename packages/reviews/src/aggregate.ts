/**
 * Rating aggregation, and the threshold below which a store should say nothing.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A DISPLAY THRESHOLD IS A TRUST FEATURE, NOT A LIMITATION
 *
 * A product with one five-star review renders as "★★★★★ 5.0" beside a product
 * with forty reviews averaging 4.6, and the first looks better. Every customer
 * knows that is wrong; a store that prints it anyway has told them something
 * about how carefully it presents numbers, on the page where §15.2 is trying to
 * establish exactly the opposite.
 *
 * So below {@link MIN_REVIEWS_FOR_DISPLAY} the aggregate reports
 * `display: false` and the PDP shows the review *count* and the reviews
 * themselves — which are useful — without a star average that implies a
 * precision it does not have. The same threshold is what `@tmm/gift-finder` uses
 * before letting a rating influence a shortlist, and `reviews-parity.test.ts`
 * fails if the two drift apart.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * ONLY PUBLISHED REVIEWS COUNT. A pending or flagged review contributing to a
 * visible average is a moderation queue with a public side effect — the number
 * moves before anybody approved anything.
 */

import { isDisplayable } from './moderation.ts'
import type { ModerationState, Rating } from './types.ts'

/** Below this, no star average is shown. Matches `@tmm/gift-finder`'s boost threshold. */
export const MIN_REVIEWS_FOR_DISPLAY = 5

export type RatingAggregate = {
  readonly count: number
  /**
   * Rounded to one decimal, or `null` below the threshold.
   *
   * `null` rather than `0`: zero is a rating, and a component handed `0` will
   * render an empty five-star row, which reads as "rated badly" rather than "not
   * rated yet".
   */
  readonly average: number | null
  /** Counts per star, 1–5. Always present, so a distribution bar has no empty case. */
  readonly distribution: Readonly<Record<Rating, number>>
  readonly display: boolean
  /** Share of reviews that came through a consumed invite. §15.2's trust set. */
  readonly verified_share: number
}

/**
 * Aggregate a product's reviews.
 *
 * Takes every review and filters here rather than trusting the caller to pass
 * only published ones — the filter is the invariant, and an invariant enforced at
 * the call site is an invariant with as many implementations as call sites.
 */
export function aggregate(
  reviews: readonly {
    readonly rating: Rating
    readonly moderation_state: ModerationState
    readonly order_line_item_id: string | null
  }[],
): RatingAggregate {
  const published = reviews.filter((review) => isDisplayable(review))

  const distribution: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let total = 0
  let verified = 0

  for (const review of published) {
    distribution[review.rating] += 1
    total += review.rating
    if (review.order_line_item_id !== null) verified += 1
  }

  const count = published.length
  const display = count >= MIN_REVIEWS_FOR_DISPLAY

  return {
    count,
    // Rounded once, here. A component that rounds again cannot turn 4.44 into
    // 4.5 by accident, and a search document and a PDP cannot print two
    // different numbers for one product.
    average: display ? Math.round((total / count) * 10) / 10 : null,
    distribution,
    display,
    verified_share: count === 0 ? 0 : verified / count,
  }
}

/**
 * The `Product` schema.org fragment for §25.2's structured data, or `null`.
 *
 * `null` below the threshold, and that is not only consistency: Google's
 * structured-data guidelines treat an `aggregateRating` with a thin review base
 * as a policy problem, and a manual action on rich results is a worse outcome
 * than not having stars in the SERP.
 */
export function aggregateRatingSchema(
  aggregated: RatingAggregate,
): { readonly '@type': 'AggregateRating'; readonly ratingValue: number; readonly reviewCount: number } | null {
  if (!aggregated.display || aggregated.average === null) return null

  return {
    '@type': 'AggregateRating',
    ratingValue: aggregated.average,
    reviewCount: aggregated.count,
  }
}
