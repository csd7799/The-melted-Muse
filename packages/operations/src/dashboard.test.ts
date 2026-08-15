/**
 * The Melted Muse — The founder dashboard (§34.4)
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  PENDING_EFFECTS_URGENT_AT,
  TILE_TONES,
  buildDashboard,
  formatBasisPoints,
  type DashboardInput,
} from './dashboard.ts'
import { ratio } from './reports.ts'

const NOW = '2026-10-20T08:30:00.000Z'

function input(overrides: Partial<DashboardInput> = {}): DashboardInput {
  return {
    now: NOW,
    proofQueue: {
      awaitingUs: 0,
      awaitingCustomer: 0,
      breached: 0,
      dueSoon: 0,
      chasesOverdue: 0,
      rankedOnAgeOnly: 0,
    },
    exceptions: { critical: 0, high: 0, normal: 0, total: 0 },
    toDespatch: 0,
    lowStockVariants: 0,
    today: { orders: 0, netRevenueMinor: 0 },
    attachRate: ratio(0, 0),
    pendingEffects: {},
    ...overrides,
  }
}

const tile = (dashboard: ReturnType<typeof buildDashboard>, id: string) =>
  dashboard.tiles.find((candidate) => candidate.id === id)

describe('§34.4 — the dashboard is the morning briefing, not the safety net', () => {
  it('marks every tile with whether it also alerts', () => {
    // The rule from TECHNICAL_ARCHITECTURE.md §13: operational signals are
    // "alerting, not display". A tile that is the ONLY copy of a problem means
    // failure detection is somebody remembering to open a tab.
    const dashboard = buildDashboard(input())

    assert.equal(tile(dashboard, 'proofs_owed')?.alsoAlerts, true)
    assert.equal(tile(dashboard, 'exceptions')?.alsoAlerts, true)
    assert.equal(tile(dashboard, 'low_stock')?.alsoAlerts, true)
    assert.equal(tile(dashboard, 'revenue_today')?.alsoAlerts, false)
  })

  it('puts work above money', () => {
    // The top-left cell is the most valuable space on the screen and revenue
    // requires no action. Ordering is the decision, so it is asserted.
    const ids = buildDashboard(input()).tiles.map((candidate) => candidate.id)

    assert.deepEqual(ids.slice(0, 3), ['proofs_owed', 'proofs_awaiting_customer', 'exceptions'])
    assert.equal(ids.at(-1), 'revenue_today')
  })

  it('gives every tile somewhere to go', () => {
    // A count nobody can drill into is trivia.
    assert.equal(
      buildDashboard(input()).tiles.every((candidate) => candidate.href.startsWith('/')),
      true,
    )
  })
})

describe('tone is spent sparingly, or it stops meaning anything', () => {
  it('is quiet when nothing is wrong', () => {
    const dashboard = buildDashboard(input())
    assert.equal(dashboard.tiles.every((candidate) => candidate.tone === TILE_TONES.OK), true)
    assert.equal(dashboard.needsAttention, false)
  })

  it('goes urgent on a breached proof, not merely on a busy queue', () => {
    const busy = buildDashboard(
      input({ proofQueue: { ...input().proofQueue, awaitingUs: 12 } }),
    )
    const late = buildDashboard(
      input({ proofQueue: { ...input().proofQueue, awaitingUs: 12, breached: 1 } }),
    )

    assert.equal(tile(busy, 'proofs_owed')?.tone, TILE_TONES.ATTENTION)
    assert.equal(tile(late, 'proofs_owed')?.tone, TILE_TONES.URGENT)
    assert.equal(busy.needsAttention, false)
    assert.equal(late.needsAttention, true)
  })

  it('goes urgent on a critical exception', () => {
    const dashboard = buildDashboard(
      input({ exceptions: { critical: 1, high: 0, normal: 4, total: 5 } }),
    )
    assert.equal(tile(dashboard, 'exceptions')?.tone, TILE_TONES.URGENT)
    assert.equal(tile(dashboard, 'exceptions')?.detail, '1 critical')
  })

  it('treats a handful of queued effects as the dispatcher working, and a pile as it failing', () => {
    const few = buildDashboard(input({ pendingEffects: { send_proof: 3 } }))
    const many = buildDashboard(
      input({ pendingEffects: { refund_payment: PENDING_EFFECTS_URGENT_AT } }),
    )

    assert.equal(tile(few, 'pending_effects')?.tone, TILE_TONES.ATTENTION)
    assert.equal(tile(many, 'pending_effects')?.tone, TILE_TONES.URGENT)
    // The topic matters more than the count: a stalled refund queue is money
    // that never moved on an order whose audit log says it did.
    assert.equal(tile(many, 'pending_effects')?.detail, 'Mostly refund_payment')
  })
})

describe('a rate with no denominator is not rendered as a number', () => {
  it('says so on the tile subtitle', () => {
    assert.equal(tile(buildDashboard(input()), 'orders_today')?.detail, 'No attach rate yet')
  })

  it('formats a real rate as whole percent', () => {
    const dashboard = buildDashboard(input({ attachRate: ratio(3, 4) }))
    assert.equal(tile(dashboard, 'orders_today')?.detail, '75% personalised')
    assert.equal(formatBasisPoints(1234), '12%')
  })
})

describe('a count that could not be read is not rendered as zero', () => {
  it('keeps the low-stock tile null and amber rather than zero and quiet', () => {
    // "Low stock: 0" is a well-stocked shop. "We could not reach inventory" is a
    // shop about to oversell. The tile must not let those look alike.
    const unknown = buildDashboard(input({ lowStockVariants: null }))
    const fine = buildDashboard(input({ lowStockVariants: 0 }))

    assert.equal(tile(unknown, 'low_stock')?.value, null)
    assert.equal(tile(unknown, 'low_stock')?.tone, TILE_TONES.ATTENTION)
    assert.match(tile(unknown, 'low_stock')?.detail ?? '', /Not available/)

    assert.equal(tile(fine, 'low_stock')?.value, 0)
    assert.equal(tile(fine, 'low_stock')?.tone, TILE_TONES.OK)
  })
})

describe('the sums it does perform', () => {
  it('totals pending effects across topics', () => {
    const dashboard = buildDashboard(
      input({ pendingEffects: { send_proof: 2, refund_payment: 3, notify_customer: 1 } }),
    )
    assert.equal(tile(dashboard, 'pending_effects')?.value, 6)
  })

  it('carries the supplied instant through rather than reading a clock', () => {
    assert.equal(buildDashboard(input()).generatedAt, NOW)
  })
})
