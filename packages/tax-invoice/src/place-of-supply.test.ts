/**
 * §30.4 — place of supply.
 *
 * One fact decides the shape of every tax line, the rate is identical either
 * way, and so nothing about a wrong answer is visible until GSTR-1. Hence the
 * two tests that look almost trivial: the destination decides, and the state
 * code is a two-character string with its leading zero intact.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  GST_STATE_CODES,
  SUPPLY_TYPES,
  TaxDataError,
  assertGstStateCode,
  determinePlaceOfSupply,
  isGstStateCode,
} from './place-of-supply.ts'

describe('the destination decides, not the billing address', () => {
  it('is intra-state when the seller and the ship-to state match', () => {
    const result = determinePlaceOfSupply({
      seller_state_code: GST_STATE_CODES.KARNATAKA,
      ship_to_state_code: GST_STATE_CODES.KARNATAKA,
    })

    assert.equal(result.supply_type, SUPPLY_TYPES.INTRA_STATE)
    assert.equal(result.place_of_supply, GST_STATE_CODES.KARNATAKA)
  })

  it('is inter-state, and the place of supply is where the parcel goes', () => {
    const result = determinePlaceOfSupply({
      seller_state_code: GST_STATE_CODES.KARNATAKA,
      ship_to_state_code: GST_STATE_CODES.KERALA,
    })

    assert.equal(result.supply_type, SUPPLY_TYPES.INTER_STATE)
    assert.equal(
      result.place_of_supply,
      GST_STATE_CODES.KERALA,
      'a Delhi customer sending a gift to Kerala is an inter-state supply — the parcel says so',
    )
  })
})

describe('the state code is a string with its leading zero', () => {
  it('keeps Delhi as 07', () => {
    assert.equal(GST_STATE_CODES.DELHI, '07')
    assert.ok(isGstStateCode('07'))
  })

  it('refuses the same code without its zero', () => {
    assert.equal(isGstStateCode('7'), false)
    assert.throws(() => assertGstStateCode('7', 'The ship-to state'), TaxDataError)
  })

  it('refuses a state name, a number, and an unassigned code', () => {
    assert.throws(() => assertGstStateCode('Karnataka', 'state'), TaxDataError)
    assert.throws(() => assertGstStateCode('', 'state'), TaxDataError)
    assert.throws(() => assertGstStateCode('99', 'state'), TaxDataError)
  })

  it('refuses to guess when the seller state is unknown, rather than defaulting', () => {
    assert.throws(
      () =>
        determinePlaceOfSupply({
          seller_state_code: 'KA',
          ship_to_state_code: GST_STATE_CODES.KERALA,
        }),
      TaxDataError,
    )
  })

  it('has no duplicate codes in the table', () => {
    const codes = Object.values(GST_STATE_CODES)
    assert.equal(new Set(codes).size, codes.length)
  })
})
