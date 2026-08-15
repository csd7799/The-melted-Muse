/**
 * The Melted Muse — The proofing queue, tested against Diwali
 *
 * §38.3 says one-at-a-time review does not survive the festive week. The
 * ordering rule only matters on that week, so the fixtures below are that week:
 * forty-item queues, promises a fortnight apart, and orders placed a minute
 * apart that must not come out in the order they arrived.
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_PROOF_QUEUE_CONFIG,
  PROOF_WAITING_ON,
  SLA_STATUS,
  buildProofQueue,
  isInProofingLoop,
  selectReviewBatch,
} from './proof-queue.ts'
import { OperationsDataError, REFERENCED_STATES as S, type OrderSnapshot } from './types.ts'

const NOW = '2026-10-20T12:00:00.000Z'

function hoursAgo(hours: number): string {
  return new Date(Date.parse(NOW) - hours * 3_600_000).toISOString()
}

function order(overrides: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return {
    orderId: 'order_01',
    // No '#' prefix here: the repository-wide §5.1 gate greps for a hash followed by
    // hex characters, and '#1001' is four of them. The prefix is added by
    // apps/backend/src/lib/admin-orders.ts, which is where it belongs.
    displayId: '1001',
    state: S.AWAITING_PROOF,
    hasPersonalisedLine: true,
    proofRoundsUsed: 0,
    chaseAttemptsMade: 0,
    stateEnteredAt: hoursAgo(1),
    createdAt: hoursAgo(1),
    ...overrides,
  }
}

describe('what is in the queue', () => {
  it('holds only personalised orders in the two proofing states', () => {
    const queue = buildProofQueue(
      [
        order({ orderId: 'awaiting' }),
        order({ orderId: 'sent', state: S.PROOF_SENT }),
        order({ orderId: 'not_personalised', hasPersonalisedLine: false }),
        order({ orderId: 'paid', state: S.PAID }),
        order({ orderId: 'production', state: S.IN_PRODUCTION }),
      ],
      NOW,
    )

    assert.deepEqual(queue.rows.map((row) => row.orderId), ['awaiting', 'sent'])
  })

  it('exports the same membership test the route filters its query with', () => {
    // Two different answers to "what is in the proofing queue" is the drift this
    // package exists to prevent, so the predicate is public.
    assert.equal(isInProofingLoop(order()), true)
    assert.equal(isInProofingLoop(order({ hasPersonalisedLine: false })), false)
    assert.equal(isInProofingLoop(order({ state: S.IN_PRODUCTION })), false)
  })
})

describe('§38.3 — the ordering rule, which only shows up when the queue is long', () => {
  it('works the closest promise first, not the earliest arrival', () => {
    const queue = buildProofQueue(
      [
        // Placed first, promised in a fortnight — a festival pre-order.
        order({
          orderId: 'preorder',
          stateEnteredAt: hoursAgo(6),
          promisedDispatchDate: '2026-11-03',
        }),
        // Placed five hours later, promised tomorrow.
        order({
          orderId: 'next_day',
          stateEnteredAt: hoursAgo(1),
          promisedDispatchDate: '2026-10-21',
        }),
      ],
      NOW,
    )

    assert.deepEqual(queue.rows.map((row) => row.orderId), ['next_day', 'preorder'])
  })

  it('puts our backlog above the customer’s inbox', () => {
    const queue = buildProofQueue(
      [
        order({
          orderId: 'their_turn',
          state: S.PROOF_SENT,
          stateEnteredAt: hoursAgo(100),
          promisedDispatchDate: '2026-10-21',
        }),
        order({
          orderId: 'our_turn',
          stateEnteredAt: hoursAgo(1),
          promisedDispatchDate: '2026-12-01',
        }),
      ],
      NOW,
    )

    // Even though the customer-side row is older AND more urgently promised: it
    // is a reminder, not a task, and mixing them buries the work.
    assert.deepEqual(queue.rows.map((row) => row.orderId), ['our_turn', 'their_turn'])
  })

  it('ranks a known deadline above an unknown one', () => {
    const queue = buildProofQueue(
      [
        order({ orderId: 'no_promise', stateEnteredAt: hoursAgo(20) }),
        order({ orderId: 'promised', stateEnteredAt: hoursAgo(1), promisedDispatchDate: '2026-11-30' }),
      ],
      NOW,
    )

    assert.deepEqual(queue.rows.map((row) => row.orderId), ['promised', 'no_promise'])
  })

  it('falls back to oldest-first when nothing is promised, and says so', () => {
    const queue = buildProofQueue(
      [
        order({ orderId: 'newer', stateEnteredAt: hoursAgo(2) }),
        order({ orderId: 'older', stateEnteredAt: hoursAgo(9) }),
      ],
      NOW,
    )

    assert.deepEqual(queue.rows.map((row) => row.orderId), ['older', 'newer'])
    assert.equal(queue.rows.every((row) => row.rankedOnAgeOnly), true)
    assert.equal(queue.summary.rankedOnAgeOnly, 2)
  })

  it('is stable on order id so a reviewer does not lose their place', () => {
    const same = { stateEnteredAt: hoursAgo(3), promisedDispatchDate: '2026-10-25' }
    const queue = buildProofQueue(
      [order({ orderId: 'b', ...same }), order({ orderId: 'a', ...same })],
      NOW,
    )

    assert.deepEqual(queue.rows.map((row) => row.orderId), ['a', 'b'])
  })
})

describe('§37.1 — the SLA clock', () => {
  it('grades our side on the proof-send allowance', () => {
    const [onTime] = buildProofQueue([order({ stateEnteredAt: hoursAgo(1) })], NOW).rows
    const [dueSoon] = buildProofQueue([order({ stateEnteredAt: hoursAgo(18) })], NOW).rows
    const [breached] = buildProofQueue([order({ stateEnteredAt: hoursAgo(30) })], NOW).rows

    assert.equal(onTime?.sla, SLA_STATUS.ON_TIME)
    assert.equal(dueSoon?.sla, SLA_STATUS.DUE_SOON)
    assert.equal(breached?.sla, SLA_STATUS.BREACHED)
  })

  it('does not grade the customer side on our allowance', () => {
    // A customer taking four days to answer has not breached anything of ours.
    const [row] = buildProofQueue(
      [order({ state: S.PROOF_SENT, stateEnteredAt: hoursAgo(96) })],
      NOW,
    ).rows

    assert.equal(row?.waitingOn, PROOF_WAITING_ON.CUSTOMER)
    assert.equal(row?.sla, SLA_STATUS.ON_TIME)
  })

  it('counts the §43.3 chases that should have gone out, and flags the ones that have not', () => {
    const queue = buildProofQueue(
      [
        order({ orderId: 'a', state: S.PROOF_SENT, stateEnteredAt: hoursAgo(30), chaseAttemptsMade: 1 }),
        order({ orderId: 'b', state: S.PROOF_SENT, stateEnteredAt: hoursAgo(80), chaseAttemptsMade: 1 }),
      ],
      NOW,
    )

    const byId = new Map(queue.rows.map((row) => [row.orderId, row]))
    assert.equal(byId.get('a')?.chasesDue, 1) // 24h passed, 72h not
    assert.equal(byId.get('b')?.chasesDue, 2) // both due
    assert.equal(queue.summary.chasesOverdue, 1) // only b is short one chase
  })

  it('reports no chases due on our own side of the loop', () => {
    const [row] = buildProofQueue([order({ stateEnteredAt: hoursAgo(200) })], NOW).rows
    assert.equal(row?.chasesDue, 0)
  })
})

describe('the summary is what the dashboard tile reads', () => {
  it('separates our backlog from the customer’s', () => {
    const queue = buildProofQueue(
      [
        order({ orderId: 'a', stateEnteredAt: hoursAgo(30) }),
        order({ orderId: 'b', stateEnteredAt: hoursAgo(19) }),
        order({ orderId: 'c', state: S.PROOF_SENT, stateEnteredAt: hoursAgo(5) }),
        order({ orderId: 'd', state: S.PROOF_SENT, stateEnteredAt: hoursAgo(5) }),
        order({ orderId: 'e', state: S.PROOF_SENT, stateEnteredAt: hoursAgo(5) }),
      ],
      NOW,
    )

    // The failure this guards: a single "proofing: 5" count that tells the
    // workshop it has five items of work when three are in somebody's inbox.
    assert.equal(queue.summary.awaitingUs, 2)
    assert.equal(queue.summary.awaitingCustomer, 3)
    assert.equal(queue.summary.breached, 1)
    assert.equal(queue.summary.dueSoon, 1)
  })
})

describe('batch review (§38.3)', () => {
  const forty = Array.from({ length: 40 }, (_, index) =>
    order({
      orderId: `order_${String(index).padStart(2, '0')}`,
      stateEnteredAt: hoursAgo(40 - index),
      state: index % 2 === 0 ? S.AWAITING_PROOF : S.PROOF_SENT,
    }),
  )

  it('offers only rows the reviewer can actually action', () => {
    const queue = buildProofQueue(forty, NOW)
    const batch = selectReviewBatch(queue, 10)

    assert.equal(batch.length, 10)
    // Every id in the batch is one of the even-indexed `awaiting_proof` rows.
    const actionable = new Set(
      queue.rows.filter((row) => row.waitingOn === PROOF_WAITING_ON.US).map((row) => row.orderId),
    )
    assert.equal(batch.every((id) => actionable.has(id)), true)
  })

  it('returns fewer than asked rather than padding with unactionable rows', () => {
    const queue = buildProofQueue([order({ state: S.PROOF_SENT })], NOW)
    assert.deepEqual(selectReviewBatch(queue, 10), [])
  })

  it('refuses a nonsensical batch size', () => {
    const queue = buildProofQueue(forty, NOW)
    assert.throws(() => selectReviewBatch(queue, 0), OperationsDataError)
    assert.throws(() => selectReviewBatch(queue, 2.5), OperationsDataError)
  })
})

describe('configuration is refused when it would make the warning meaningless', () => {
  it('rejects a due-soon fraction outside (0, 1]', () => {
    assert.throws(
      () => buildProofQueue([], NOW, { ...DEFAULT_PROOF_QUEUE_CONFIG, dueSoonFraction: 0 }),
      OperationsDataError,
    )
    assert.throws(
      () => buildProofQueue([], NOW, { ...DEFAULT_PROOF_QUEUE_CONFIG, dueSoonFraction: 1.5 }),
      OperationsDataError,
    )
  })
})
