/**
 * The Melted Muse — order-level delivery promise tests (E6)
 *
 * The line-level engine is covered in `promise.test.ts`. This file covers the
 * fold that turns line promises into the one date §18.1's cart and §18.2's
 * checkout show — and every assertion here is about the fold being pessimistic
 * in the right direction.
 *
 * Run:
 *   node --test --experimental-strip-types packages/delivery-promise/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CAPABILITIES,
  DeliveryDataError,
  computeOrderPromise,
  deliveryCacheKey,
  leadTimeClass,
  type DeliveryPromise,
  type OrderLinePromise,
} from './index.ts'

/* ========================================================================== *
 * FIXTURES
 *
 * Line promises are written literally rather than produced by
 * `computeDeliveryPromise`. The fold is what is under test; building its input
 * through the engine would make a change of engine behaviour fail these tests
 * for a reason that has nothing to do with them.
 * ========================================================================== */

function serviceable(
  overrides: Partial<Extract<DeliveryPromise, { serviceable: true }>> = {},
): DeliveryPromise {
  return {
    serviceable: true,
    promisedDate: '2026-11-06',
    codAvailable: true,
    basis: {
      dispatchDate: '2026-11-03',
      transitDays: 3,
      productionLeadDays: 0,
      proofTurnaroundDays: 0,
      capacityConstrained: false,
    },
    ...overrides,
  }
}

function line(
  lineId: string,
  label: string,
  promise: DeliveryPromise = serviceable(),
): OrderLinePromise {
  return { lineId, label, promise }
}

describe('computeOrderPromise — the order arrives on its slowest line', () => {
  it('takes the latest date, not the first line’s and not an average', () => {
    const result = computeOrderPromise([
      line('l1', 'Amber & Oud Candle', serviceable({ promisedDate: '2026-11-04' })),
      line('l2', 'Embroidered Cushion', serviceable({ promisedDate: '2026-11-11' })),
      line('l3', 'Brass Wick Trimmer', serviceable({ promisedDate: '2026-11-05' })),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.promisedDate, '2026-11-11')
  })

  it('names the line that sets the date, so the cart can say why', () => {
    const result = computeOrderPromise([
      line('l1', 'Amber & Oud Candle', serviceable({ promisedDate: '2026-11-04' })),
      line('l2', 'Embroidered Cushion', serviceable({ promisedDate: '2026-11-11' })),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.deepEqual(result.slowestLine, { lineId: 'l2', label: 'Embroidered Cushion' })
  })

  it('reports every line’s own date, so the cart can mark the slow one', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle', serviceable({ promisedDate: '2026-11-04' })),
      line('l2', 'Cushion', serviceable({ promisedDate: '2026-11-11' })),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.deepEqual(result.lineDates, [
      { lineId: 'l1', label: 'Candle', promisedDate: '2026-11-04' },
      { lineId: 'l2', label: 'Cushion', promisedDate: '2026-11-11' },
    ])
  })

  it('a single line promises exactly what that line promised', () => {
    const result = computeOrderPromise([line('l1', 'Candle', serviceable({ promisedDate: '2026-11-04' }))])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.promisedDate, '2026-11-04')
    assert.equal(result.slowestLine.lineId, 'l1')
  })
})

describe('computeOrderPromise — COD is withdrawn by any one line (§20.1)', () => {
  it('is available only when every line allows it', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle', serviceable({ codAvailable: true })),
      line('l2', 'Cushion', serviceable({ codAvailable: true })),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.codAvailable, true)
  })

  it('one line without COD withdraws it from the order', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle', serviceable({ codAvailable: true })),
      line('l2', 'Personalised Cushion', serviceable({ codAvailable: false })),
      line('l3', 'Trimmer', serviceable({ codAvailable: true })),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.codAvailable, false)
  })
})

describe('computeOrderPromise — the festive signal survives the fold (§38.2)', () => {
  it('reports the EARLIEST missed festival, not the first line’s', () => {
    const result = computeOrderPromise([
      line(
        'l1',
        'Cushion',
        serviceable({
          promisedDate: '2026-11-20',
          basis: {
            dispatchDate: '2026-11-17',
            transitDays: 3,
            productionLeadDays: 4,
            proofTurnaroundDays: 2,
            capacityConstrained: false,
            missesFestiveDate: { date: '2026-11-08', name: 'Diwali' },
          },
        }),
      ),
      line(
        'l2',
        'Rakhi Set',
        serviceable({
          promisedDate: '2026-11-19',
          basis: {
            dispatchDate: '2026-11-16',
            transitDays: 3,
            productionLeadDays: 2,
            proofTurnaroundDays: 0,
            capacityConstrained: false,
            missesFestiveDate: { date: '2026-08-28', name: 'Raksha Bandhan' },
          },
        }),
      ),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    // The deadline they are closest to losing, not the one that happened to be
    // attached to the slowest line.
    assert.deepEqual(result.missesFestiveDate, { date: '2026-08-28', name: 'Raksha Bandhan' })
  })

  it('is absent when no line misses anything', () => {
    const result = computeOrderPromise([line('l1', 'Candle'), line('l2', 'Trimmer')])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.missesFestiveDate, undefined)
    assert.equal('missesFestiveDate' in result, false)
  })

  it('a capacity-constrained line makes the order capacity-constrained (§38.3)', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle'),
      line(
        'l2',
        'Cushion',
        serviceable({
          basis: {
            dispatchDate: '2026-11-17',
            transitDays: 3,
            productionLeadDays: 4,
            proofTurnaroundDays: 2,
            capacityConstrained: true,
          },
        }),
      ),
    ])

    assert.equal(result.serviceable, true)
    if (!result.serviceable) return
    assert.equal(result.capacityConstrained, true)
  })
})

describe('computeOrderPromise — an unpromisable line blocks the order', () => {
  it('one unserviceable line makes the whole order unserviceable', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle'),
      line('l2', 'Cushion', { serviceable: false, reason: 'pincode_not_serviceable' }),
    ])

    assert.equal(result.serviceable, false)
    if (result.serviceable) return
    assert.equal(result.reason, 'pincode_not_serviceable')
  })

  it('names the blocking lines, because removing one is the remedy (§33.2)', () => {
    const result = computeOrderPromise([
      line('l1', 'Candle'),
      line('l2', 'Cushion', { serviceable: false, reason: 'no_capacity_within_horizon' }),
      line('l3', 'Hamper', { serviceable: false, reason: 'no_capacity_within_horizon' }),
    ])

    assert.equal(result.serviceable, false)
    if (result.serviceable) return
    assert.deepEqual(result.blockingLines, [
      { lineId: 'l2', label: 'Cushion' },
      { lineId: 'l3', label: 'Hamper' },
    ])
  })

  it('prefers the pincode reason over the capacity one — it is the actionable one', () => {
    const result = computeOrderPromise([
      line('l1', 'Cushion', { serviceable: false, reason: 'no_capacity_within_horizon' }),
      line('l2', 'Hamper', { serviceable: false, reason: 'pincode_not_serviceable' }),
    ])

    assert.equal(result.serviceable, false)
    if (result.serviceable) return
    // A different address fixes a pincode; nothing the customer does fixes our
    // capacity, so sending them to edit an address would be a wasted instruction.
    assert.equal(result.reason, 'pincode_not_serviceable')
  })

  it('refuses an empty cart rather than inventing a date for nothing', () => {
    assert.throws(() => computeOrderPromise([]), DeliveryDataError)
  })
})

describe('leadTimeClass — §27.4’s cache key component', () => {
  it('collapses two different products with identical lead times onto one key', () => {
    const candle = { productionLeadDays: 0, proofTurnaroundDays: 0 }
    const diffuser = { productionLeadDays: 0, proofTurnaroundDays: 0 }

    assert.equal(leadTimeClass(candle), leadTimeClass(diffuser))
  })

  it('separates a stocked line from a personalised one', () => {
    assert.notEqual(
      leadTimeClass({ productionLeadDays: 0, proofTurnaroundDays: 0 }),
      leadTimeClass({ productionLeadDays: 3, proofTurnaroundDays: 2 }),
    )
  })

  it('is readable, because an unreadable key cannot be invalidated deliberately', () => {
    assert.equal(leadTimeClass({ productionLeadDays: 3, proofTurnaroundDays: 2 }), 'p3t2')
  })

  it('refuses a negative or fractional lead time', () => {
    assert.throws(
      () => leadTimeClass({ productionLeadDays: -1, proofTurnaroundDays: 0 }),
      DeliveryDataError,
    )
    assert.throws(
      () => leadTimeClass({ productionLeadDays: 0, proofTurnaroundDays: 1.5 }),
      DeliveryDataError,
    )
  })

  it('composes into a cache key that separates the capacity pools', () => {
    const shared = {
      pincode: '411001',
      leadTimeClass: leadTimeClass({ productionLeadDays: 3, proofTurnaroundDays: 2 }),
      personalised: true,
    }

    assert.notEqual(
      deliveryCacheKey({ ...shared, capability: CAPABILITIES.EMBROIDERY }),
      deliveryCacheKey({ ...shared, capability: CAPABILITIES.PRINT }),
    )
  })
})
