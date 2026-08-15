import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MIN_REVIEWS_FOR_DISPLAY, aggregate, aggregateRatingSchema } from './aggregate.ts'
import { MODERATION_STATES, type ModerationState, type Rating } from './types.ts'

function review(
  rating: Rating,
  state: ModerationState = MODERATION_STATES.PUBLISHED,
  lineItem: string | null = 'line_1',
) {
  return { rating, moderation_state: state, order_line_item_id: lineItem }
}

describe('aggregate — only published reviews count', () => {
  it('ignores pending, flagged and rejected rows', () => {
    const aggregated = aggregate([
      review(5),
      review(1, MODERATION_STATES.PENDING),
      review(1, MODERATION_STATES.FLAGGED),
      review(1, MODERATION_STATES.REJECTED),
    ])

    assert.equal(aggregated.count, 1)
  })

  it('withholds the average below the display threshold', () => {
    const aggregated = aggregate([review(5)])

    assert.equal(aggregated.display, false)
    assert.equal(aggregated.average, null)
    assert.equal(aggregated.count, 1, 'the count is still useful and still shown')
  })

  it('reports null rather than zero, so no component renders an empty star row', () => {
    assert.equal(aggregate([]).average, null)
    assert.equal(aggregate([]).count, 0)
  })

  it('publishes the average at the threshold', () => {
    const aggregated = aggregate(Array.from({ length: MIN_REVIEWS_FOR_DISPLAY }, () => review(4)))

    assert.equal(aggregated.display, true)
    assert.equal(aggregated.average, 4)
  })

  it('rounds to one decimal, once', () => {
    const aggregated = aggregate([review(5), review(4), review(4), review(4), review(5)])
    assert.equal(aggregated.average, 4.4)
  })

  it('always returns a full distribution, so a bar chart has no empty case', () => {
    assert.deepEqual(aggregate([]).distribution, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 })
  })

  it('counts the distribution per star', () => {
    const aggregated = aggregate([review(5), review(5), review(3)])
    assert.equal(aggregated.distribution[5], 2)
    assert.equal(aggregated.distribution[3], 1)
  })

  it('reports the verified share, which is §15.2’s actual trust signal', () => {
    const aggregated = aggregate([review(5), review(4, MODERATION_STATES.PUBLISHED, null)])
    assert.equal(aggregated.verified_share, 0.5)
  })

  it('reports a zero verified share for no reviews rather than dividing by zero', () => {
    assert.equal(aggregate([]).verified_share, 0)
  })
})

describe('aggregateRatingSchema — no stars in the SERP on a thin base', () => {
  it('emits nothing below the threshold', () => {
    assert.equal(aggregateRatingSchema(aggregate([review(5)])), null)
  })

  it('emits the fragment above it', () => {
    const aggregated = aggregate(Array.from({ length: 6 }, () => review(5)))

    assert.deepEqual(aggregateRatingSchema(aggregated), {
      '@type': 'AggregateRating',
      ratingValue: 5,
      reviewCount: 6,
    })
  })
})
