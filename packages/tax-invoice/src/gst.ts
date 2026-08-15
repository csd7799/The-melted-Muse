/**
 * §30.4 / §43.4 — the GST arithmetic.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TAX IS EXTRACTED, NOT ADDED
 *
 * `@tmm/checkout` fixes prices as **GST-inclusive**: ₹1,299 on the product page
 * is ₹1,299 at the payment screen, because an Indian checkout that adds 18% at
 * the last step loses the cart. The consequence lands here — the taxable value
 * is back-computed out of the amount the customer actually paid:
 *
 *     taxable = inclusive × 10000 / (10000 + rate_bps)
 *     tax     = inclusive − taxable
 *
 * That direction is not interchangeable with adding tax to a net price. Adding
 * 18% to ₹1,100.85 and extracting 18% from ₹1,299 differ by a paisa often
 * enough to matter across a year of invoices.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * TWO INVARIANTS, BOTH LOAD-BEARING, AND THEY FIGHT
 *
 *   **(1) The invoice must tie to the payment.** taxable + tax must equal the
 *   inclusive amount, exactly, per line and in total. A rupee that reaches
 *   Razorpay but not the invoice is a reconciliation discrepancy every night
 *   (§11.3) and an unanswerable question during an audit.
 *
 *   **(2) CGST must equal SGST.** They are two halves of one rate. An invoice
 *   printing ₹58.51 CGST and ₹58.50 SGST is visibly wrong to anyone who reads it,
 *   and it is wrong on the return.
 *
 * When the extracted tax is an odd number of paise — roughly half of all amounts
 * — both cannot hold on the naive split. The resolution is inside
 * `splitTaxInclusive`: move a single paisa out of tax and into the **taxable
 * value**, so the tax is even and halves cleanly. The inclusive total is
 * untouched, the two halves are equal, and the taxable value is the thing that
 * absorbs the paisa — which understates nothing and charges the customer no tax
 * they did not pay.
 */

import { apportion, assertMinor, type MinorUnits } from './money.ts'
import { SUPPLY_TYPES, TaxDataError, type SupplyType } from './place-of-supply.ts'

/**
 * A GST rate in **basis points**. 5% is `500`; 18% is `1800`.
 *
 * Basis points rather than a percentage float, for the same reason money is
 * paise: 0.18 is not exactly representable, and 5,000 invoices multiplied by an
 * inexact rate drift. An integer rate over an integer amount is exact
 * arithmetic all the way to the paisa.
 */
export type RateBps = number

/**
 * The GST rates a supply may legally carry. Nothing outside this set is a rate.
 *
 * A closed set because an invoice line at 13% is not an unusual product, it is a
 * data-entry error — and it will pass every other check in the system and fail
 * only when the return is filed. Cess and the 0.25%/3% bullion rates are absent
 * deliberately: this catalogue cannot contain those goods, and adding a value
 * here should be a decision someone makes on purpose.
 */
export const GST_RATES: readonly RateBps[] = Object.freeze([0, 50, 1200, 1800, 2800])

export function assertRate(rate: RateBps, what: string): void {
  if (!Number.isInteger(rate)) {
    throw new TaxDataError(`${what} is ${rate} bps, which is not a whole number of basis points.`)
  }
  if (!GST_RATES.includes(rate)) {
    throw new TaxDataError(
      `${what} is ${rate} bps. Legal rates are ${GST_RATES.join(', ')} bps (0%, 0.5%, 12%, 18%, ` +
        '28%). A rate outside that set passes every check in this system and fails at the return.',
    )
  }
}

/** One line's tax, split the way its supply type requires. */
export type TaxSplit = {
  /** The GST-inclusive amount the customer paid for this line. Authoritative. */
  readonly inclusive_minor: MinorUnits
  /** Back-computed from `inclusive_minor`. Carries the odd-paisa adjustment. */
  readonly taxable_minor: MinorUnits
  readonly rate_bps: RateBps
  /** Zero on an inter-state supply. */
  readonly cgst_minor: MinorUnits
  /** Zero on an inter-state supply. Always equal to `cgst_minor`. */
  readonly sgst_minor: MinorUnits
  /** Zero on an intra-state supply. */
  readonly igst_minor: MinorUnits
  /** `cgst + sgst + igst`. Exactly `inclusive_minor − taxable_minor`. */
  readonly tax_minor: MinorUnits
}

/**
 * Extract the tax out of a GST-inclusive amount and split it.
 *
 * Guarantees, both asserted in the test suite for every amount across a range:
 *   - `taxable_minor + tax_minor === inclusive_minor`
 *   - `cgst_minor === sgst_minor` on an intra-state supply
 */
export function splitTaxInclusive(input: {
  readonly inclusive_minor: MinorUnits
  readonly rate_bps: RateBps
  readonly supply_type: SupplyType
}): TaxSplit {
  const { inclusive_minor, rate_bps, supply_type } = input

  assertMinor(inclusive_minor, 'Tax-inclusive amount')
  if (inclusive_minor < 0) {
    throw new TaxDataError(
      'Tax-inclusive amount is negative. A credit note is issued as its own positive-valued ' +
        'document referencing the original (§30.4); it is not an invoice with a minus sign.',
    )
  }
  assertRate(rate_bps, 'GST rate')

  // Exempt goods. Return early rather than divide by a denominator of 10000 and
  // rely on the arithmetic collapsing correctly — it does, but a zero-rate line
  // is common enough that its behaviour should be visible rather than inferred.
  if (rate_bps === 0) {
    return {
      inclusive_minor,
      taxable_minor: inclusive_minor,
      rate_bps,
      cgst_minor: 0,
      sgst_minor: 0,
      igst_minor: 0,
      tax_minor: 0,
    }
  }

  // Half-up on the taxable value; the tax is then whatever is left, so the two
  // always sum to the inclusive amount however the rounding fell.
  let taxable_minor = Math.round((inclusive_minor * 10_000) / (10_000 + rate_bps))
  let tax_minor = inclusive_minor - taxable_minor

  if (supply_type === SUPPLY_TYPES.INTRA_STATE && tax_minor % 2 !== 0) {
    // Invariant (2). One paisa moves from tax to taxable value so the halves are
    // equal. Taxable rises rather than falls: the alternative rounds tax *up*,
    // charging a paisa of tax the customer did not pay on an amount that is
    // fixed. See the header.
    taxable_minor += 1
    tax_minor -= 1
  }

  if (supply_type === SUPPLY_TYPES.INTRA_STATE) {
    const half = tax_minor / 2
    return {
      inclusive_minor,
      taxable_minor,
      rate_bps,
      cgst_minor: half,
      sgst_minor: half,
      igst_minor: 0,
      tax_minor,
    }
  }

  return {
    inclusive_minor,
    taxable_minor,
    rate_bps,
    cgst_minor: 0,
    sgst_minor: 0,
    igst_minor: tax_minor,
    tax_minor,
  }
}

/* ── Composite supply: shipping and gift wrap ─────────────────────────────── */

/**
 * A charge levied once on the whole order, which must nevertheless be taxed per
 * line. Shipping and gift wrap are both this.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY SHIPPING IS NOT A LINE WITH ITS OWN RATE
 *
 * Delivery is not sold separately here; it is ancillary to the goods, which
 * makes the order a **composite supply**. A composite supply is taxed at the
 * rate of its principal supply — the goods — not at a rate of its own. An
 * invoice that puts freight on a line at 18% next to candles at 12% has invented
 * a taxable service the business does not provide.
 *
 * A cart with two rates in it therefore has to *split* the shipping between them
 * in proportion to value, and that split has to be exact to the paisa or the
 * invoice stops tying to the payment. Which is what `apportion` in `money.ts` is
 * for, and why there is exactly one implementation of it in the system.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export type OrderLevelCharge = {
  /** `shipping` or `gift_wrap`. Printed on the invoice as an allocation, not a line. */
  readonly kind: 'shipping' | 'gift_wrap'
  readonly amount_minor: MinorUnits
}

/**
 * Spread order-level charges and the order-level discount across lines, in
 * proportion to line value.
 *
 * Returns one adjustment per line, in the order given. Discounts come back
 * negative; charges positive. The caller adds them to the line's inclusive
 * amount before extracting tax — so the tax follows the money, which is the
 * whole point.
 */
export function allocateOrderLevelAmounts(input: {
  readonly line_inclusive_minor: readonly MinorUnits[]
  readonly charges: readonly OrderLevelCharge[]
  readonly discount_minor: MinorUnits
}): readonly MinorUnits[] {
  const { line_inclusive_minor, charges, discount_minor } = input

  if (line_inclusive_minor.length === 0) {
    throw new TaxDataError('An invoice with no lines has nothing to allocate charges across.')
  }

  const adjustments = line_inclusive_minor.map(() => 0)

  for (const charge of charges) {
    assertMinor(charge.amount_minor, `Order-level ${charge.kind}`)
    if (charge.amount_minor < 0) {
      throw new TaxDataError(`Order-level ${charge.kind} is negative.`)
    }
    if (charge.amount_minor === 0) continue

    apportion(charge.amount_minor, line_inclusive_minor).forEach((share, index) => {
      adjustments[index] = (adjustments[index] ?? 0) + share
    })
  }

  if (discount_minor > 0) {
    const total = line_inclusive_minor.reduce((running, value) => running + value, 0)
    if (discount_minor > total) {
      throw new TaxDataError(
        `The order-level discount (${discount_minor}) exceeds the line total (${total}). ` +
          '`computeCartTotals` clamps it; an unclamped figure reaching the invoice means the ' +
          'totals were computed somewhere else.',
      )
    }
    apportion(discount_minor, line_inclusive_minor).forEach((share, index) => {
      adjustments[index] = (adjustments[index] ?? 0) - share
    })
  }

  return adjustments
}

/* ── The HSN summary ──────────────────────────────────────────────────────── */

/**
 * One row of the HSN-wise summary a tax invoice must carry (§30.4).
 *
 * Grouped by `(hsn_code, rate_bps)` rather than by HSN alone: the same code can
 * legitimately appear at two rates when a rate change straddles an order, and
 * merging those rows produces a summary whose tax does not follow from its
 * taxable value.
 */
export type HsnSummaryRow = {
  readonly hsn_code: string
  readonly rate_bps: RateBps
  readonly taxable_minor: MinorUnits
  readonly cgst_minor: MinorUnits
  readonly sgst_minor: MinorUnits
  readonly igst_minor: MinorUnits
}

export function summariseByHsn(
  lines: readonly { readonly hsn_code: string; readonly tax: TaxSplit }[],
): readonly HsnSummaryRow[] {
  const rows = new Map<string, HsnSummaryRow>()

  for (const line of lines) {
    if (line.hsn_code.trim() === '') {
      throw new TaxDataError(
        'A line has no HSN code. §30.4 requires one per product on a tax invoice, and the ' +
          'catalogue publish gate is where a missing code should have been caught.',
      )
    }

    const key = `${line.hsn_code}::${line.tax.rate_bps}`
    const existing = rows.get(key)

    rows.set(key, {
      hsn_code: line.hsn_code,
      rate_bps: line.tax.rate_bps,
      taxable_minor: (existing?.taxable_minor ?? 0) + line.tax.taxable_minor,
      cgst_minor: (existing?.cgst_minor ?? 0) + line.tax.cgst_minor,
      sgst_minor: (existing?.sgst_minor ?? 0) + line.tax.sgst_minor,
      igst_minor: (existing?.igst_minor ?? 0) + line.tax.igst_minor,
    })
  }

  // Sorted so two renders of the same invoice are byte-identical — a PDF that
  // reorders its own summary between generations is one nobody can diff.
  return [...rows.values()].sort((a, b) =>
    a.hsn_code === b.hsn_code ? a.rate_bps - b.rate_bps : a.hsn_code < b.hsn_code ? -1 : 1,
  )
}
