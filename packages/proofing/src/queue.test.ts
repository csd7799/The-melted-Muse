/**
 * E5.5 — batch and grid review.
 *
 * The invariant the whole suite circles: **a bulk action must never send
 * something a person would have stopped had they seen it alone.** Everything
 * else here is arrangement.
 *
 * Ranking is deliberately untested here — it belongs to `@tmm/operations` and
 * duplicating its assertions would create a second definition of the §38.3 rule
 * that drifts the first time either is tuned. What *is* asserted is that this
 * package does not reorder what it is given.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { FLAG_SEVERITIES, FLAG_CODES, type ProofFlag } from './flags.ts'
import {
  BATCH_HOLD_CODES,
  MAX_GRID_SIZE,
  buildGrids,
  planBatch,
  summariseBatch,
  type QueueItem,
} from './queue.ts'
import { PROOF_STATUSES } from './types.ts'

const blocking: ProofFlag = {
  code: FLAG_CODES.ASSET_NOT_CLEAN,
  severity: FLAG_SEVERITIES.BLOCKING,
  areaId: 'area_photo',
  message: 'unscanned',
  detail: {},
}

const advisory: ProofFlag = {
  code: FLAG_CODES.RESOLUTION_BORDERLINE,
  severity: FLAG_SEVERITIES.ADVISORY,
  areaId: 'area_photo',
  message: 'soft',
  detail: {},
}

function item(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    proofId: 'prf_1',
    orderId: 'ord_1',
    orderLineItemId: 'oli_1',
    templateId: 'tpl_mug',
    artefactType: 'print_raster',
    status: PROOF_STATUSES.AWAITING_REVIEW,
    round: 1,
    generatedAt: '2026-11-02T08:00:00.000Z',
    flags: [],
    ...overrides,
  }
}

describe('buildGrids', () => {
  it('groups by template and round, so a grid is comparable work', () => {
    const grids = buildGrids([
      item({ proofId: 'a', templateId: 'tpl_mug', round: 1 }),
      item({ proofId: 'b', templateId: 'tpl_candle', round: 1 }),
      item({ proofId: 'c', templateId: 'tpl_mug', round: 1 }),
    ])

    assert.equal(grids.length, 2)
    assert.deepEqual(grids[0]?.map((entry) => entry.proofId), ['a', 'c'])
    assert.deepEqual(grids[1]?.map((entry) => entry.proofId), ['b'])
  })

  it('separates rounds of the same template — they are read differently', () => {
    const grids = buildGrids([
      item({ proofId: 'a', round: 1 }),
      item({ proofId: 'b', round: 2 }),
    ])

    assert.equal(grids.length, 2)
  })

  it('does not reorder its input — the ranking already happened upstream', () => {
    // Deliberately "wrong" order. If this package sorted, the assertion below
    // would flip, and the §38.3 decision made in @tmm/operations would have been
    // silently overridden by a grouping convenience.
    const grids = buildGrids([
      item({ proofId: 'z' }),
      item({ proofId: 'a' }),
      item({ proofId: 'm' }),
    ])

    assert.deepEqual(grids[0]?.map((entry) => entry.proofId), ['z', 'a', 'm'])
  })

  it('puts the group containing the most urgent item first', () => {
    const grids = buildGrids([
      item({ proofId: 'urgent', templateId: 'tpl_candle' }),
      item({ proofId: 'later', templateId: 'tpl_mug' }),
    ])

    assert.equal(grids[0]?.[0]?.proofId, 'urgent')
  })

  it('splits a group larger than the grid size', () => {
    const many = Array.from({ length: MAX_GRID_SIZE + 3 }, (_, index) =>
      item({ proofId: `p${index}` }),
    )
    const grids = buildGrids(many)

    assert.equal(grids.length, 2)
    assert.equal(grids[0]?.length, MAX_GRID_SIZE)
    assert.equal(grids[1]?.length, 3)
  })

  it('refuses a nonsensical grid size', () => {
    assert.throws(() => buildGrids([item()], 0), RangeError)
    assert.throws(() => buildGrids([item()], 1.5), RangeError)
  })

  it('returns nothing for an empty queue rather than one empty grid', () => {
    assert.deepEqual(buildGrids([]), [])
  })
})

describe('planBatch — it partitions, it does not filter', () => {
  it('lets a clean proof through', () => {
    const plan = planBatch({ items: [item({ flags: [advisory] })], maxRound: 3 })

    assert.equal(plan.proceed.length, 1)
    assert.deepEqual(plan.held, [])
  })

  it('holds a blocking flag and says which proof', () => {
    const plan = planBatch({ items: [item({ proofId: 'bad', flags: [blocking] })], maxRound: 3 })

    assert.deepEqual(plan.proceed, [])
    assert.equal(plan.held[0]?.proofId, 'bad')
    assert.equal(plan.held[0]?.code, BATCH_HOLD_CODES.BLOCKING_FLAG)
  })

  it('does not hold on an advisory flag — advisory means look, not stop', () => {
    assert.equal(planBatch({ items: [item({ flags: [advisory] })], maxRound: 3 }).proceed.length, 1)
  })

  it('holds a proof whose template drifted, and names the fields', () => {
    const plan = planBatch({
      items: [item({ driftedFields: ['printSpec.safeMarginMm'] })],
      maxRound: 3,
    })

    assert.equal(plan.held[0]?.code, BATCH_HOLD_CODES.TEMPLATE_DRIFT)
    assert.match(plan.held[0]?.message ?? '', /safeMarginMm/)
  })

  it('ignores an empty drift array', () => {
    assert.equal(planBatch({ items: [item({ driftedFields: [] })], maxRound: 3 }).proceed.length, 1)
  })

  it('holds a proof that moved between the render and the button', () => {
    const plan = planBatch({
      items: [item({ status: PROOF_STATUSES.SENT })],
      maxRound: 3,
    })

    assert.equal(plan.held[0]?.code, BATCH_HOLD_CODES.NOT_ACTIONABLE)
  })

  it('holds the final round, because §37.3 escalation is a judgement about a person', () => {
    const plan = planBatch({ items: [item({ round: 3 })], maxRound: 3 })

    assert.deepEqual(plan.proceed, [])
    assert.equal(plan.held[0]?.code, BATCH_HOLD_CODES.FINAL_ROUND)
  })

  it('accounts for every item — nothing is lost between proceed and held', () => {
    const items = [
      item({ proofId: 'a' }),
      item({ proofId: 'b', flags: [blocking] }),
      item({ proofId: 'c', round: 3 }),
      item({ proofId: 'd', status: PROOF_STATUSES.APPROVED }),
      item({ proofId: 'e', driftedFields: ['areas.area_name'] }),
    ]
    const plan = planBatch({ items, maxRound: 3 })

    // The property that makes "38 sent, 2 held" a true sentence.
    assert.equal(plan.proceed.length + plan.held.length, items.length)

    const accounted = new Set([
      ...plan.proceed.map((entry) => entry.proofId),
      ...plan.held.map((hold) => hold.proofId),
    ])
    assert.deepEqual([...accounted].sort(), ['a', 'b', 'c', 'd', 'e'])
  })

  it('preserves the caller\'s order among those proceeding', () => {
    const plan = planBatch({
      items: [item({ proofId: 'z' }), item({ proofId: 'a' })],
      maxRound: 3,
    })

    assert.deepEqual(plan.proceed.map((entry) => entry.proofId), ['z', 'a'])
  })
})

describe('summariseBatch', () => {
  it('breaks the hold count down by reason', () => {
    const plan = planBatch({
      items: [
        item({ proofId: 'a' }),
        item({ proofId: 'b', flags: [blocking] }),
        item({ proofId: 'c', round: 3 }),
      ],
      maxRound: 3,
    })

    const summary = summariseBatch(plan)

    assert.equal(summary.proceeding, 1)
    assert.equal(summary.heldTotal, 2)
    assert.equal(summary.heldByCode[BATCH_HOLD_CODES.BLOCKING_FLAG], 1)
    assert.equal(summary.heldByCode[BATCH_HOLD_CODES.FINAL_ROUND], 1)
    assert.equal(summary.heldByCode[BATCH_HOLD_CODES.TEMPLATE_DRIFT], 0)
  })
})
