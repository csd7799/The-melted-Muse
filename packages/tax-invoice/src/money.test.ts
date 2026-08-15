/**
 * `apportion` — the parts always sum to the whole.
 *
 * This is the one rule in the package with no natural place to fail loudly. A
 * shipping allocation that is a paisa short produces an invoice that looks
 * entirely normal and does not reconcile, and the discrepancy surfaces days
 * later with nothing attached to it. So the property is asserted across a range
 * and across shapes, not at three hand-picked points.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { apportion, assertMinor } from './money.ts'
import { TaxDataError } from './place-of-supply.ts'

describe('apportion', () => {
  it('splits an amount that does not divide evenly', () => {
    const shares = apportion(100, [1, 1, 1])

    assert.equal(
      shares.reduce((a, b) => a + b, 0),
      100,
    )
    assert.deepEqual([...shares], [34, 33, 33], 'leftover paise go to the earliest lines, stably')
  })

  it('weights the split by line value', () => {
    assert.deepEqual([...apportion(1_000, [3_000, 1_000])], [750, 250])
  })

  it('sums exactly for every amount across an awkward weighting', () => {
    const weights = [7, 11, 13, 1]

    for (let amount = 0; amount <= 500; amount += 1) {
      const shares = apportion(amount, weights)

      assert.equal(
        shares.reduce((a, b) => a + b, 0),
        amount,
        `lost or invented a paisa at amount=${amount}`,
      )
      assert.ok(
        shares.every((share) => Number.isInteger(share) && share >= 0),
        `produced a non-integer or negative share at amount=${amount}`,
      )
    }
  })

  it('sums exactly across many lines, where the leftover is largest', () => {
    const weights = Array.from({ length: 17 }, (_, index) => index + 1)

    for (let amount = 0; amount <= 200; amount += 1) {
      assert.equal(
        apportion(amount, weights).reduce((a, b) => a + b, 0),
        amount,
      )
    }
  })

  it('spreads evenly when every weight is zero, rather than dividing by zero', () => {
    assert.deepEqual([...apportion(10, [0, 0, 0])], [4, 3, 3])
  })

  it('is deterministic — the same input twice gives the same split', () => {
    assert.deepEqual([...apportion(97, [5, 5, 5, 5])], [...apportion(97, [5, 5, 5, 5])])
  })

  it('refuses to apportion across nothing', () => {
    assert.throws(() => apportion(100, []), TaxDataError)
  })

  it('refuses negative amounts and negative weights', () => {
    assert.throws(() => apportion(-1, [1]), TaxDataError)
    assert.throws(() => apportion(100, [1, -1]), TaxDataError)
  })

  it('refuses a fractional paisa on either side', () => {
    assert.throws(() => apportion(100.5, [1]), TaxDataError)
    assert.throws(() => apportion(100, [1.5]), TaxDataError)
  })
})

describe('assertMinor', () => {
  it('accepts whole paise, including zero', () => {
    assert.doesNotThrow(() => assertMinor(0, 'amount'))
    assert.doesNotThrow(() => assertMinor(129_900, 'amount'))
  })

  it('refuses a float and anything beyond the safe integer range', () => {
    assert.throws(() => assertMinor(0.5, 'amount'), TaxDataError)
    assert.throws(() => assertMinor(Number.MAX_SAFE_INTEGER + 2, 'amount'), TaxDataError)
  })
})
