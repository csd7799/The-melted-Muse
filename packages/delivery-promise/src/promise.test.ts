/**
 * The Melted Muse — Delivery Promise tests (E6, I8)
 *
 * Improvement I8 puts this in the same coverage class as pricing, and it is the
 * right call: this is pure logic behind the document's #1 conversion barrier
 * (§16.1) and its #1 seasonal failure mode (§38.3), and every one of its inputs
 * is a number someone will change in a hurry during a festive week.
 *
 * Fixture week: 2026-11-02 is a Monday; 2026-11-08 is a Sunday.
 *
 * Run:
 *   node --test --experimental-strip-types packages/delivery-promise/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CAPABILITIES,
  DeliveryDataError,
  addDays,
  computeDeliveryPromise,
  dayOfWeek,
  deliveryCacheKey,
  isWorkingDay,
  nextWorkingDay,
  type CapacitySlot,
  type DeliveryPromiseInput,
  type WorkingCalendar,
} from './index.ts'

/* ========================================================================== *
 * FIXTURES
 * ========================================================================== */

/** Sundays off, plus one holiday on Thursday 2026-11-12. */
const calendar: WorkingCalendar = {
  weeklyOffDays: [0],
  holidays: ['2026-11-12'],
}

/** Capacity for every day of November 2026, `slots` per day for every capability. */
function capacityForNovember(slots: number): CapacitySlot[] {
  const rows: CapacitySlot[] = []
  for (let day = 1; day <= 30; day++) {
    const date = `2026-11-${String(day).padStart(2, '0')}`
    for (const capability of Object.values(CAPABILITIES)) {
      rows.push({ date, capability, slotsTotal: slots, slotsUsed: 0 })
    }
  }
  return rows
}

function input(overrides: Partial<DeliveryPromiseInput> = {}): DeliveryPromiseInput {
  return {
    placedOn: '2026-11-02', // Monday
    placedAtMinutes: 10 * 60, // 10:00, before the cut-off
    dispatchCutoffMinutes: 14 * 60, // 14:00 (§36.1)
    serviceability: { serviceable: true, transitDays: 3, codAvailable: true },
    calendar,
    productionLeadDays: 0,
    proofTurnaroundDays: 0,
    capability: null,
    capacity: capacityForNovember(10),
    ...overrides,
  }
}

function promised(overrides: Partial<DeliveryPromiseInput> = {}): string {
  const result = computeDeliveryPromise(input(overrides))
  assert.equal(result.serviceable, true)
  if (!result.serviceable) throw new Error('unreachable')
  return result.promisedDate
}

/* ========================================================================== *
 * THE BASICS
 * ========================================================================== */

describe('§12.2 — the promise is a date', () => {
  it('dispatches a stocked item the same working day and adds transit', () => {
    // Monday + 0 production, dispatch Monday, + 3 transit = Thursday.
    assert.equal(promised(), '2026-11-05')
  })

  it('returns the reason rather than a date when the pincode is not serviceable', () => {
    const result = computeDeliveryPromise(
      input({ serviceability: { serviceable: false, transitDays: 0, codAvailable: false } }),
    )
    assert.equal(result.serviceable, false)
    if (result.serviceable) return
    assert.equal(result.reason, 'pincode_not_serviceable')
  })

  it('carries COD availability through from serviceability, never from the client', () => {
    const result = computeDeliveryPromise(
      input({ serviceability: { serviceable: true, transitDays: 2, codAvailable: false } }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.codAvailable, false)
  })
})

describe('§36.1 — the daily dispatch cut-off', () => {
  it('starts tomorrow for an order placed after the cut-off', () => {
    // 14:30 > 14:00 → dispatch Tuesday, + 3 = Friday.
    assert.equal(promised({ placedAtMinutes: 14 * 60 + 30 }), '2026-11-06')
  })

  it('still dispatches today at one minute before the cut-off', () => {
    assert.equal(promised({ placedAtMinutes: 14 * 60 - 1 }), '2026-11-05')
  })

  it('treats the cut-off minute itself as too late', () => {
    // Ambiguous in §36.1; the conservative reading is the one that does not
    // promise a dispatch the workshop may already have closed for.
    assert.equal(promised({ placedAtMinutes: 14 * 60 }), '2026-11-06')
  })
})

describe('working days and closures', () => {
  it('never dispatches on a Sunday', () => {
    // Saturday 2026-11-07, after cut-off → Sunday, which is not a working day →
    // dispatch Monday 2026-11-09, + 3 = Thursday 2026-11-12.
    const date = promised({ placedOn: '2026-11-07', placedAtMinutes: 15 * 60 })
    assert.equal(date, '2026-11-12')
    assert.equal(dayOfWeek('2026-11-09'), 1)
  })

  it('skips a holiday when scheduling production', () => {
    // Production of 2 days from Wednesday 2026-11-11: Wednesday, then Thursday
    // is a holiday, so Friday. Dispatch Friday 13th, + 3 = Monday 16th.
    const date = promised({
      placedOn: '2026-11-11',
      productionLeadDays: 2,
      capability: CAPABILITIES.POUR,
    })
    assert.equal(date, '2026-11-16')
  })
})

/* ========================================================================== *
 * §21.4 — CAPACITY GATING, the mechanism §38.3 says must survive Diwali
 * ========================================================================== */

describe('§21.4 — production capacity gates the date', () => {
  it('waits for the first day with a free slot', () => {
    // Monday and Tuesday are full; Wednesday has room.
    const capacity = capacityForNovember(10).map((slot) =>
      slot.date === '2026-11-02' || slot.date === '2026-11-03'
        ? { ...slot, slotsUsed: slot.slotsTotal }
        : slot,
    )
    const result = computeDeliveryPromise(
      input({ productionLeadDays: 1, capability: CAPABILITIES.EMBROIDERY, capacity }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.basis.dispatchDate, '2026-11-04')
    assert.equal(result.basis.capacityConstrained, true)
    assert.equal(result.promisedDate, '2026-11-07')
  })

  it('reports capacityConstrained = false when nothing was waiting', () => {
    const result = computeDeliveryPromise(
      input({ productionLeadDays: 1, capability: CAPABILITIES.POUR }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.basis.capacityConstrained, false)
  })

  it('gates on the right capability — a full print queue does not delay a pour', () => {
    const capacity = capacityForNovember(10).map((slot) =>
      slot.capability === CAPABILITIES.PRINT
        ? { ...slot, slotsUsed: slot.slotsTotal }
        : slot,
    )
    assert.equal(
      promised({ productionLeadDays: 1, capability: CAPABILITIES.POUR, capacity }),
      promised({ productionLeadDays: 1, capability: CAPABILITIES.POUR }),
    )
  })

  it('treats a day with NO capacity row as closed, not as unlimited', () => {
    // The §38.3 failure mode: capacity is planned for the days someone thought
    // about. The days nobody thought about must not accept work.
    const result = computeDeliveryPromise(
      input({
        productionLeadDays: 1,
        capability: CAPABILITIES.POUR,
        capacity: [],
        maxSearchDays: 10,
      }),
    )
    assert.equal(result.serviceable, false)
    if (result.serviceable) return
    assert.equal(result.reason, 'no_capacity_within_horizon')
  })

  it('gives up rather than promising a date beyond the search horizon', () => {
    const result = computeDeliveryPromise(
      input({
        productionLeadDays: 5,
        capability: CAPABILITIES.POUR,
        capacity: capacityForNovember(10).map((slot) => ({
          ...slot,
          slotsUsed: slot.slotsTotal,
        })),
        maxSearchDays: 20,
      }),
    )
    assert.equal(result.serviceable, false)
  })
})

/* ========================================================================== *
 * PERSONALISATION
 * ========================================================================== */

describe('the proof loop is on the critical path', () => {
  it('adds the proof turnaround allowance in calendar days', () => {
    // Monday + 2 calendar days = Wednesday, production 1 day Wednesday,
    // dispatch Wednesday, + 3 = Saturday.
    assert.equal(
      promised({
        proofTurnaroundDays: 2,
        productionLeadDays: 1,
        capability: CAPABILITIES.EMBROIDERY,
      }),
      '2026-11-07',
    )
  })

  it('promises a personalised item later than the same item unpersonalised', () => {
    const plain = promised({ productionLeadDays: 1, capability: CAPABILITIES.PRINT })
    const personalised = promised({
      productionLeadDays: 1,
      capability: CAPABILITIES.PRINT,
      proofTurnaroundDays: 3,
    })
    assert.ok(personalised > plain, `${personalised} should be after ${plain}`)
  })

  it('exposes the breakdown, so staff can answer "why that date?"', () => {
    const result = computeDeliveryPromise(
      input({
        proofTurnaroundDays: 2,
        productionLeadDays: 3,
        capability: CAPABILITIES.EMBROIDERY,
      }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.basis.proofTurnaroundDays, 2)
    assert.equal(result.basis.productionLeadDays, 3)
    assert.equal(result.basis.transitDays, 3)
    assert.ok(result.basis.dispatchDate < result.promisedDate)
  })
})

/* ========================================================================== *
 * §38.2 — FESTIVE DATES
 * ========================================================================== */

describe('§38.2 — festive dates are stated, not hidden', () => {
  it('flags a promise that lands after the festival', () => {
    const result = computeDeliveryPromise(
      input({ festiveDates: [{ date: '2026-11-04', name: 'Diwali' }] }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.promisedDate, '2026-11-05')
    assert.equal(result.basis.missesFestiveDate?.name, 'Diwali')
  })

  it('does not flag a promise that arrives in time', () => {
    const result = computeDeliveryPromise(
      input({ festiveDates: [{ date: '2026-11-20', name: 'Diwali' }] }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.basis.missesFestiveDate, undefined)
  })

  it('treats arriving on the festival day itself as in time', () => {
    const result = computeDeliveryPromise(
      input({ festiveDates: [{ date: '2026-11-05', name: 'Diwali' }] }),
    )
    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.basis.missesFestiveDate, undefined)
  })
})

/* ========================================================================== *
 * BAD DATA STOPS THE REQUEST
 * ========================================================================== */

describe('bad data throws rather than producing a plausible date', () => {
  it('rejects a malformed date', () => {
    assert.throws(() => computeDeliveryPromise(input({ placedOn: '02-11-2026' })), DeliveryDataError)
  })

  it('rejects a date that does not exist', () => {
    assert.throws(() => computeDeliveryPromise(input({ placedOn: '2026-02-30' })), DeliveryDataError)
  })

  it('rejects negative or fractional day counts', () => {
    assert.throws(() => computeDeliveryPromise(input({ productionLeadDays: -1 })), DeliveryDataError)
    assert.throws(() => computeDeliveryPromise(input({ proofTurnaroundDays: 1.5 })), DeliveryDataError)
  })

  it('refuses production that consumes no capacity pool', () => {
    assert.throws(
      () => computeDeliveryPromise(input({ productionLeadDays: 2, capability: null })),
      DeliveryDataError,
    )
  })
})

/* ========================================================================== *
 * CALENDAR HELPERS
 * ========================================================================== */

describe('calendar arithmetic', () => {
  it('crosses month and year boundaries', () => {
    assert.equal(addDays('2026-11-30', 1), '2026-12-01')
    assert.equal(addDays('2026-12-31', 1), '2027-01-01')
    assert.equal(addDays('2027-01-01', -1), '2026-12-31')
  })

  it('handles a leap day', () => {
    assert.equal(addDays('2028-02-28', 1), '2028-02-29')
    assert.equal(addDays('2028-02-29', 1), '2028-03-01')
  })

  it('knows a Sunday is not a working day', () => {
    assert.equal(isWorkingDay('2026-11-08', calendar), false)
    assert.equal(nextWorkingDay('2026-11-08', calendar, 30), '2026-11-09')
  })

  it('throws rather than looping forever if every day is a holiday', () => {
    const closed: WorkingCalendar = { weeklyOffDays: [0, 1, 2, 3, 4, 5, 6], holidays: [] }
    assert.throws(() => nextWorkingDay('2026-11-02', closed, 30), DeliveryDataError)
  })
})

describe('§27.4 — the cache key', () => {
  it('shares one entry across products with the same lead-time class', () => {
    const a = deliveryCacheKey({
      pincode: '400001',
      leadTimeClass: 'made_to_order_3d',
      capability: CAPABILITIES.POUR,
      personalised: true,
    })
    const b = deliveryCacheKey({
      pincode: '400001',
      leadTimeClass: 'made_to_order_3d',
      capability: CAPABILITIES.POUR,
      personalised: true,
    })
    assert.equal(a, b)
  })

  it('does not share an entry across pincodes or personalisation', () => {
    const base = {
      pincode: '400001',
      leadTimeClass: 'stocked',
      capability: null,
      personalised: false,
    } as const
    assert.notEqual(deliveryCacheKey(base), deliveryCacheKey({ ...base, pincode: '110001' }))
    assert.notEqual(deliveryCacheKey(base), deliveryCacheKey({ ...base, personalised: true }))
  })
})
