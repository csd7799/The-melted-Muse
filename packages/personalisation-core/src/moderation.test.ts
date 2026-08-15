/**
 * I5 / C3 — the pre-moderation policy.
 *
 * Two things are being defended here, and they pull in opposite directions:
 *
 *   1. A staff member must not be the first pair of eyes on illegal material.
 *   2. A photograph of somebody's child is the normal, expected, correct use of
 *      this product — and must not be treated as a signal.
 *
 * Most of this file is (2). It is the one a well-meaning change is most likely
 * to break, because tightening moderation *feels* strictly safer right up until
 * every ordinary order lands in a review queue nobody can keep up with.
 *
 * Run:
 *   node --test --experimental-strip-types packages/personalisation-core/src/moderation.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ALL_MODERATION_CATEGORIES,
  ILLEGAL_COMBINATION,
  MODERATION_CATEGORIES,
  MODERATION_THRESHOLDS,
  classifierUnavailable,
  explainVerdict,
  moderationStatusFor,
  requiresEscalation,
  type ModerationScores,
} from './moderation.ts'

const verdict = (scores: ModerationScores) => ({ available: true, scores, provider: 'test' })

describe('C3 — a human decides, so almost nothing auto-rejects', () => {
  it('flags rather than rejects on every single-category signal, at any confidence', () => {
    for (const category of ALL_MODERATION_CATEGORIES) {
      if (category === MODERATION_CATEGORIES.MINOR_PRESENT) continue

      assert.equal(
        moderationStatusFor(verdict({ [category]: 1 })),
        'flagged',
        `${category} at full confidence must reach a person, not be refused automatically`,
      )
    }
  })

  it('gives no category its own auto-reject threshold', () => {
    // C3 in a single assertion. If a `rejectAt` ever appears on this table, it
    // is a decision that overrides a ruling and it should not arrive quietly.
    for (const category of ALL_MODERATION_CATEGORIES) {
      assert.equal(
        MODERATION_THRESHOLDS[category].rejectAt,
        null,
        `${category} must not auto-reject on its own score — §30.4 puts that decision with a human`,
      )
    }
  })

  it('passes an image with nothing on it', () => {
    assert.equal(moderationStatusFor(verdict({})), 'passed')
    assert.equal(moderationStatusFor(verdict({ adult: 0.1, violence: 0.2 })), 'passed')
  })

  it('flags at the threshold, not above it', () => {
    const at = MODERATION_THRESHOLDS[MODERATION_CATEGORIES.ADULT].flagAt
    assert.equal(moderationStatusFor(verdict({ adult: at })), 'flagged')
    assert.equal(moderationStatusFor(verdict({ adult: at - 0.01 })), 'passed')
  })
})

describe('§30.3 — a child in a photograph is the product working, not a signal', () => {
  it('never flags on `minor_present` alone, at any confidence', () => {
    for (const score of [0.4, 0.7, 0.9, 1]) {
      assert.equal(
        moderationStatusFor(verdict({ minor_present: score })),
        'passed',
        `minor_present at ${String(score)} must pass — customers upload their children on purpose`,
      )
    }
  })

  it('has no reachable flag threshold for it', () => {
    // Belt and braces on the assertion above: even a classifier returning a
    // score above 1 cannot cross `Infinity`.
    assert.equal(MODERATION_THRESHOLDS[MODERATION_CATEGORIES.MINOR_PRESENT].flagAt, Infinity)
  })

  it('does not put the signal in front of a reviewer, even when something else flagged', () => {
    const explanation = explainVerdict(verdict({ violence: 0.9, minor_present: 0.95 }))

    assert.match(explanation, /violent/)
    // The whole point: a reviewer must not read "violence" and "a child" side by
    // side on an ordinary photograph and draw a conclusion from the pair.
    assert.doesNotMatch(explanation, /child/i)
    assert.doesNotMatch(explanation, /minor/i)
  })

  it('still passes a picture of a child that also trips nothing else', () => {
    assert.equal(moderationStatusFor(verdict({ minor_present: 1, adult: 0.05 })), 'passed')
  })
})

describe('The one combination refused without a human opening it', () => {
  it('rejects sexual content and a child together, below either category’s own flag threshold', () => {
    const scores = { adult: ILLEGAL_COMBINATION.adultAt, minor_present: ILLEGAL_COMBINATION.minorAt }

    // Both are under ADULT's own 0.5 flag threshold — the combination is what
    // decides, which is the whole reason it is a separate rule.
    assert.ok(ILLEGAL_COMBINATION.adultAt < MODERATION_THRESHOLDS[MODERATION_CATEGORIES.ADULT].flagAt)
    assert.equal(moderationStatusFor(verdict(scores)), 'rejected')
    assert.equal(requiresEscalation(verdict(scores)), true)
  })

  it('does not fire when only one half is present', () => {
    const adultOnly = verdict({ adult: 0.9, minor_present: 0.1 })
    const minorOnly = verdict({ adult: 0.05, minor_present: 0.99 })

    assert.equal(moderationStatusFor(adultOnly), 'flagged')
    assert.equal(requiresEscalation(adultOnly), false)
    assert.equal(moderationStatusFor(minorOnly), 'passed')
    assert.equal(requiresEscalation(minorOnly), false)
  })

  it('never asks for escalation from a classifier that did not answer', () => {
    // An outage must not manufacture a legal report.
    assert.equal(requiresEscalation(classifierUnavailable('acme')), false)
  })
})

describe('Failing closed', () => {
  it('flags — never passes — when the classifier is unavailable', () => {
    const unavailable = classifierUnavailable('acme')

    assert.equal(moderationStatusFor(unavailable), 'flagged')
    assert.notEqual(moderationStatusFor(unavailable), 'passed')
    assert.notEqual(moderationStatusFor(unavailable), 'rejected')
  })

  it('tells the reviewer that nothing screened it, rather than implying it was cleared', () => {
    const explanation = explainVerdict(classifierUnavailable('acme'))
    assert.match(explanation, /did not run/)
    assert.match(explanation, /acme/)
  })

  it('treats a nonsense score as no evidence rather than throwing mid-pipeline', () => {
    const rubbish = {
      available: true,
      provider: 'test',
      scores: { adult: Number.NaN, violence: 'very' as unknown as number, gore: -3 },
    }

    assert.equal(moderationStatusFor(rubbish), 'passed')
  })

  it('clamps an over-confident provider rather than trusting arithmetic on it', () => {
    assert.equal(moderationStatusFor(verdict({ adult: 4, minor_present: 4 })), 'rejected')
  })
})

describe('What the reviewer is told', () => {
  it('names each raised category and says the classifier is often wrong', () => {
    const explanation = explainVerdict(verdict({ gore: 0.8, hate_symbol: 0.7 }))

    assert.match(explanation, /graphic injury/)
    assert.match(explanation, /hate symbol/)
    assert.match(explanation, /you decide/)
  })

  it('says so plainly when nothing was raised', () => {
    assert.match(explainVerdict(verdict({})), /nothing to raise/)
  })
})
