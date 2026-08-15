/**
 * §30.4 — the tax invoice itself, and the credit note that reverses it.
 *
 * This file assembles what the other three produce: a place of supply
 * (`place-of-supply.ts`), a per-line tax split (`gst.ts`) and a serial number
 * (`sequence.ts`). It owns one thing of its own — **the invariant that ties the
 * document to the payment**:
 *
 *     Σ line inclusive amounts  ===  the amount the customer was charged
 *     Σ taxable + Σ tax         ===  that same amount
 *
 * Both are asserted here rather than trusted, because the failure is silent. An
 * invoice that is a rupee short of the payment looks completely normal, passes
 * review, and surfaces as a nightly reconciliation discrepancy (§11.3) that
 * nobody can trace back to the order that caused it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE DELIBERATELY DOES NOT DO
 *
 * **It does not allocate the number.** `buildInvoice` takes the ordinal as an
 * input. Allocation needs a row lock and belongs in the compliance service; a
 * pure function that appeared to allocate one would be the most dangerous thing
 * in this package.
 *
 * **It does not decide whether the invoice travels with the parcel.** §8.1's
 * `hide_invoice` is a *packing* instruction — the document is still issued,
 * still numbered, still filed, and is emailed to the buyer instead of printed
 * for the box. An invoice suppressed because the order was a gift would be a gap
 * in the series, which is the one thing this package exists to prevent. The flag
 * is carried through on the document so the packing slip can read it, and it
 * changes nothing about the invoice's own existence.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { apportion, type MinorUnits } from './money.ts'
import {
  allocateOrderLevelAmounts,
  splitTaxInclusive,
  summariseByHsn,
  type HsnSummaryRow,
  type OrderLevelCharge,
  type RateBps,
  type TaxSplit,
} from './gst.ts'
import {
  TaxDataError,
  determinePlaceOfSupply,
  type GstStateCode,
  type SupplyType,
} from './place-of-supply.ts'
import {
  DOCUMENT_SERIES,
  financialYearOf,
  formatDocumentNumber,
  type FinancialYear,
  type IsoDate,
} from './sequence.ts'

/** One line as it arrives from the order. Every amount is GST-inclusive. */
export type InvoiceLineInput = {
  readonly line_id: string
  /** What appears in the description column. Product name, plus personalisation if any. */
  readonly description: string
  readonly hsn_code: string
  readonly quantity: number
  /** Variant price plus personalisation surcharge, per unit, inclusive of GST. */
  readonly unit_inclusive_minor: MinorUnits
  readonly gst_rate_bps: RateBps
}

/** One line as it appears on the document. */
export type InvoiceLine = {
  readonly line_id: string
  readonly description: string
  readonly hsn_code: string
  readonly quantity: number
  readonly unit_inclusive_minor: MinorUnits
  /** `unit × quantity`, before any share of order-level charges or discount. */
  readonly gross_inclusive_minor: MinorUnits
  /**
   * This line's share of shipping, gift wrap and the order discount. Signed:
   * negative when the discount outweighs the charges.
   */
  readonly adjustment_minor: MinorUnits
  /** `gross + adjustment`. What this line contributed to the payment. */
  readonly net_inclusive_minor: MinorUnits
  readonly tax: TaxSplit
}

export type Invoice = {
  readonly number: string
  readonly financial_year: FinancialYear
  readonly ordinal: number
  readonly issued_on: IsoDate
  readonly order_id: string

  readonly place_of_supply: GstStateCode
  readonly supply_type: SupplyType

  readonly lines: readonly InvoiceLine[]
  readonly hsn_summary: readonly HsnSummaryRow[]

  readonly taxable_minor: MinorUnits
  readonly cgst_minor: MinorUnits
  readonly sgst_minor: MinorUnits
  readonly igst_minor: MinorUnits
  readonly tax_minor: MinorUnits
  /** `taxable + tax`. Equal to the amount charged, by the assertion below. */
  readonly total_minor: MinorUnits

  /** §8.1 — a packing instruction carried on the document. See the header. */
  readonly hide_invoice: boolean
}

/**
 * Build a tax invoice for a paid order.
 *
 * `charged_minor` is the amount that actually reached Razorpay (or that the
 * courier will collect, for COD). It is passed in **so that it can be checked
 * against**, not so that it can be used — every number on the document is
 * derived from the lines, and the charged amount is the assertion that says the
 * derivation was right.
 */
export function buildInvoice(input: {
  readonly order_id: string
  readonly ordinal: number
  readonly issued_on: IsoDate
  readonly seller_state_code: string
  readonly ship_to_state_code: string
  readonly lines: readonly InvoiceLineInput[]
  readonly charges: readonly OrderLevelCharge[]
  readonly discount_minor: MinorUnits
  readonly charged_minor: MinorUnits
  readonly hide_invoice: boolean
}): Invoice {
  if (input.lines.length === 0) {
    throw new TaxDataError('An invoice with no lines describes no supply and must not be issued.')
  }

  const financial_year = financialYearOf(input.issued_on)
  const { place_of_supply, supply_type } = determinePlaceOfSupply({
    seller_state_code: input.seller_state_code,
    ship_to_state_code: input.ship_to_state_code,
  })

  const gross = input.lines.map((line) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new TaxDataError(
        `Line \`${line.line_id}\` has quantity ${line.quantity}. An invoice line describes at ` +
          'least one whole unit supplied.',
      )
    }
    return line.unit_inclusive_minor * line.quantity
  })

  const adjustments = allocateOrderLevelAmounts({
    line_inclusive_minor: gross,
    charges: input.charges,
    discount_minor: input.discount_minor,
  })

  const lines: InvoiceLine[] = input.lines.map((line, index) => {
    const gross_inclusive_minor = gross[index] as MinorUnits
    const adjustment_minor = adjustments[index] as MinorUnits
    const net_inclusive_minor = gross_inclusive_minor + adjustment_minor

    if (net_inclusive_minor < 0) {
      throw new TaxDataError(
        `Line \`${line.line_id}\` nets to ${net_inclusive_minor}. A negative line on an invoice ` +
          'is a credit note that has been filed as an invoice.',
      )
    }

    return {
      line_id: line.line_id,
      description: line.description,
      hsn_code: line.hsn_code,
      quantity: line.quantity,
      unit_inclusive_minor: line.unit_inclusive_minor,
      gross_inclusive_minor,
      adjustment_minor,
      net_inclusive_minor,
      tax: splitTaxInclusive({
        inclusive_minor: net_inclusive_minor,
        rate_bps: line.gst_rate_bps,
        supply_type,
      }),
    }
  })

  const taxable_minor = total(lines, (line) => line.tax.taxable_minor)
  const cgst_minor = total(lines, (line) => line.tax.cgst_minor)
  const sgst_minor = total(lines, (line) => line.tax.sgst_minor)
  const igst_minor = total(lines, (line) => line.tax.igst_minor)
  const tax_minor = cgst_minor + sgst_minor + igst_minor
  const total_minor = taxable_minor + tax_minor

  // The invariant. Both halves, because they fail for different reasons: the
  // first catches a totalling disagreement between the cart and the invoice, the
  // second catches an arithmetic slip inside the tax split.
  const net_of_lines = total(lines, (line) => line.net_inclusive_minor)

  if (net_of_lines !== input.charged_minor) {
    throw new TaxDataError(
      `The invoice lines net to ${net_of_lines} but the customer was charged ` +
        `${input.charged_minor}. The document must tie to the payment: a difference here becomes ` +
        'a nightly reconciliation discrepancy (§11.3) with no order attached to it.',
    )
  }
  if (total_minor !== input.charged_minor) {
    throw new TaxDataError(
      `Taxable (${taxable_minor}) plus tax (${tax_minor}) is ${total_minor}, but the customer was ` +
        `charged ${input.charged_minor}. The tax split lost or invented a paisa.`,
    )
  }

  return {
    number: formatDocumentNumber({
      series: DOCUMENT_SERIES.INVOICE,
      financial_year,
      ordinal: input.ordinal,
    }),
    financial_year,
    ordinal: input.ordinal,
    issued_on: input.issued_on,
    order_id: input.order_id,
    place_of_supply,
    supply_type,
    lines,
    hsn_summary: summariseByHsn(lines.map((line) => ({ hsn_code: line.hsn_code, tax: line.tax }))),
    taxable_minor,
    cgst_minor,
    sgst_minor,
    igst_minor,
    tax_minor,
    total_minor,
    hide_invoice: input.hide_invoice,
  }
}

/* ── Credit notes ─────────────────────────────────────────────────────────── */

export type CreditNote = {
  readonly number: string
  readonly financial_year: FinancialYear
  readonly ordinal: number
  readonly issued_on: IsoDate
  /** The invoice this reverses. Rule 53 requires the reference. */
  readonly against_invoice_number: string
  readonly order_id: string

  readonly place_of_supply: GstStateCode
  readonly supply_type: SupplyType

  readonly lines: readonly InvoiceLine[]
  readonly hsn_summary: readonly HsnSummaryRow[]

  readonly taxable_minor: MinorUnits
  readonly cgst_minor: MinorUnits
  readonly sgst_minor: MinorUnits
  readonly igst_minor: MinorUnits
  readonly tax_minor: MinorUnits
  readonly total_minor: MinorUnits
}

/**
 * Reverse part or all of an invoice.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CREDIT NOTE IS A DOCUMENT, NOT A NEGATIVE INVOICE
 *
 * §30.4 and the roadmap's G7 both say refunds produce credit notes. The three
 * things that follow from that are all easy to get wrong:
 *
 *   - It carries **positive** amounts. The direction is in the document type.
 *   - It has its **own consecutive series** (`CRN`), so refunds do not punch
 *     holes in the invoice series.
 *   - Its tax split must use the **original invoice's supply type**, not one
 *     recomputed from today's address. A customer who moved between the sale and
 *     the refund does not retroactively change where the supply took place, and
 *     recomputing would reverse CGST/SGST with an IGST credit — which never nets
 *     to zero on the return.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A partial refund is apportioned across the lines by their net value, which
 * keeps the reversal proportional across HSN codes and rates. A full refund
 * (`refund_minor === invoice.total_minor`) reverses each line exactly, so the
 * credit note is the invoice's mirror to the paisa.
 */
export function buildCreditNote(input: {
  readonly invoice: Invoice
  readonly ordinal: number
  readonly issued_on: IsoDate
  readonly refund_minor: MinorUnits
}): CreditNote {
  const { invoice, refund_minor } = input

  if (!Number.isInteger(refund_minor) || refund_minor < 1) {
    throw new TaxDataError(
      `Refund is ${refund_minor}. A credit note reverses a positive amount of at least one paisa; ` +
        'a zero-value credit note is a document with nothing to say.',
    )
  }
  if (refund_minor > invoice.total_minor) {
    throw new TaxDataError(
      `Refund of ${refund_minor} exceeds invoice ${invoice.number}, which totals ` +
        `${invoice.total_minor}. Refunding more than was charged is not a credit note.`,
    )
  }

  const financial_year = financialYearOf(input.issued_on)

  // Full refunds reverse line for line rather than going through apportionment.
  // Apportionment of the whole would give the same answer, but "the same answer"
  // is a property of the algorithm rather than of the document, and a full
  // reversal that differs from its invoice by a paisa is the one case a customer
  // will notice and query.
  const shares =
    refund_minor === invoice.total_minor
      ? invoice.lines.map((line) => line.net_inclusive_minor)
      : apportionAcrossLines(invoice.lines, refund_minor)

  const lines: InvoiceLine[] = invoice.lines
    .map((line, index) => {
      const net_inclusive_minor = shares[index] as MinorUnits
      return {
        ...line,
        gross_inclusive_minor: net_inclusive_minor,
        adjustment_minor: 0,
        net_inclusive_minor,
        tax: splitTaxInclusive({
          inclusive_minor: net_inclusive_minor,
          rate_bps: line.tax.rate_bps,
          // The original's, deliberately. See the header.
          supply_type: invoice.supply_type,
        }),
      }
    })
    // A line credited nothing is not a line on this document. Keeping it would
    // print a zero row that reads as "this item was refunded, for nothing".
    .filter((line) => line.net_inclusive_minor > 0)

  if (lines.length === 0) {
    throw new TaxDataError(
      `A refund of ${refund_minor} against invoice ${invoice.number} apportioned to nothing on ` +
        'every line. That is a rounding failure, not a credit note.',
    )
  }

  const taxable_minor = total(lines, (line) => line.tax.taxable_minor)
  const cgst_minor = total(lines, (line) => line.tax.cgst_minor)
  const sgst_minor = total(lines, (line) => line.tax.sgst_minor)
  const igst_minor = total(lines, (line) => line.tax.igst_minor)
  const tax_minor = cgst_minor + sgst_minor + igst_minor
  const total_minor = taxable_minor + tax_minor

  if (total_minor !== refund_minor) {
    throw new TaxDataError(
      `The credit note totals ${total_minor} against a refund of ${refund_minor}. The document ` +
        'must tie to the money returned.',
    )
  }

  return {
    number: formatDocumentNumber({
      series: DOCUMENT_SERIES.CREDIT_NOTE,
      financial_year,
      ordinal: input.ordinal,
    }),
    financial_year,
    ordinal: input.ordinal,
    issued_on: input.issued_on,
    against_invoice_number: invoice.number,
    order_id: invoice.order_id,
    place_of_supply: invoice.place_of_supply,
    supply_type: invoice.supply_type,
    lines,
    hsn_summary: summariseByHsn(lines.map((line) => ({ hsn_code: line.hsn_code, tax: line.tax }))),
    taxable_minor,
    cgst_minor,
    sgst_minor,
    igst_minor,
    tax_minor,
    total_minor,
  }
}

/**
 * The same largest-remainder split the charges use — `apportion` is imported
 * rather than reimplemented, so a partial credit note and a shipping allocation
 * can never round differently.
 */
function apportionAcrossLines(
  lines: readonly InvoiceLine[],
  amount: MinorUnits,
): readonly MinorUnits[] {
  return apportion(
    amount,
    lines.map((line) => line.net_inclusive_minor),
  )
}

function total(lines: readonly InvoiceLine[], pick: (line: InvoiceLine) => number): number {
  return lines.reduce((running, line) => running + pick(line), 0)
}
