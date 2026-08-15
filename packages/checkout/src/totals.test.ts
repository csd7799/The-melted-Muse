/**
 * §18.1 / §43.4 — cart totalling.
 *
 * Two clusters matter more than the rest and are worth naming:
 *
 *   **The order of operations.** Shipping is decided on the discounted value.
 *   Get it backwards and a coupon that lifts a cart over the free-shipping
 *   threshold pays for the shipping twice — once by not charging it, once by
 *   discounting the goods that qualified for it.
 *
 *   **Discounts cannot make money.** A promotion stack worth more than the cart
 *   is a legitimate configuration; a negative grand total reaching Razorpay is a
 *   refund request.
 *
 * The per-line split of the order-level amounts is not tested here because it is
 * not here — see the note above `EMPTY_TOTALS`, and `apportion.test.ts` in
 * `@tmm/tax-invoice`.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { EMPTY_TOTALS, computeCartTotals } from './totals.ts'
import {
  CheckoutDataError,
  NO_GIFT_OPTIONS,
  type CartLine,
  type GiftOptions,
  type ShippingPolicy,
} from './types.ts'

const FREE_ABOVE_1000: ShippingPolicy = { flat_rate_minor: 7_900, free_above_minor: 100_000 }
const NO_FREE_SHIPPING: ShippingPolicy = { flat_rate_minor: 7_900, free_above_minor: null }

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    line_id: 'li_1',
    variant_id: 'var_candle',
    quantity: 1,
    unit_price_minor: 129_900,
    personalisation_minor: 0,
    design_id: null,
    hsn_code: '3406',
    gst_rate_bps: 1200,
    ...overrides
  }
}

function totalsFor(
  lines: readonly CartLine[],
  shipping: ShippingPolicy = NO_FREE_SHIPPING,
  gift: GiftOptions = NO_GIFT_OPTIONS,
  discounts: readonly { code: string; amount_minor: number }[] = [],
) {
  return computeCartTotals({ lines, shipping, gift, discounts })
}

describe('line arithmetic', () => {
  it('multiplies the unit total, not just the unit price', () => {
    const totals = totalsFor([
      line({ quantity: 3, unit_price_minor: 100_000, personalisation_minor: 15_000, design_id: 'des_1' }),
    ])

    assert.equal(totals.lines[0]?.unit_total_minor, 115_000)
    assert.equal(totals.lines[0]?.line_total_minor, 345_000)
    assert.equal(totals.items_minor, 345_000)
  })

  it('reports the personalisation share of the cart, multiplied out (§34 attach rate)', () => {
    const totals = totalsFor([
      line({ line_id: 'a', quantity: 2, personalisation_minor: 15_000, design_id: 'des_1' }),
      line({ line_id: 'b', quantity: 1 }),
    ])

    assert.equal(totals.personalisation_minor, 30_000)
  })

  it('refuses a surcharge with no design behind it (G2 — the cart↔design contract)', () => {
    assert.throws(
      () => totalsFor([line({ personalisation_minor: 15_000, design_id: null })]),
      CheckoutDataError,
    )
  })

  it('refuses a fractional paisa anywhere (§43.4)', () => {
    assert.throws(() => totalsFor([line({ unit_price_minor: 129_900.5 })]), CheckoutDataError)
    assert.throws(
      () => totalsFor([line({ personalisation_minor: 0.5, design_id: 'des_1' })]),
      CheckoutDataError,
    )
  })

  it('refuses a zero or fractional quantity', () => {
    assert.throws(() => totalsFor([line({ quantity: 0 })]), CheckoutDataError)
    assert.throws(() => totalsFor([line({ quantity: 1.5 })]), CheckoutDataError)
  })
})

describe('the order of operations: items → discount → shipping → gift wrap', () => {
  it('decides shipping on the DISCOUNTED value, not the gross', () => {
    // ₹1,050 of goods, ₹100 off. Gross clears the ₹1,000 threshold; net does not.
    const totals = totalsFor(
      [line({ unit_price_minor: 105_000 })],
      FREE_ABOVE_1000,
      NO_GIFT_OPTIONS,
      [{ code: 'WELCOME100', amount_minor: 10_000 }],
    )

    assert.equal(totals.shipping_minor, 7_900, 'the coupon must not also buy the shipping')
    assert.equal(totals.grand_total.amountMinor, 105_000 - 10_000 + 7_900)
  })

  it('gives free shipping at exactly the threshold', () => {
    const totals = totalsFor([line({ unit_price_minor: 100_000 })], FREE_ABOVE_1000)
    assert.equal(totals.shipping_minor, 0)
    assert.equal(totals.free_shipping_remaining_minor, null)
  })

  it('reports how far §18.1 progress has to go, in paise', () => {
    const totals = totalsFor([line({ unit_price_minor: 60_000 })], FREE_ABOVE_1000)
    assert.equal(totals.free_shipping_remaining_minor, 40_000)
  })

  it('has no free-shipping progress when there is no offer', () => {
    const totals = totalsFor([line()], NO_FREE_SHIPPING)
    assert.equal(totals.free_shipping_remaining_minor, null)
  })

  it('adds gift wrap after shipping, and only when it was bought', () => {
    const wrapped: GiftOptions = {
      gift_wrap: true,
      gift_wrap_price_minor: 9_900,
      gift_note: 'Happy Diwali',
      hide_invoice: true,
    }

    assert.equal(totalsFor([line()], NO_FREE_SHIPPING, wrapped).gift_wrap_minor, 9_900)
    assert.equal(
      totalsFor([line()], NO_FREE_SHIPPING, { ...wrapped, gift_wrap: false }).gift_wrap_minor,
      0,
      'an unbought wrap priced at ₹99 must not be charged',
    )
  })
})

describe('discounts cannot make money', () => {
  it('clamps a discount stack worth more than the cart', () => {
    const totals = totalsFor([line({ unit_price_minor: 30_000 })], NO_FREE_SHIPPING, NO_GIFT_OPTIONS, [
      { code: 'A', amount_minor: 20_000 },
      { code: 'B', amount_minor: 20_000 },
    ])

    assert.equal(totals.discount_minor, 30_000)
    assert.equal(totals.grand_total.amountMinor, 7_900, 'goods free, shipping still owed')
  })

  it('never produces a negative total — that reaches Razorpay as a refund request', () => {
    const totals = totalsFor([line({ unit_price_minor: 1 })], NO_FREE_SHIPPING, NO_GIFT_OPTIONS, [
      { code: 'HUGE', amount_minor: 10_000_000 },
    ])
    assert.ok(totals.grand_total.amountMinor >= 0)
  })

  it('refuses a negative discount — that is a surcharge wearing a coupon code', () => {
    assert.throws(
      () => totalsFor([line()], NO_FREE_SHIPPING, NO_GIFT_OPTIONS, [{ code: 'X', amount_minor: -100 }]),
      CheckoutDataError,
    )
  })
})

describe('an empty cart', () => {
  it('charges nothing, including shipping', () => {
    const totals = totalsFor([], FREE_ABOVE_1000)
    assert.equal(totals.grand_total.amountMinor, 0)
    assert.equal(totals.shipping_minor, 0)
    assert.equal(totals.free_shipping_remaining_minor, null)
  })

  it('matches the exported EMPTY_TOTALS the storefront renders', () => {
    const totals = totalsFor([], NO_FREE_SHIPPING)
    assert.deepEqual({ ...totals, lines: [...totals.lines] }, { ...EMPTY_TOTALS, lines: [] })
  })
})
