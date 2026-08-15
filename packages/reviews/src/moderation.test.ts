import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  assertRating,
  assertTransition,
  canTransition,
  displayablePhotos,
  isDisplayable,
  screen,
  type ReviewSubmission,
} from './moderation.ts'
import { FLAG_REASONS, MODERATION_STATES, ReviewInputError } from './types.ts'

function submission(overrides: Partial<ReviewSubmission> = {}): ReviewSubmission {
  return {
    rating: 4,
    title: 'Lovely',
    body: 'Burned evenly for about forty hours and the amber came through clearly.',
    photo_keys: [],
    photo_consent: false,
    author_display_name: 'Anaya S.',
    order_line_item_id: 'line_1',
    ...overrides,
  }
}

describe('screen — a flagger, never a judge', () => {
  it('never publishes anything automatically', () => {
    const states = [
      screen(submission()).state,
      screen(submission({ body: 'no' })).state,
    ]

    assert.ok(!states.includes(MODERATION_STATES.PUBLISHED as never))
  })

  it('leaves a clean submission pending, with no flags', () => {
    assert.deepEqual(screen(submission()), {
      state: MODERATION_STATES.PENDING,
      flags: [],
    })
  })

  it('flags a phone number rather than leaving it on a public page', () => {
    const result = screen(submission({ body: 'Great candle, call me on 9876543210 for details.' }))
    assert.ok(result.flags.includes(FLAG_REASONS.CONTACT_DETAILS))
  })

  it('flags an email address', () => {
    const result = screen(submission({ body: 'Write to me at anaya@example.com about wholesale.' }))
    assert.ok(result.flags.includes(FLAG_REASONS.CONTACT_DETAILS))
  })

  it('flags an external link — the competitor-paste case', () => {
    const result = screen(submission({ body: 'Cheaper at www.elsewhere.com honestly, look there.' }))
    assert.ok(result.flags.includes(FLAG_REASONS.EXTERNAL_LINK))
  })

  it('flags markup, because a customer who typed a script tag is not confused', () => {
    const result = screen(submission({ body: 'Nice <script>alert(1)</script> candle indeed here.' }))
    assert.ok(result.flags.includes(FLAG_REASONS.MARKUP))
  })

  it('flags a body too short to carry information', () => {
    assert.ok(screen(submission({ body: 'good' })).flags.includes(FLAG_REASONS.TOO_SHORT))
  })

  it('does not flag ordinary strong language — there is no word list', () => {
    const result = screen(submission({ body: 'This candle is bloody lovely, genuinely superb.' }))
    assert.deepEqual(result.flags, [])
  })

  it('flags a photo attached without its own permission (§30.3)', () => {
    const result = screen(
      submission({ photo_keys: ['reviews/abc.jpg'], photo_consent: false }),
    )
    assert.ok(result.flags.includes(FLAG_REASONS.PHOTO_WITHOUT_CONSENT))
  })

  it('does not flag a photo that carries consent', () => {
    const result = screen(submission({ photo_keys: ['reviews/abc.jpg'], photo_consent: true }))
    assert.deepEqual(result.flags, [])
  })

  it('flags a five-star review with no purchase behind it', () => {
    const result = screen(submission({ rating: 5, order_line_item_id: null }))
    assert.ok(result.flags.includes(FLAG_REASONS.UNVERIFIED_CLAIM))
  })

  it('does not flag a verified five-star review', () => {
    assert.deepEqual(screen(submission({ rating: 5 })).flags, [])
  })
})

describe('assertRating', () => {
  it('accepts 1 through 5', () => {
    for (const value of [1, 2, 3, 4, 5]) assert.equal(assertRating(value), value)
  })

  it('refuses a half-star, a zero and a six', () => {
    for (const value of [0, 6, 4.5, -1]) {
      assert.throws(() => assertRating(value), ReviewInputError)
    }
  })
})

describe('the moderation state machine', () => {
  it('lets a moderator publish or reject from either undecided state', () => {
    assert.ok(canTransition(MODERATION_STATES.PENDING, MODERATION_STATES.PUBLISHED))
    assert.ok(canTransition(MODERATION_STATES.FLAGGED, MODERATION_STATES.REJECTED))
  })

  it('lets a published review be taken down', () => {
    assert.ok(canTransition(MODERATION_STATES.PUBLISHED, MODERATION_STATES.REJECTED))
  })

  it('lets a rejection be undone, but not returned to undecided', () => {
    assert.ok(canTransition(MODERATION_STATES.REJECTED, MODERATION_STATES.PUBLISHED))
    assert.ok(!canTransition(MODERATION_STATES.REJECTED, MODERATION_STATES.PENDING))
    assert.ok(!canTransition(MODERATION_STATES.PUBLISHED, MODERATION_STATES.PENDING))
  })

  it('refuses with a message naming what is allowed instead', () => {
    assert.throws(
      () => assertTransition(MODERATION_STATES.PUBLISHED, MODERATION_STATES.PENDING),
      (error: unknown) => error instanceof ReviewInputError && /Permitted from/.test(error.message),
    )
  })
})

describe('isDisplayable and displayablePhotos', () => {
  it('shows only published reviews', () => {
    assert.equal(isDisplayable({ moderation_state: MODERATION_STATES.PUBLISHED }), true)
    for (const state of [MODERATION_STATES.PENDING, MODERATION_STATES.FLAGGED, MODERATION_STATES.REJECTED]) {
      assert.equal(isDisplayable({ moderation_state: state }), false, state)
    }
  })

  it('shows no photograph without its own consent, even on a published review', () => {
    assert.deepEqual(
      displayablePhotos({
        moderation_state: MODERATION_STATES.PUBLISHED,
        photo_keys: ['reviews/a.jpg'],
        photo_consent: false,
      }),
      [],
    )
  })

  it('shows the photographs when both decisions were made', () => {
    assert.deepEqual(
      displayablePhotos({
        moderation_state: MODERATION_STATES.PUBLISHED,
        photo_keys: ['reviews/a.jpg'],
        photo_consent: true,
      }),
      ['reviews/a.jpg'],
    )
  })
})
