import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  WEIGHT_SLAB_GRAMS,
  billableWeightGrams,
  chooseRate,
  volumetricWeightGrams,
} from './rates.ts'
import { ShippingInputError, type CourierRate } from './types.ts'

function rate(overrides: Partial<CourierRate> = {}): CourierRate {
  return {
    courier_id: 'c1',
    courier_name: 'Courier One',
    freight_minor: 8_000,
    estimated_days: 3,
    supports_cod: true,
    rating: 4.2,
    is_surface: true,
    ...overrides,
  }
}

describe('billable weight — a hamper is large and light, which is the whole point', () => {
  it('bills the volumetric weight when it exceeds the actual', () => {
    // A 30×25×20 cm hamper is 3 kg volumetric and weighs 900 g.
    const dimensions = { length_cm: 30, breadth_cm: 25, height_cm: 20 }

    assert.equal(volumetricWeightGrams(dimensions), 3_000)
    assert.equal(billableWeightGrams(900, dimensions), 3_000)
  })

  it('bills the actual weight when it exceeds the volumetric', () => {
    const dimensions = { length_cm: 10, breadth_cm: 10, height_cm: 10 }

    assert.equal(volumetricWeightGrams(dimensions), 200)
    assert.equal(billableWeightGrams(1_200, dimensions), 1_200)
  })

  it('rounds up to the courier’s slab, because that is how they bill', () => {
    const dimensions = { length_cm: 10, breadth_cm: 10, height_cm: 10 }

    assert.equal(billableWeightGrams(505, dimensions), 550)
    assert.equal(billableWeightGrams(500, dimensions), 500)
    assert.equal(billableWeightGrams(501, dimensions) % WEIGHT_SLAB_GRAMS, 0)
  })

  it('refuses a missing dimension rather than quoting a zero-volume parcel', () => {
    assert.throws(
      () => volumetricWeightGrams({ length_cm: 30, breadth_cm: 0, height_cm: 20 }),
      (error: unknown) => error instanceof ShippingInputError && /under-quotes/.test(error.message),
    )
  })

  it('refuses a non-positive actual weight', () => {
    assert.throws(
      () => billableWeightGrams(0, { length_cm: 1, breadth_cm: 1, height_cm: 1 }),
      ShippingInputError,
    )
  })
})

describe('chooseRate — the promised date outranks the freight cost', () => {
  const requirement = { days_available: 3, requires_cod: false, min_rating: null }

  it('takes the cheapest courier that can make the date', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'slow_cheap', freight_minor: 6_000, estimated_days: 5 }),
        rate({ courier_id: 'ontime', freight_minor: 8_000, estimated_days: 3 }),
        rate({ courier_id: 'fast_dear', freight_minor: 15_000, estimated_days: 1 }),
      ],
      requirement,
    )

    assert.equal(selection.chosen?.courier_id, 'ontime')
    assert.equal(selection.compromised, false)
  })

  it('will not save ₹18 by missing the promise', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'cheap_late', freight_minor: 6_200, estimated_days: 4 }),
        rate({ courier_id: 'ontime', freight_minor: 8_000, estimated_days: 3 }),
      ],
      requirement,
    )

    assert.equal(selection.chosen?.courier_id, 'ontime')
  })

  it('flags a compromise when nothing can make the date, and takes the fastest', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'cheap_slow', freight_minor: 5_000, estimated_days: 7 }),
        rate({ courier_id: 'dear_quick', freight_minor: 20_000, estimated_days: 5 }),
      ],
      requirement,
    )

    assert.equal(selection.chosen?.courier_id, 'dear_quick')
    assert.equal(selection.compromised, true)
    assert.ok(selection.compromised && selection.shortfall_days === 2)
  })

  it('drops couriers that cannot carry COD when COD is required', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'prepaid_only', freight_minor: 5_000, supports_cod: false }),
        rate({ courier_id: 'cod_ok', freight_minor: 9_000, supports_cod: true }),
      ],
      { ...requirement, requires_cod: true },
    )

    assert.equal(selection.chosen?.courier_id, 'cod_ok')
  })

  it('returns nothing, with a reason, when no courier can carry COD', () => {
    const selection = chooseRate([rate({ supports_cod: false })], {
      ...requirement,
      requires_cod: true,
    })

    assert.equal(selection.chosen, null)
    assert.ok(!selection.compromised && /§20.1/.test(selection.reason))
  })

  it('applies a minimum rating but does not punish an unrated courier for being new', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'bad', freight_minor: 4_000, rating: 2.1 }),
        rate({ courier_id: 'new', freight_minor: 6_000, rating: null }),
      ],
      { ...requirement, min_rating: 3.5 },
    )

    assert.equal(selection.chosen?.courier_id, 'new')
  })

  it('is deterministic, so a retried booking books the same courier', () => {
    const rates = [
      rate({ courier_id: 'b', courier_name: 'Bravo', freight_minor: 8_000, rating: 4 }),
      rate({ courier_id: 'a', courier_name: 'Alpha', freight_minor: 8_000, rating: 4 }),
    ]

    assert.equal(
      chooseRate(rates, requirement).chosen?.courier_id,
      chooseRate([...rates].reverse(), requirement).chosen?.courier_id,
    )
  })

  it('breaks a price tie on the better performance score', () => {
    const selection = chooseRate(
      [
        rate({ courier_id: 'meh', freight_minor: 8_000, rating: 3.1 }),
        rate({ courier_id: 'good', freight_minor: 8_000, rating: 4.8 }),
      ],
      requirement,
    )

    assert.equal(selection.chosen?.courier_id, 'good')
  })
})
