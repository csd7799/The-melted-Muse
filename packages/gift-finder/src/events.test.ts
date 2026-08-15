import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  GIFT_FINDER_EVENTS,
  eventsFor,
  stepAnswered,
  stepFunnel,
  stepIndex,
  stepSkipped,
  type GiftFinderEvent,
} from './events.ts'

describe('step events carry an index, so the funnel is orderable', () => {
  it('numbers the steps from one, in §13.2’s order', () => {
    assert.equal(stepIndex('occasion'), 1)
    assert.equal(stepIndex('recipient'), 2)
    assert.equal(stepIndex('budget'), 3)
    assert.equal(stepIndex('mood'), 4)
  })

  it('distinguishes skipping the optional question from never reaching it', () => {
    assert.equal(stepSkipped('mood').name, GIFT_FINDER_EVENTS.STEP_SKIPPED)
    assert.notEqual(stepSkipped('mood').name, stepAnswered('mood', 'warm').name)
  })

  it('carries no personal data — only closed-vocabulary values', () => {
    const event = stepAnswered('recipient', 'sibling')
    assert.deepEqual(Object.keys(event).sort(), ['name', 'step', 'step_index', 'value'])
  })
})

describe('eventsFor — replayable after a reload, without double counting', () => {
  it('emits a start plus one event per step', () => {
    const events = eventsFor({ occasion: 'birthday', recipient: 'sibling', budget: 'open' }, 'header')
    assert.equal(events.length, 5)
    assert.equal(events[0]?.name, GIFT_FINDER_EVENTS.STARTED)
  })

  it('emits a skip for the unanswered optional question', () => {
    const events = eventsFor({ occasion: 'birthday', recipient: 'sibling', budget: 'open' }, 'header')
    assert.ok(
      events.some((event) => event.name === GIFT_FINDER_EVENTS.STEP_SKIPPED && event.step === 'mood'),
    )
  })

  it('is a pure function of the answers, so a reload replays identically', () => {
    const answers = { occasion: 'diwali', recipient: 'colleague', budget: 'under-2000' }
    assert.deepEqual(eventsFor(answers, 'home'), eventsFor(answers, 'home'))
  })
})

describe('stepFunnel — the report the instrumentation exists for', () => {
  const started: GiftFinderEvent = { name: GIFT_FINDER_EVENTS.STARTED, entry_point: 'header' }

  it('counts sessions, not events, so a changed answer is not a second completion', () => {
    const funnel = stepFunnel([
      {
        session_id: 's1',
        events: [started, stepAnswered('occasion', 'birthday'), stepAnswered('occasion', 'diwali')],
      },
    ])

    assert.equal(funnel[0]?.answered, 1)
  })

  it('shows where people leave', () => {
    const sessions = [
      { session_id: 's1', events: [started, stepAnswered('occasion', 'birthday')] },
      { session_id: 's2', events: [started, stepAnswered('occasion', 'birthday')] },
      {
        session_id: 's3',
        events: [started, stepAnswered('occasion', 'birthday'), stepAnswered('recipient', 'sibling')],
      },
    ]

    const funnel = stepFunnel(sessions)

    assert.equal(funnel[0]?.answered, 3)
    assert.equal(funnel[1]?.answered, 1)
    assert.equal(funnel[1]?.dropped, 2)
  })

  it('does not count a step nobody reached as a drop-off', () => {
    const funnel = stepFunnel([{ session_id: 's1', events: [started] }])

    assert.equal(funnel[0]?.dropped, 1)
    // Step two was never reached: nobody dropped out of a question they never saw.
    assert.equal(funnel[1]?.dropped, 0)
  })

  it('separates skipping the optional question from dropping out of it', () => {
    const funnel = stepFunnel([
      {
        session_id: 's1',
        events: [
          started,
          stepAnswered('occasion', 'birthday'),
          stepAnswered('recipient', 'sibling'),
          stepAnswered('budget', 'open'),
          stepSkipped('mood'),
        ],
      },
    ])

    assert.equal(funnel[3]?.skipped, 1)
    assert.equal(funnel[3]?.dropped, 0)
  })

  it('returns a row per step even with no data at all', () => {
    assert.equal(stepFunnel([]).length, 4)
  })
})
