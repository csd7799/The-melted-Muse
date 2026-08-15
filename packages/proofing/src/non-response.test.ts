/**
 * E5.8 — non-response, per DECISIONS.md C1.
 *
 * The suite is organised around the two ways this goes silently wrong:
 *
 *   1. a cut-off that fires before the required chases, which the lifecycle
 *      machine correctly refuses and nothing ever retries — an order stuck in
 *      `proof_sent` forever;
 *   2. a customer refunded because our messaging failed rather than because they
 *      did not answer.
 *
 * Both are configuration mistakes rather than runtime conditions, which is why
 * one throws and the other returns a `hold`.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CHASE_SCHEDULE_HOURS,
  DEFAULT_CUT_OFF_HOURS,
  REQUIRED_CHASE_ATTEMPTS,
  buildChaseSchedule,
  compressSchedule,
  nextNonResponseAction,
  nonResponsePolicyText,
  type NonResponseAction,
} from './non-response.ts'
import { PROOF_STATUSES, ProofingDataError, type ProofStatus } from './types.ts'

const SENT = '2026-11-02T00:00:00.000Z'
const schedule = buildChaseSchedule({ sentAt: SENT })

function at(hours: number): string {
  return new Date(Date.parse(SENT) + hours * 3_600_000).toISOString()
}

describe('the schedule agrees with the machine that reads it', () => {
  it('books as many chases as the lifecycle guard requires', () => {
    // Two statements of one fact in two packages. The day they disagree, the
    // machine refuses to cancel an order the scheduler stopped chasing.
    assert.equal(CHASE_SCHEDULE_HOURS.length, REQUIRED_CHASE_ATTEMPTS)
  })

  it('books §43.3\'s hours verbatim', () => {
    assert.deepEqual(CHASE_SCHEDULE_HOURS, [24, 72])
  })

  it('defaults the cut-off a day after the last chase (OQ3)', () => {
    assert.equal(DEFAULT_CUT_OFF_HOURS, 96)
    assert.equal(schedule.cutOffAt, at(96))
    assert.deepEqual(schedule.chaseAt, [at(24), at(72)])
  })
})

describe('buildChaseSchedule — the invariant that prevents a wedged order', () => {
  it('refuses a cut-off at or before the last chase', () => {
    assert.throws(
      () => buildChaseSchedule({ sentAt: SENT, cutOffHours: 48 }),
      (error: unknown) =>
        error instanceof ProofingDataError && /indefinitely/.test((error as Error).message),
    )
    assert.throws(() => buildChaseSchedule({ sentAt: SENT, cutOffHours: 72 }), ProofingDataError)
  })

  it('refuses fewer chases than the guard requires', () => {
    assert.throws(
      () => buildChaseSchedule({ sentAt: SENT, offsetHours: [24], cutOffHours: 96 }),
      ProofingDataError,
    )
  })

  it('refuses offsets that do not strictly increase', () => {
    assert.throws(
      () => buildChaseSchedule({ sentAt: SENT, offsetHours: [24, 24], cutOffHours: 96 }),
      ProofingDataError,
    )
    assert.throws(
      () => buildChaseSchedule({ sentAt: SENT, offsetHours: [72, 24], cutOffHours: 96 }),
      ProofingDataError,
    )
  })

  it('refuses a malformed sent instant', () => {
    assert.throws(() => buildChaseSchedule({ sentAt: 'this morning' }), ProofingDataError)
  })
})

describe('compressSchedule — the safe way to shorten for Diwali', () => {
  it('keeps the shape rather than moving the cut-off alone', () => {
    const compressed = compressSchedule({ availableHours: 48 })

    // Half the window, so half of everything — and it still builds.
    assert.deepEqual(compressed.offsetHours, [12, 36])
    assert.equal(compressed.cutOffHours, 48)
    assert.doesNotThrow(() => buildChaseSchedule({ sentAt: SENT, ...compressed }))
  })

  it('always produces a schedule buildChaseSchedule accepts', () => {
    for (const hours of [3, 4, 7, 12, 24, 48, 95]) {
      const compressed = compressSchedule({ availableHours: hours })
      assert.doesNotThrow(
        () => buildChaseSchedule({ sentAt: SENT, ...compressed }),
        `available=${hours}`,
      )
    }
  })

  it('does not stretch a schedule that already fits', () => {
    assert.deepEqual(compressSchedule({ availableHours: 200 }), {
      offsetHours: [24, 72],
      cutOffHours: 96,
    })
  })

  it('enforces a minimum gap rather than collapsing three messages into an afternoon', () => {
    const compressed = compressSchedule({ availableHours: 3 })

    assert.deepEqual(compressed.offsetHours, [1, 2])
    assert.equal(compressed.cutOffHours, 3)
  })

  it('refuses a window too small to hold the shape, and says what the honest answer is', () => {
    assert.throws(
      () => compressSchedule({ availableHours: 2 }),
      (error: unknown) =>
        error instanceof ProofingDataError && /cannot be met/.test((error as Error).message),
    )
  })

  it('refuses a non-positive window', () => {
    assert.throws(() => compressSchedule({ availableHours: 0 }), ProofingDataError)
  })
})

describe('nextNonResponseAction', () => {
  function action(
    hours: number,
    chasesSent: number,
    status: ProofStatus = PROOF_STATUSES.SENT,
  ): NonResponseAction {
    return nextNonResponseAction({
      status,
      sentAt: SENT,
      now: at(hours),
      chasesSent,
      schedule,
    })
  }

  it('waits before the first chase, and says when it is due', () => {
    assert.deepEqual(action(1, 0), { kind: 'wait', nextAt: at(24) })
  })

  it('chases at 24 hours', () => {
    assert.deepEqual(action(24, 0), { kind: 'chase', attempt: 1, dueAt: at(24) })
  })

  it('waits again once the first chase is recorded', () => {
    assert.deepEqual(action(25, 1), { kind: 'wait', nextAt: at(72) })
  })

  it('chases at 72 hours', () => {
    assert.deepEqual(action(72, 1), { kind: 'chase', attempt: 2, dueAt: at(72) })
  })

  it('cuts off at 96 once both chases are recorded', () => {
    assert.deepEqual(action(96, 2), { kind: 'cut_off', dueAt: at(96) })
  })

  it('prefers a due chase over a due cut-off', () => {
    // On the hour both are true, chasing is reversible and cancelling is not. A
    // scheduler answering the two questions separately cancels an order it was
    // about to chase.
    assert.deepEqual(action(200, 1), { kind: 'chase', attempt: 2, dueAt: at(72) })
  })

  it('never cancels while a chase is still owed, however late it is', () => {
    // This is how C1's guarantee is actually obtained. A chase that failed to
    // send stays due forever, so the answer keeps being `chase` — the order is
    // retried and visible rather than quietly refunded over our own outage.
    for (const hours of [96, 200, 10_000]) {
      assert.equal(action(hours, 0).kind, 'chase', `${hours}h with no chases sent`)
      assert.equal(action(hours, 1).kind, 'chase', `${hours}h with one chase sent`)
    }
  })

  it('cannot cut off before both chases are recorded, at any hour', () => {
    // The exhaustive statement of the same property: `cut_off` requires the full
    // chase count, and nothing about elapsed time can substitute for it.
    for (const hours of [0, 24, 72, 96, 500]) {
      for (let sent = 0; sent < REQUIRED_CHASE_ATTEMPTS; sent += 1) {
        assert.notEqual(action(hours, sent).kind, 'cut_off', `${hours}h / ${sent} chases`)
      }
    }
  })

  it('holds only when the schedule and the guard disagree — which is unreachable normally', () => {
    // `buildChaseSchedule` refuses to build a schedule with fewer chases than the
    // guard requires, so `hold` is reachable only by passing a `chasesRequired`
    // the schedule does not satisfy. A refusal rather than a throw, because the
    // caller is a scheduled job and throwing would stop the queue.
    const held = nextNonResponseAction({
      status: PROOF_STATUSES.SENT,
      sentAt: SENT,
      now: at(200),
      chasesSent: 2,
      schedule,
      chasesRequired: 3,
    })

    assert.equal(held.kind, 'hold')
    assert.equal(held.kind === 'hold' ? held.chasesSent : null, 2)
    assert.equal(held.kind === 'hold' ? held.chasesRequired : null, 3)
  })

  it('is inactive on a proof that is not out with the customer', () => {
    for (const status of [
      PROOF_STATUSES.APPROVED,
      PROOF_STATUSES.CHANGES_REQUESTED,
      PROOF_STATUSES.AWAITING_REVIEW,
      PROOF_STATUSES.EXPIRED_NO_RESPONSE,
    ]) {
      assert.deepEqual(action(200, 2, status), { kind: 'inactive' }, status)
    }
  })

  it('is inactive when the proof was never sent', () => {
    assert.deepEqual(
      nextNonResponseAction({
        status: PROOF_STATUSES.SENT,
        sentAt: null,
        now: at(200),
        chasesSent: 0,
        schedule,
      }),
      { kind: 'inactive' },
    )
  })

  it('refuses a negative chase count', () => {
    assert.throws(() => action(24, -1), ProofingDataError)
  })
})

describe('nonResponsePolicyText', () => {
  it('is generated from the numbers the scheduler runs on', () => {
    // C1 requires the policy to be "stated on the proof itself". Static copy
    // would be a promise the system stops keeping, in writing.
    const text = nonResponsePolicyText(schedule)

    assert.match(text, /96 hours/)
    assert.match(text, /after 24 hours/)
    assert.match(text, /again after 72/)
    assert.match(text, /refund you in full/)
  })

  it('tracks a compressed schedule', () => {
    const compressed = compressSchedule({ availableHours: 48 })
    const text = nonResponsePolicyText(buildChaseSchedule({ sentAt: SENT, ...compressed }))

    assert.match(text, /48 hours/)
    assert.match(text, /after 12 hours/)
  })
})
