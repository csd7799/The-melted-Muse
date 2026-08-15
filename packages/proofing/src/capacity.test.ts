/**
 * E5.10 — production capacity.
 *
 * The rule the whole file protects, borrowed from `@tmm/delivery-promise` and
 * enforced on the write side here: **a date with no capacity row has no
 * capacity, not infinite capacity.** The opposite default is how a festive week
 * quietly over-promises.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CAPACITY_REFUSAL_CODES,
  assertCapacityRow,
  capabilitiesForLine,
  consumeCapacity,
  firstDateWithCapacity,
  indexCapacity,
  releaseCapacity,
  remainingSlots,
  toDeliveryPromiseSlots,
  type CapacityRow,
} from './capacity.ts'
import { ProofingDataError } from './types.ts'

const rows: CapacityRow[] = [
  { date: '2026-11-02', capability: 'pour', slotsTotal: 20, slotsUsed: 18 },
  { date: '2026-11-02', capability: 'print', slotsTotal: 100, slotsUsed: 10 },
  { date: '2026-11-03', capability: 'pour', slotsTotal: 20, slotsUsed: 0 },
  { date: '2026-11-03', capability: 'print', slotsTotal: 100, slotsUsed: 0 },
]

describe('capabilitiesForLine', () => {
  it('books the pour as well as the print for a candle', () => {
    // The case that makes this function necessary. A candle's label is a
    // print_vector artefact, but the pour is the scarce thing.
    assert.deepEqual(
      capabilitiesForLine({ artefactType: 'print_vector', requiresPour: true }),
      ['pour', 'print'],
    )
  })

  it('books only print for a mug', () => {
    assert.deepEqual(
      capabilitiesForLine({ artefactType: 'print_raster', requiresPour: false }),
      ['print'],
    )
  })

  it('books embroidery for a teddy', () => {
    assert.deepEqual(
      capabilitiesForLine({ artefactType: 'embroidery_stitch', requiresPour: false }),
      ['embroidery'],
    )
  })

  it('books only the pour for a plain candle with nothing personalised', () => {
    assert.deepEqual(capabilitiesForLine({ artefactType: null, requiresPour: true }), ['pour'])
  })

  it('books nothing for a stocked item', () => {
    assert.deepEqual(capabilitiesForLine({ artefactType: null, requiresPour: false }), [])
  })
})

describe('reading', () => {
  it('reports an unplanned day as zero, never as unlimited', () => {
    const index = indexCapacity(rows)

    assert.equal(remainingSlots(index, '2026-11-02', 'pour'), 2)
    assert.equal(remainingSlots(index, '2026-11-04', 'pour'), 0)
    assert.equal(remainingSlots(index, '2026-11-02', 'embroidery'), 0)
  })

  it('refuses two rows for the same day and capability', () => {
    // The table is unique on (date, capability); two rows is two answers to
    // "how many can we make on Thursday".
    assert.throws(() => indexCapacity([...rows, rows[0] as CapacityRow]), ProofingDataError)
  })

  it('refuses a row with more used than total', () => {
    // Not a state to tolerate: it means two transitions decremented the same row
    // without serialising, and every date promised from it afterwards is wrong.
    assert.throws(
      () =>
        assertCapacityRow({
          date: '2026-11-02',
          capability: 'pour',
          slotsTotal: 5,
          slotsUsed: 6,
        }),
      ProofingDataError,
    )
  })

  it('refuses malformed dates, capabilities and counts', () => {
    assert.throws(
      () => assertCapacityRow({ date: '2/11/2026', capability: 'pour', slotsTotal: 1, slotsUsed: 0 }),
      ProofingDataError,
    )
    assert.throws(
      () =>
        assertCapacityRow({
          date: '2026-11-02',
          capability: 'kiln' as never,
          slotsTotal: 1,
          slotsUsed: 0,
        }),
      ProofingDataError,
    )
    assert.throws(
      () =>
        assertCapacityRow({
          date: '2026-11-02',
          capability: 'pour',
          slotsTotal: 1.5,
          slotsUsed: 0,
        }),
      ProofingDataError,
    )
  })
})

describe('consumeCapacity', () => {
  it('books every pool the line needs', () => {
    const decision = consumeCapacity({
      rows,
      date: '2026-11-03',
      capabilities: ['pour', 'print'],
      units: 1,
    })

    assert.equal(decision.ok, true)
    assert.deepEqual(decision.ok ? decision.rows : null, [
      { date: '2026-11-03', capability: 'pour', slotsTotal: 20, slotsUsed: 1 },
      { date: '2026-11-03', capability: 'print', slotsTotal: 100, slotsUsed: 1 },
    ])
  })

  it('books nothing at all when one pool is full', () => {
    // All or nothing. A half-booked line has consumed print capacity another
    // order could have used, for work that is not happening that day.
    const decision = consumeCapacity({
      rows,
      date: '2026-11-02',
      capabilities: ['pour', 'print'],
      units: 5,
    })

    assert.equal(decision.ok, false)
    assert.equal(decision.ok === false ? decision.code : null, CAPACITY_REFUSAL_CODES.EXHAUSTED)
    assert.equal(decision.ok === false ? decision.capability : null, 'pour')
  })

  it('refuses an unplanned day rather than creating a row', () => {
    const decision = consumeCapacity({
      rows,
      date: '2026-11-09',
      capabilities: ['pour'],
      units: 1,
    })

    assert.equal(decision.ok === false ? decision.code : null, CAPACITY_REFUSAL_CODES.UNPLANNED_DAY)
  })

  it('books exactly to the limit', () => {
    const decision = consumeCapacity({
      rows,
      date: '2026-11-02',
      capabilities: ['pour'],
      units: 2,
    })

    assert.equal(decision.ok, true)
    assert.equal(decision.ok ? decision.rows[0]?.slotsUsed : null, 20)
  })

  it('does not mutate the rows it was given', () => {
    const before = JSON.stringify(rows)
    consumeCapacity({ rows, date: '2026-11-03', capabilities: ['pour'], units: 1 })
    assert.equal(JSON.stringify(rows), before)
  })

  it('refuses a non-positive unit count', () => {
    assert.throws(
      () => consumeCapacity({ rows, date: '2026-11-03', capabilities: ['pour'], units: 0 }),
      ProofingDataError,
    )
  })
})

describe('releaseCapacity', () => {
  it('gives slots back on a cancellation', () => {
    const decision = releaseCapacity({
      rows,
      date: '2026-11-02',
      capabilities: ['pour'],
      units: 3,
    })

    assert.equal(decision.ok ? decision.rows[0]?.slotsUsed : null, 15)
  })

  it('refuses to go below zero, because that is one cancellation processed twice', () => {
    const decision = releaseCapacity({
      rows,
      date: '2026-11-03',
      capabilities: ['pour'],
      units: 1,
    })

    assert.equal(decision.ok, false)
    assert.match(decision.ok === false ? decision.message : '', /below\s+zero/)
  })

  it('refuses to release against a day that no longer exists', () => {
    const decision = releaseCapacity({
      rows,
      date: '2026-12-25',
      capabilities: ['pour'],
      units: 1,
    })

    assert.equal(decision.ok === false ? decision.code : null, CAPACITY_REFUSAL_CODES.UNPLANNED_DAY)
  })
})

describe('firstDateWithCapacity', () => {
  it('skips a full day and finds the next one that fits', () => {
    assert.equal(
      firstDateWithCapacity({
        rows,
        from: '2026-11-02',
        capabilities: ['pour', 'print'],
        units: 5,
      }),
      '2026-11-03',
    )
  })

  it('returns the first day when it already fits', () => {
    assert.equal(
      firstDateWithCapacity({ rows, from: '2026-11-02', capabilities: ['print'], units: 5 }),
      '2026-11-02',
    )
  })

  it('returns null rather than inventing a date beyond the horizon', () => {
    assert.equal(
      firstDateWithCapacity({
        rows,
        from: '2026-11-02',
        capabilities: ['embroidery'],
        units: 1,
        maxDays: 10,
      }),
      null,
    )
  })

  it('refuses a malformed start date', () => {
    assert.throws(
      () => firstDateWithCapacity({ rows, from: 'tomorrow', capabilities: ['pour'], units: 1 }),
      ProofingDataError,
    )
  })
})

describe('toDeliveryPromiseSlots', () => {
  it('hands the promise engine the same rows, validated', () => {
    // §21.4: the date shown on the PDP is the date enforced at checkout. One
    // adapter, in one place, is what keeps that true.
    const slots = toDeliveryPromiseSlots(rows)

    assert.deepEqual(slots, rows)
    assert.notEqual(slots[0], rows[0])
  })

  it('refuses to hand over a row it would not accept itself', () => {
    assert.throws(
      () =>
        toDeliveryPromiseSlots([
          { date: '2026-11-02', capability: 'pour', slotsTotal: 1, slotsUsed: 4 },
        ]),
      ProofingDataError,
    )
  })
})
