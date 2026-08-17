/**
 * §10.1a's homepage order and §10.2's rules.
 *
 * The assertion that matters most is the cap. §10.2 says "maximum eleven
 * sections in Phase 1. Every section added after that must displace one, or
 * justify itself with data from §35" — and that is a rule that erodes one
 * reasonable-sounding request at a time, because a twelfth section is always
 * defensible on its own. Here it fails CI instead, which forces exactly the
 * conversation §10.2 is asking for.
 *
 * The order is transcribed independently below rather than imported, for the
 * same reason `zone-order.test.ts` transcribes §12.1: a test that reads the
 * array under test and asserts it equals itself passes forever.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_HOME_ORDER,
  HOME_SECTIONS,
  MAX_PHASE_1_SECTIONS,
  ORIGINAL_ORDER,
  REVISED_ORDER,
  sectionById,
  sectionsFor,
  type SectionId,
} from './section-order.ts'

/** §10.1's Phase 1 rows, in §10.1's own order. Transcribed from the table. */
const PHASE_1_FROM_SPEC: readonly SectionId[] = [
  'announcement',
  'hero',
  'bestsellers',
  'shop-by-occasion',
  'shop-by-mood',
  'personalised-gifts',
  'gift-finder',
  'featured-collection',
  'craft-story',
  'reviews',
  'newsletter',
]

/** §10.1a's revised table, transcribed. Craft story at 3; everything else follows. */
const REVISED_FROM_SPEC: readonly SectionId[] = [
  'announcement',
  'hero',
  'craft-story',
  'bestsellers',
  'shop-by-occasion',
  'shop-by-mood',
  'personalised-gifts',
  'gift-finder',
  'featured-collection',
  'reviews',
  'newsletter',
]

/**
 * Held back at launch — see the note above `REVISED_ORDER` in `section-order.ts`.
 *
 * Every one merchandises over the §21.2 tag vocabulary or over collections, and
 * the launch catalogue has neither. Listed here rather than deleted from the
 * spec tables above, so the two orders are still checked against §10.1 and
 * §10.1a — as those tables minus a stated set, which is a reviewable claim.
 * Deleting them from the transcriptions would erase the spec instead.
 */
const DEFERRED_AT_LAUNCH: readonly SectionId[] = [
  'shop-by-occasion',
  'shop-by-mood',
  'personalised-gifts',
  'gift-finder',
  'featured-collection',
]

const atLaunch = (order: readonly SectionId[]): SectionId[] =>
  order.filter((id) => !DEFERRED_AT_LAUNCH.includes(id))

describe('§10.2 — maximum eleven sections in Phase 1', () => {
  it('caps both orders at eleven', () => {
    // THE ASSERTION THIS FILE EXISTS FOR. A twelfth section must displace one.
    // A ceiling, not a target: the launch orders run to six, and §10.2's number
    // is what a homepage may not exceed rather than what it must reach.
    assert.equal(MAX_PHASE_1_SECTIONS, 11)
    assert.ok(ORIGINAL_ORDER.length <= MAX_PHASE_1_SECTIONS)
    assert.ok(REVISED_ORDER.length <= MAX_PHASE_1_SECTIONS)
  })

  it('renders Phase 1 sections only', () => {
    // A Phase 2 section promoted into the launch page looks like a feature, not
    // a regression — the same failure mode `zone-order.test.ts` guards on the PDP.
    for (const order of [ORIGINAL_ORDER, REVISED_ORDER]) {
      for (const id of order) {
        assert.equal(sectionById(id).phase, 1, `${id} is not a Phase 1 section`)
      }
    }
  })

  it('renders every Phase 1 section, or defers it deliberately', () => {
    const phaseOne = HOME_SECTIONS.filter((section) => section.phase === 1).map(
      (section) => section.id,
    )
    assert.equal(phaseOne.length, MAX_PHASE_1_SECTIONS)
    /*
     * Widened to `SectionId` for the membership check. `REVISED_ORDER` is a
     * literal tuple so that `Phase1SectionId` can be derived from it — which is
     * what makes the page's section map exhaustive — and the price is that
     * `.includes()` will not accept a value from the wider union. Asking "is this
     * Phase 1 row rendered?" of a `SectionId` is exactly the question this test
     * exists to ask, so the widening is at the call rather than in the type.
     */
    const revised: readonly SectionId[] = REVISED_ORDER
    const original: readonly SectionId[] = ORIGINAL_ORDER
    for (const id of phaseOne) {
      /*
       * Rendered, or on the deferred list. What this still forbids is the third
       * case — a Phase 1 section that is neither shown nor accounted for, which
       * is the silent drop the test is named after.
       */
      if (DEFERRED_AT_LAUNCH.includes(id)) {
        assert.ok(!revised.includes(id), `${id} is deferred but still rendered`)
        assert.ok(!original.includes(id), `${id} is deferred but still rendered`)
        continue
      }
      assert.ok(revised.includes(id), `${id} is Phase 1 but is not rendered`)
      assert.ok(original.includes(id), `${id} is Phase 1 but is not rendered`)
    }
  })

  it('lists no section twice', () => {
    for (const order of [ORIGINAL_ORDER, REVISED_ORDER]) {
      assert.equal(new Set(order).size, order.length)
    }
  })
})

describe('§10.1 and §10.1a — the two orders', () => {
  it('matches §10.1’s table, less the sections deferred at launch', () => {
    assert.deepEqual([...ORIGINAL_ORDER], atLaunch(PHASE_1_FROM_SPEC))
  })

  it('matches §10.1a’s revised table, less the sections deferred at launch', () => {
    assert.deepEqual([...REVISED_ORDER], atLaunch(REVISED_FROM_SPEC))
  })

  it('differs by the craft story and nothing else', () => {
    // §10.1a: "the only difference between them is the sequence of two CMS
    // blocks". If a future edit moves something else, the two orders have stopped
    // being the experiment §35.4 is meant to settle and have become two designs.
    assert.deepEqual(
      [...ORIGINAL_ORDER].filter((id) => id !== 'craft-story'),
      [...REVISED_ORDER].filter((id) => id !== 'craft-story'),
    )
    /*
     * Third in the revised order, as §10.1a asks. Its position in the original
     * is 3 rather than §10.1's 8 only because the five deferred sections sat
     * between — the craft story is still last-but-two there, which is the
     * "sells before it seduces" placement §10.1a argues against.
     */
    assert.equal(REVISED_ORDER.indexOf('craft-story'), 2)
    assert.equal(ORIGINAL_ORDER.indexOf('craft-story'), atLaunch(PHASE_1_FROM_SPEC).indexOf('craft-story'))
  })

  it('puts the announcement bar and hero first in both, unchanged', () => {
    // §10.1a's own table says rows 1–2 are "Unchanged", and §10.2 makes the hero
    // the LCP element: "above the fold on mobile: hero image, one line of copy,
    // one button. Nothing else."
    for (const order of [ORIGINAL_ORDER, REVISED_ORDER]) {
      assert.equal(order[0], 'announcement')
      assert.equal(order[1], 'hero')
    }
  })

  it('ends both with reviews then newsletter', () => {
    // §10.1: email capture "placed after trust has been built rather than
    // before". That is an ordering constraint, not a layout preference.
    for (const order of [ORIGINAL_ORDER, REVISED_ORDER]) {
      assert.deepEqual(order.slice(-2), ['reviews', 'newsletter'])
    }
  })
})

describe('I9 — the flag', () => {
  it('defaults to §10.1a’s revised order', () => {
    // §10.1a: "until there is enough traffic to resolve it, ship the order
    // above" — and "the order above" is the revised table, not §10.1's. This is
    // the single most likely thing in this feature to be read backwards.
    assert.equal(DEFAULT_HOME_ORDER, 'revised')
    assert.deepEqual([...sectionsFor(DEFAULT_HOME_ORDER)], [...REVISED_ORDER])
  })

  it('serves the original order when asked for', () => {
    assert.deepEqual([...sectionsFor('original')], [...ORIGINAL_ORDER])
  })
})

describe('§10.1’s table', () => {
  it('keeps the Phase 2 and 3 rows rather than deleting them', () => {
    // "We decided this is Phase 2" and "we forgot it" are indistinguishable once
    // the rows are gone.
    const laterPhases = HOME_SECTIONS.filter((section) => section.phase !== 1)
    assert.ok(laterPhases.length >= 6, 'the deferred rows have gone missing')
    assert.ok(laterPhases.some((section) => section.id === 'gift-bundles'))
    assert.ok(laterPhases.some((section) => section.id === 'journal-preview'))
  })

  it('gives the press strip a precondition rather than a phase (§6.5)', () => {
    // "An empty or invented press strip is the fastest way to look
    // untrustworthy." It ships when there is real press, which is not a date.
    assert.equal(sectionById('press-strip').phase, null)
  })

  it('states a job for every section', () => {
    // §10.2: "each section must do emotional work or commercial work. If it does
    // neither — if it is there because competitor sites have one — it goes."
    for (const section of HOME_SECTIONS) {
      assert.ok(section.job.length > 20, `${section.id} has no stated job`)
      assert.ok(section.name.length > 0)
    }
  })

  it('refuses an id that is not in the table', () => {
    assert.throws(() => sectionById('not-a-section' as SectionId), /§10.1/u)
  })
})
