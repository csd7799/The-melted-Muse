/**
 * The Melted Muse — review display threshold ↔ gift finder rating boost
 *
 * Two packages hold an opinion about how many reviews make a rating trustworthy:
 * this one refuses to show a star average below `MIN_REVIEWS_FOR_DISPLAY`, and
 * `@tmm/gift-finder` refuses to let a rating influence a shortlist below
 * `MIN_REVIEWS_FOR_RATING_BOOST`.
 *
 * If they drift apart the result is a shortlist that ranks a product upward for a
 * rating the PDP then declines to print. The customer clicks through from
 * "Rated 4.9 by buyers" and finds a page with no rating on it — which reads as a
 * bug in the shop rather than as two constants disagreeing.
 *
 * Imported from source by relative path, exactly as
 * `packages/rbac/src/lifecycle-parity.test.ts` does, so neither package acquires
 * a runtime dependency on the other.
 *
 * Run:
 *   node --test --experimental-strip-types packages/reviews/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MIN_REVIEWS_FOR_RATING_BOOST } from '../../gift-finder/src/shortlist.ts'
import { MIN_REVIEWS_FOR_DISPLAY } from './aggregate.ts'

describe('the two review thresholds agree', () => {
  it('so a shortlist never cites a rating the PDP will not print', () => {
    assert.equal(
      MIN_REVIEWS_FOR_DISPLAY,
      MIN_REVIEWS_FOR_RATING_BOOST,
      'packages/reviews/src/aggregate.ts and packages/gift-finder/src/shortlist.ts must agree ' +
        'on how many reviews make a rating trustworthy.',
    )
  })
})
