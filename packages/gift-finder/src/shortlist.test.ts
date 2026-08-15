import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  SHORTLIST_SIZE,
  buildShortlist,
  decodeShortlistCode,
  scoreCandidate,
  shortlistCode,
} from './shortlist.ts'
import { GiftFinderInputError, type Answers, type Candidate } from './types.ts'

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 'prod_1',
    handle: 'amber-oud-candle',
    title: 'Amber Oud Candle',
    price_minor: 89_900,
    in_stock: true,
    personalisable: false,
    is_hero: false,
    occasion: ['birthday'],
    recipient: ['sibling'],
    mood: ['warm'],
    rating_average: null,
    rating_count: 0,
    ...overrides,
  }
}

const BRIEF: Answers = { occasion: 'birthday', recipient: 'sibling', budget: 'under-1000' }

describe('scoreCandidate — reasons are earned, never asserted', () => {
  it('scores occasion above recipient above mood', () => {
    const occasionOnly = scoreCandidate(
      candidate({ recipient: [], mood: [] }),
      { ...BRIEF, mood: 'warm' },
    )
    const recipientOnly = scoreCandidate(
      candidate({ occasion: [], mood: [] }),
      { ...BRIEF, mood: 'warm' },
    )
    const moodOnly = scoreCandidate(
      candidate({ occasion: [], recipient: [] }),
      { ...BRIEF, mood: 'warm' },
    )

    assert.ok(occasionOnly.score > recipientOnly.score)
    assert.ok(recipientOnly.score > moodOnly.score)
  })

  it('gives no reason for a match that did not happen', () => {
    const { reasons } = scoreCandidate(candidate({ recipient: ['partner'] }), BRIEF)
    assert.ok(!reasons.some((reason) => reason.includes('sibling')))
  })

  it('rewards personalisable, because that is what this shop is for', () => {
    const plain = scoreCandidate(candidate({ personalisable: false }), BRIEF)
    const personalisable = scoreCandidate(candidate({ personalisable: true }), BRIEF)

    assert.ok(personalisable.score > plain.score)
    assert.ok(personalisable.reasons.some((reason) => /name or a photograph/.test(reason)))
  })

  it('ignores a 5.0 from one review — one review is not evidence', () => {
    const thin = scoreCandidate(candidate({ rating_average: 5, rating_count: 1 }), BRIEF)
    const evidenced = scoreCandidate(candidate({ rating_average: 4.6, rating_count: 20 }), BRIEF)

    assert.ok(evidenced.score > thin.score)
    assert.ok(!thin.reasons.some((reason) => /Rated/.test(reason)))
  })

  it('penalises out of stock rather than pretending otherwise', () => {
    assert.ok(
      scoreCandidate(candidate({ in_stock: false }), BRIEF).score <
        scoreCandidate(candidate({ in_stock: true }), BRIEF).score,
    )
  })

  it('uses the hero flag only as a tiebreak, never to outrank a better match', () => {
    const heroOffBrief = scoreCandidate(
      candidate({ is_hero: true, recipient: [] }),
      BRIEF,
    )
    const plainOnBrief = scoreCandidate(candidate({ is_hero: false }), BRIEF)

    assert.ok(plainOnBrief.score > heroOffBrief.score)
  })
})

describe('buildShortlist', () => {
  it('refuses to build without the three required answers', () => {
    assert.throws(
      () => buildShortlist([candidate()], { occasion: 'birthday' }),
      GiftFinderInputError,
    )
  })

  it('never returns a product for a different occasion, however good the fit', () => {
    const valentines = candidate({
      id: 'prod_v',
      handle: 'valentines-hamper',
      occasion: ['valentines'],
      personalisable: true,
      is_hero: true,
    })

    const shortlist = buildShortlist([valentines], BRIEF)
    assert.deepEqual(shortlist.entries, [])
  })

  it('excludes a product above the budget ceiling', () => {
    const expensive = candidate({ id: 'prod_x', handle: 'big-hamper', price_minor: 250_000 })
    assert.deepEqual(buildShortlist([expensive], BRIEF).entries, [])
  })

  it('drops mood before recipient when the brief is too narrow', () => {
    const pool = Array.from({ length: 8 }, (_, index) =>
      candidate({
        id: `prod_${String(index)}`,
        handle: `gift-${String(index)}`,
        mood: ['fresh'],
      }),
    )

    const shortlist = buildShortlist(pool, { ...BRIEF, mood: 'warm' })

    assert.deepEqual(
      shortlist.relaxations.map((relaxation) => relaxation.dropped),
      ['mood'],
    )
    assert.equal(shortlist.entries.length, SHORTLIST_SIZE)
  })

  it('widens the budget last, by exactly one band, and says so', () => {
    const pool = Array.from({ length: 8 }, (_, index) =>
      candidate({
        id: `prod_${String(index)}`,
        handle: `gift-${String(index)}`,
        price_minor: 150_000,
      }),
    )

    const shortlist = buildShortlist(pool, BRIEF)
    const widened = shortlist.relaxations.find(
      (relaxation) => relaxation.dropped === 'budget_widened',
    )

    assert.ok(widened !== undefined)
    assert.match(widened.explanation, /₹2,000/)
    assert.equal(shortlist.relaxations.at(-1)?.dropped, 'budget_widened')
  })

  it('still prefers a product that matched the dropped answer, having dropped it', () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, index) =>
        candidate({
          id: `other_${String(index)}`,
          handle: `other-${String(index)}`,
          recipient: ['colleague'],
        }),
      ),
      candidate({ id: 'on_brief', handle: 'on-brief', recipient: ['sibling'] }),
    ]

    const shortlist = buildShortlist(pool, BRIEF)

    assert.deepEqual(
      shortlist.relaxations.map((relaxation) => relaxation.dropped),
      ['recipient'],
    )
    assert.equal(shortlist.entries[0]?.product_id, 'on_brief')
    assert.ok(shortlist.entries[0]?.reasons.includes('Suits a sibling'))
  })

  it('admits to nothing it did not do — an exact brief carries no relaxations', () => {
    const pool = Array.from({ length: 8 }, (_, index) =>
      candidate({ id: `prod_${String(index)}`, handle: `gift-${String(index)}` }),
    )

    assert.deepEqual(buildShortlist(pool, BRIEF).relaxations, [])
  })

  it('is deterministic — the same brief twice is the same list, in the same order', () => {
    const pool = [
      candidate({ id: 'a', handle: 'a-candle', price_minor: 50_000 }),
      candidate({ id: 'b', handle: 'b-candle', price_minor: 50_000 }),
      candidate({ id: 'c', handle: 'c-candle', price_minor: 40_000, personalisable: true }),
    ]

    const first = buildShortlist(pool, BRIEF)
    const second = buildShortlist([...pool].reverse(), BRIEF)

    assert.deepEqual(
      first.entries.map((entry) => entry.product_id),
      second.entries.map((entry) => entry.product_id),
    )
  })

  it('prefers the cheaper of two equally good suggestions', () => {
    const pool = [
      candidate({ id: 'dear', handle: 'dear-candle', price_minor: 90_000 }),
      candidate({ id: 'cheap', handle: 'cheap-candle', price_minor: 40_000 }),
    ]

    assert.equal(buildShortlist(pool, BRIEF).entries[0]?.product_id, 'cheap')
  })

  it('sorts out-of-stock down rather than hiding it', () => {
    const pool = [
      candidate({ id: 'gone', handle: 'gone-candle', in_stock: false, personalisable: true }),
      candidate({ id: 'here', handle: 'here-candle', in_stock: true }),
    ]

    const ids = buildShortlist(pool, BRIEF).entries.map((entry) => entry.product_id)
    assert.deepEqual(ids, ['here', 'gone'])
  })

  it('honours the shortlist size', () => {
    const pool = Array.from({ length: 20 }, (_, index) =>
      candidate({ id: `p${String(index)}`, handle: `gift-${String(index)}` }),
    )
    assert.equal(buildShortlist(pool, BRIEF).entries.length, SHORTLIST_SIZE)
  })
})

describe('the shareable code — derived, so a link needs no database row', () => {
  it('is stable for a brief regardless of the order the answers arrived in', () => {
    const a: Answers = { occasion: 'birthday', recipient: 'sibling', budget: 'under-1000' }
    const b: Answers = { budget: 'under-1000', occasion: 'birthday', recipient: 'sibling' }

    assert.equal(shortlistCode(a), shortlistCode(b))
    assert.equal(shortlistCode(a), 'birthday-sibling-under-1000')
  })

  it('round-trips through the decoder, including the optional answer', () => {
    const answers: Answers = {
      occasion: 'raksha-bandhan',
      recipient: 'sibling',
      budget: 'under-2000',
      mood: 'festive',
    }

    assert.deepEqual(decodeShortlistCode(shortlistCode(answers)), answers)
  })

  it('does not confuse under-500 with under-5000', () => {
    assert.deepEqual(decodeShortlistCode('birthday-sibling-under-5000'), {
      occasion: 'birthday',
      recipient: 'sibling',
      budget: 'under-5000',
    })
  })

  it('handles a multi-hyphen option value', () => {
    assert.deepEqual(decodeShortlistCode('just-because-friend-open'), {
      occasion: 'just-because',
      recipient: 'friend',
      budget: 'open',
    })
  })

  it('refuses a code it cannot fully account for', () => {
    assert.throws(
      () => decodeShortlistCode('birthday-sibling-under-1000-nonsense'),
      (error: unknown) =>
        error instanceof GiftFinderInputError && /left over/.test(error.message),
    )
  })

  it('carries no identifier and no timestamp', () => {
    const code = shortlistCode({ occasion: 'birthday', recipient: 'sibling', budget: 'open' })
    assert.ok(!/\d{4}/.test(code), 'a year in the code would be a timestamp')
    assert.ok(!/_/.test(code), 'an id would arrive with an underscore prefix')
  })
})
