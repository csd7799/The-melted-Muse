/**
 * §30.4 — the GST arithmetic.
 *
 * The block that earns its keep is **the two invariants**, asserted across a
 * range rather than at hand-picked amounts. Both failures are silent:
 *
 *   - taxable + tax ≠ inclusive → the invoice does not tie to the payment, and
 *     surfaces as a nightly reconciliation discrepancy with no order attached.
 *   - CGST ≠ SGST → visibly wrong to anyone who reads the invoice, and wrong on
 *     the return.
 *
 * They conflict on an odd number of paise, which is roughly half of all amounts.
 * The range test is what proves the resolution actually holds.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  GST_RATES,
  allocateOrderLevelAmounts,
  assertRate,
  splitTaxInclusive,
  summariseByHsn,
} from './gst.ts'
import { SUPPLY_TYPES, TaxDataError } from './place-of-supply.ts'

const INTRA = SUPPLY_TYPES.INTRA_STATE
const INTER = SUPPLY_TYPES.INTER_STATE

describe('tax is extracted from a GST-inclusive price, not added to a net one', () => {
  it('extracts 18% out of ₹1,180 to give ₹1,000 taxable', () => {
    const split = splitTaxInclusive({ inclusive_minor: 118_000, rate_bps: 1_800, supply_type: INTER })

    assert.equal(split.taxable_minor, 100_000)
    assert.equal(split.igst_minor, 18_000)
    assert.equal(split.cgst_minor, 0)
    assert.equal(split.sgst_minor, 0)
  })

  it('splits the same supply in half when it stays in the state', () => {
    const split = splitTaxInclusive({ inclusive_minor: 118_000, rate_bps: 1_800, supply_type: INTRA })

    assert.equal(split.taxable_minor, 100_000)
    assert.equal(split.cgst_minor, 9_000)
    assert.equal(split.sgst_minor, 9_000)
    assert.equal(split.igst_minor, 0)
  })

  it('leaves an exempt line entirely alone', () => {
    const split = splitTaxInclusive({ inclusive_minor: 50_000, rate_bps: 0, supply_type: INTRA })

    assert.equal(split.taxable_minor, 50_000)
    assert.equal(split.tax_minor, 0)
  })
})

describe('the two invariants, across every amount in a range', () => {
  for (const rate of GST_RATES) {
    it(`ties to the payment and halves cleanly at ${rate} bps, intra-state`, () => {
      for (let inclusive = 0; inclusive <= 2_000; inclusive += 1) {
        const split = splitTaxInclusive({
          inclusive_minor: inclusive,
          rate_bps: rate,
          supply_type: INTRA,
        })

        assert.equal(
          split.taxable_minor + split.tax_minor,
          inclusive,
          `lost or invented a paisa at ${inclusive} @ ${rate}bps`,
        )
        assert.equal(
          split.cgst_minor,
          split.sgst_minor,
          `CGST and SGST disagree at ${inclusive} @ ${rate}bps`,
        )
        assert.equal(split.cgst_minor + split.sgst_minor, split.tax_minor)
        assert.ok(split.taxable_minor >= 0 && split.tax_minor >= 0)
        assert.ok(Number.isInteger(split.cgst_minor), 'produced a fraction of a paisa')
      }
    })

    it(`ties to the payment at ${rate} bps, inter-state`, () => {
      for (let inclusive = 0; inclusive <= 2_000; inclusive += 1) {
        const split = splitTaxInclusive({
          inclusive_minor: inclusive,
          rate_bps: rate,
          supply_type: INTER,
        })

        assert.equal(split.taxable_minor + split.tax_minor, inclusive)
        assert.equal(split.igst_minor, split.tax_minor)
        assert.equal(split.cgst_minor, 0)
        assert.equal(split.sgst_minor, 0)
      }
    })
  }

  it('resolves the odd paisa by moving it into the taxable value, not into tax', () => {
    // 1180 paise @ 18% extracts to 1000 taxable / 180 tax — even, no adjustment.
    // 1181 extracts to taxable 1001, tax 180 — the round() already lands even.
    // 1185 is the interesting one: taxable 1004, tax 181, which is odd.
    const split = splitTaxInclusive({ inclusive_minor: 1_185, rate_bps: 1_800, supply_type: INTRA })

    assert.equal(split.tax_minor % 2, 0, 'the tax must be even to halve')
    assert.equal(split.taxable_minor + split.tax_minor, 1_185)
    assert.equal(split.cgst_minor, split.sgst_minor)
    assert.equal(
      split.taxable_minor,
      1_005,
      'the paisa moves into the taxable value; charging it as tax would invent tax the customer did not pay',
    )
  })
})

describe('the rate is a closed set', () => {
  it('refuses a rate that is not a GST rate', () => {
    assert.throws(() => assertRate(1_300, 'GST rate'), TaxDataError)
    assert.throws(
      () => splitTaxInclusive({ inclusive_minor: 100, rate_bps: 1_300, supply_type: INTRA }),
      TaxDataError,
    )
  })

  it('refuses a fractional rate', () => {
    assert.throws(() => assertRate(1_800.5, 'GST rate'), TaxDataError)
  })

  it('refuses a negative amount — a credit note is its own document', () => {
    assert.throws(
      () => splitTaxInclusive({ inclusive_minor: -100, rate_bps: 1_800, supply_type: INTRA }),
      TaxDataError,
    )
  })
})

describe('composite supply — shipping and gift wrap follow the goods', () => {
  it('splits an order-level charge across lines in proportion to value', () => {
    const adjustments = allocateOrderLevelAmounts({
      line_inclusive_minor: [300_000, 100_000],
      charges: [{ kind: 'shipping', amount_minor: 8_000 }],
      discount_minor: 0,
    })

    assert.deepEqual([...adjustments], [6_000, 2_000])
  })

  it('nets charges against the discount, and the whole allocation is exact', () => {
    const lines = [123_400, 45_600, 78_900]
    const adjustments = allocateOrderLevelAmounts({
      line_inclusive_minor: lines,
      charges: [
        { kind: 'shipping', amount_minor: 7_900 },
        { kind: 'gift_wrap', amount_minor: 9_900 },
      ],
      discount_minor: 10_000,
    })

    assert.equal(
      adjustments.reduce((a, b) => a + b, 0),
      7_900 + 9_900 - 10_000,
      'the allocation must move exactly what was charged and discounted, no more',
    )
  })

  it('ignores a zero charge rather than allocating nothing across everything', () => {
    const adjustments = allocateOrderLevelAmounts({
      line_inclusive_minor: [100, 100],
      charges: [{ kind: 'shipping', amount_minor: 0 }],
      discount_minor: 0,
    })

    assert.deepEqual([...adjustments], [0, 0])
  })

  it('refuses a discount larger than the lines — that means totals were computed elsewhere', () => {
    assert.throws(
      () =>
        allocateOrderLevelAmounts({
          line_inclusive_minor: [100],
          charges: [],
          discount_minor: 101,
        }),
      TaxDataError,
    )
  })

  it('refuses an invoice with no lines to allocate across', () => {
    assert.throws(
      () => allocateOrderLevelAmounts({ line_inclusive_minor: [], charges: [], discount_minor: 0 }),
      TaxDataError,
    )
  })
})

describe('the HSN summary', () => {
  const split = (inclusive: number, rate: number) =>
    splitTaxInclusive({ inclusive_minor: inclusive, rate_bps: rate, supply_type: INTRA })

  it('merges lines that share an HSN code and a rate', () => {
    const rows = summariseByHsn([
      { hsn_code: '3406', tax: split(118_000, 1_200) },
      { hsn_code: '3406', tax: split(118_000, 1_200) },
    ])

    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.taxable_minor, split(118_000, 1_200).taxable_minor * 2)
  })

  it('keeps the same HSN at two rates apart', () => {
    const rows = summariseByHsn([
      { hsn_code: '3406', tax: split(118_000, 1_200) },
      { hsn_code: '3406', tax: split(118_000, 1_800) },
    ])

    assert.equal(rows.length, 2, 'merging them gives a row whose tax does not follow its taxable value')
  })

  it('sorts, so two renders of one invoice are byte-identical', () => {
    const rows = summariseByHsn([
      { hsn_code: '6913', tax: split(1_000, 1_200) },
      { hsn_code: '3406', tax: split(1_000, 1_200) },
    ])

    assert.deepEqual(
      rows.map((row) => row.hsn_code),
      ['3406', '6913'],
    )
  })

  it('refuses a line with no HSN code', () => {
    assert.throws(() => summariseByHsn([{ hsn_code: '  ', tax: split(100, 0) }]), TaxDataError)
  })
})
