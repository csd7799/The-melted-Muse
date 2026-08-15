/**
 * The Melted Muse — The exception queue, tested against the week it matters
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_EXCEPTION_THRESHOLDS,
  EXCEPTION_CODES,
  SEVERITIES,
  buildExceptionQueue,
  classifyOrder,
  summariseExceptions,
} from './exceptions.ts'
import { OperationsDataError, REFERENCED_STATES as S, type OrderSnapshot } from './types.ts'

const NOW = '2026-10-20T12:00:00.000Z'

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
    stateEnteredAt: NOW,
    createdAt: NOW,
    ...overrides,
  }
}

/** `hours` before NOW, as an ISO instant. */
function hoursAgo(hours: number): string {
  return new Date(Date.parse(NOW) - hours * 3_600_000).toISOString()
}

const codesOf = (order: OrderSnapshot): string[] =>
  classifyOrder(order, NOW).map((exception) => exception.code)

describe('§36.1 — an exception is elapsed time against an obligation, not a state', () => {
  it('a proof owed for an hour is not an exception', () => {
    assert.deepEqual(codesOf(order({ stateEnteredAt: hoursAgo(1) })), [])
  })

  it('a proof owed for a day is critical — the customer cannot approve what they have not seen', () => {
    const exceptions = classifyOrder(order({ stateEnteredAt: hoursAgo(25) }), NOW)

    assert.deepEqual(
      exceptions.map((exception) => exception.code),
      [EXCEPTION_CODES.PROOF_OVERDUE],
    )
    assert.equal(exceptions[0]?.severity, SEVERITIES.CRITICAL)
    assert.equal(exceptions[0]?.hoursInState, 25)
    assert.equal(exceptions[0]?.allowedHours, DEFAULT_EXCEPTION_THRESHOLDS.proofSendHours)
  })

  it('fires exactly at the threshold, not an hour early and not an hour late', () => {
    const boundary = DEFAULT_EXCEPTION_THRESHOLDS.proofSendHours

    assert.deepEqual(codesOf(order({ stateEnteredAt: hoursAgo(boundary - 1) })), [])
    assert.deepEqual(codesOf(order({ stateEnteredAt: hoursAgo(boundary) })), [
      EXCEPTION_CODES.PROOF_OVERDUE,
    ])
  })

  it('rounds age DOWN, so 23h59m is not yet a 24-hour breach', () => {
    // Rounding up would raise the alert an hour early on every single order,
    // which is how a queue stops being believed.
    const almost = new Date(Date.parse(NOW) - (24 * 3_600_000 - 60_000)).toISOString()
    assert.deepEqual(codesOf(order({ stateEnteredAt: almost })), [])
  })
})

describe('§43.3 — silence only counts as an answer once both chases have gone out', () => {
  const silent = { state: S.PROOF_SENT, stateEnteredAt: hoursAgo(120) }

  it('does not flag a customer who has been chased once', () => {
    assert.deepEqual(codesOf(order({ ...silent, chaseAttemptsMade: 1 })), [])
  })

  it('flags the cut-off once both chases are recorded', () => {
    assert.deepEqual(codesOf(order({ ...silent, chaseAttemptsMade: 2 })), [
      EXCEPTION_CODES.PROOF_RESPONSE_OVERDUE,
    ])
  })

  it('does not flag before the response window, however many chases were sent', () => {
    assert.deepEqual(
      codesOf(order({ state: S.PROOF_SENT, stateEnteredAt: hoursAgo(80), chaseAttemptsMade: 2 })),
      [],
    )
  })
})

describe('§37.3 — three rounds is the bound, and the fourth is a phone call', () => {
  it('flags an order that has used its three rounds', () => {
    assert.ok(
      codesOf(order({ proofRoundsUsed: 3 })).includes(EXCEPTION_CODES.PROOF_ROUNDS_EXHAUSTED),
    )
  })

  it('does not flag two rounds', () => {
    assert.equal(
      codesOf(order({ proofRoundsUsed: 2 })).includes(EXCEPTION_CODES.PROOF_ROUNDS_EXHAUSTED),
      false,
    )
  })

  it('stops flagging once the order has shipped — history is not a problem', () => {
    assert.deepEqual(
      codesOf(order({ proofRoundsUsed: 3, state: S.SHIPPED, stateEnteredAt: hoursAgo(2) })),
      [],
    )
  })
})

describe('an order can be wrong in more than one way, and both are reported', () => {
  it('reports the round bound and the stall separately', () => {
    const codes = codesOf(
      order({ state: S.PROOF_APPROVED, proofRoundsUsed: 3, stateEnteredAt: hoursAgo(48) }),
    )

    // Collapsing these to the higher severity would lose the one that is
    // actually actionable — they are two different conversations.
    assert.deepEqual(codes.sort(), [
      EXCEPTION_CODES.PROOF_ROUNDS_EXHAUSTED,
      EXCEPTION_CODES.STALLED_IN_STATE,
    ].sort())
  })
})

describe('the generic stall', () => {
  it('escalates to high at twice the allowance', () => {
    const allowance = DEFAULT_EXCEPTION_THRESHOLDS.stallHours[S.READY_TO_PACK] ?? 0
    assert.ok(allowance > 0)

    const [normal] = classifyOrder(
      order({ state: S.READY_TO_PACK, stateEnteredAt: hoursAgo(allowance) }),
      NOW,
    )
    const [high] = classifyOrder(
      order({ state: S.READY_TO_PACK, stateEnteredAt: hoursAgo(allowance * 2) }),
      NOW,
    )

    assert.equal(normal?.severity, SEVERITIES.NORMAL)
    assert.equal(high?.severity, SEVERITIES.HIGH)
  })

  it('never fires for a state with no allowance', () => {
    // `delivered` is where an order is supposed to sit forever.
    assert.deepEqual(codesOf(order({ state: S.DELIVERED, stateEnteredAt: hoursAgo(10_000) })), [])
  })
})

describe('the queue is ordered so its tail gets worked', () => {
  it('sorts most severe first, then oldest first within a severity', () => {
    const queue = buildExceptionQueue(
      [
        order({ orderId: 'newer_critical', state: S.REMAKE, stateEnteredAt: hoursAgo(1) }),
        order({ orderId: 'older_critical', state: S.REMAKE, stateEnteredAt: hoursAgo(50) }),
        order({
          orderId: 'high',
          state: S.PAYMENT_FAILED,
          stateEnteredAt: hoursAgo(200),
          hasPersonalisedLine: false,
        }),
      ],
      NOW,
    )

    assert.deepEqual(
      queue.map((entry) => entry.order.orderId),
      ['older_critical', 'newer_critical', 'high'],
    )
  })

  it('is stable on order id, so the list does not reshuffle under the cursor', () => {
    const same = { state: S.REMAKE, stateEnteredAt: hoursAgo(5) }
    const queue = buildExceptionQueue(
      [order({ orderId: 'b', ...same }), order({ orderId: 'a', ...same })],
      NOW,
    )

    assert.deepEqual(queue.map((entry) => entry.order.orderId), ['a', 'b'])
  })

  it('omits orders with nothing wrong', () => {
    const queue = buildExceptionQueue([order({ stateEnteredAt: hoursAgo(1) })], NOW)
    assert.deepEqual(queue, [])
  })

  it('summarises by severity', () => {
    const queue = buildExceptionQueue(
      [
        order({ orderId: 'a', state: S.REMAKE, stateEnteredAt: hoursAgo(1) }),
        order({ orderId: 'b', state: S.REMAKE, stateEnteredAt: hoursAgo(2) }),
        order({
          orderId: 'c',
          state: S.PAYMENT_FAILED,
          stateEnteredAt: hoursAgo(3),
          hasPersonalisedLine: false,
        }),
      ],
      NOW,
    )

    assert.deepEqual(summariseExceptions(queue), {
      critical: 2,
      high: 1,
      normal: 0,
      total: 3,
    })
  })
})

describe('bad data is refused rather than filed under "not overdue"', () => {
  it('refuses an unparseable timestamp', () => {
    assert.throws(
      () => classifyOrder(order({ stateEnteredAt: 'yesterday' }), NOW),
      OperationsDataError,
    )
  })

  it('refuses a negative counter', () => {
    assert.throws(() => classifyOrder(order({ proofRoundsUsed: -1 }), NOW), OperationsDataError)
  })

  it('treats a future timestamp as zero hours rather than as negative age', () => {
    // Clock skew between two application instances, not an order that has aged
    // backwards. Clamping is what stops it sorting to the head of the queue.
    const future = new Date(Date.parse(NOW) + 3_600_000).toISOString()
    assert.deepEqual(codesOf(order({ stateEnteredAt: future })), [])
  })
})
