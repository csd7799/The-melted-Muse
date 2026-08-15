/**
 * §30.4 — the invoice and its credit note.
 *
 * The assertions that earn their keep here are the ones about **ties**:
 *
 *   - the lines must net to what the customer was charged,
 *   - taxable + tax must equal that same figure,
 *   - a full credit note must mirror its invoice to the paisa,
 *   - a partial one must total exactly the amount refunded.
 *
 * Each of those fails silently otherwise. The document looks right, review
 * passes, and the difference appears in §11.3's nightly reconciliation with no
 * order attached to it.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildCreditNote, buildInvoice, type InvoiceLineInput } from './invoice.ts'
import { GST_STATE_CODES, SUPPLY_TYPES, TaxDataError } from './place-of-supply.ts'

const KARNATAKA = GST_STATE_CODES.KARNATAKA
const KERALA = GST_STATE_CODES.KERALA

function line(overrides: Partial<InvoiceLineInput> = {}): InvoiceLineInput {
  return {
    line_id: 'li_1',
    description: 'Hand-poured soy candle, engraved',
    hsn_code: '3406',
    quantity: 1,
    unit_inclusive_minor: 129_900,
    gst_rate_bps: 1_200,
    ...overrides,
  }
}

function invoiceFor(input: {
  lines: readonly InvoiceLineInput[]
  charges?: readonly { kind: 'shipping' | 'gift_wrap'; amount_minor: number }[]
  discount_minor?: number
  ship_to?: string
  hide_invoice?: boolean
  ordinal?: number
}) {
  const charges = input.charges ?? []
  const discount_minor = input.discount_minor ?? 0

  const gross = input.lines.reduce(
    (running, item) => running + item.unit_inclusive_minor * item.quantity,
    0,
  )
  const charged =
    gross + charges.reduce((running, charge) => running + charge.amount_minor, 0) - discount_minor

  return buildInvoice({
    order_id: 'ord_1',
    ordinal: input.ordinal ?? 47,
    issued_on: '2026-10-18',
    seller_state_code: KARNATAKA,
    ship_to_state_code: input.ship_to ?? KARNATAKA,
    lines: input.lines,
    charges,
    discount_minor,
    charged_minor: charged,
    hide_invoice: input.hide_invoice ?? false,
  })
}

describe('the document ties to the payment', () => {
  it('totals to what the customer was charged, with charges and a discount', () => {
    const invoice = invoiceFor({
      lines: [line({ line_id: 'a' }), line({ line_id: 'b', unit_inclusive_minor: 45_600, quantity: 3 })],
      charges: [
        { kind: 'shipping', amount_minor: 7_900 },
        { kind: 'gift_wrap', amount_minor: 9_900 },
      ],
      discount_minor: 10_000,
    })

    const charged = 129_900 + 45_600 * 3 + 7_900 + 9_900 - 10_000

    assert.equal(invoice.total_minor, charged)
    assert.equal(invoice.taxable_minor + invoice.tax_minor, charged)
    assert.equal(
      invoice.lines.reduce((running, item) => running + item.net_inclusive_minor, 0),
      charged,
    )
  })

  it('refuses to issue when the lines disagree with the payment', () => {
    assert.throws(
      () =>
        buildInvoice({
          order_id: 'ord_1',
          ordinal: 1,
          issued_on: '2026-10-18',
          seller_state_code: KARNATAKA,
          ship_to_state_code: KARNATAKA,
          lines: [line()],
          charges: [],
          discount_minor: 0,
          charged_minor: 129_901,
          hide_invoice: false,
        }),
      TaxDataError,
    )
  })

  it('ties across a cart holding two GST rates and an odd shipping charge', () => {
    const invoice = invoiceFor({
      lines: [
        line({ line_id: 'a', gst_rate_bps: 1_200, unit_inclusive_minor: 123_457 }),
        line({ line_id: 'b', gst_rate_bps: 1_800, unit_inclusive_minor: 78_903, hsn_code: '6913' }),
      ],
      charges: [{ kind: 'shipping', amount_minor: 7_901 }],
      discount_minor: 1_111,
    })

    assert.equal(invoice.taxable_minor + invoice.tax_minor, invoice.total_minor)
    assert.equal(invoice.total_minor, 123_457 + 78_903 + 7_901 - 1_111)
  })
})

describe('§30.4 — place of supply decides the shape of the tax', () => {
  it('splits CGST and SGST when the parcel stays in the state', () => {
    const invoice = invoiceFor({ lines: [line()], ship_to: KARNATAKA })

    assert.equal(invoice.supply_type, SUPPLY_TYPES.INTRA_STATE)
    assert.equal(invoice.igst_minor, 0)
    assert.equal(invoice.cgst_minor, invoice.sgst_minor)
    assert.ok(invoice.cgst_minor > 0)
  })

  it('charges IGST when it crosses a state line — the gifting case', () => {
    const invoice = invoiceFor({ lines: [line()], ship_to: KERALA })

    assert.equal(invoice.supply_type, SUPPLY_TYPES.INTER_STATE)
    assert.equal(invoice.place_of_supply, KERALA)
    assert.equal(invoice.cgst_minor, 0)
    assert.equal(invoice.sgst_minor, 0)
    assert.ok(invoice.igst_minor > 0)
  })

  it('charges the same total either way — which is why this is easy to get wrong', () => {
    const intra = invoiceFor({ lines: [line()], ship_to: KARNATAKA })
    const inter = invoiceFor({ lines: [line()], ship_to: KERALA })

    assert.equal(intra.total_minor, inter.total_minor)
    assert.equal(intra.tax_minor, inter.tax_minor)
  })
})

describe('the HSN summary and the serial', () => {
  it('groups the lines by HSN code', () => {
    const invoice = invoiceFor({
      lines: [
        line({ line_id: 'a', hsn_code: '3406' }),
        line({ line_id: 'b', hsn_code: '3406' }),
        line({ line_id: 'c', hsn_code: '6913' }),
      ],
    })

    assert.equal(invoice.hsn_summary.length, 2)
  })

  it('carries the number, the financial year and the ordinal it was given', () => {
    const invoice = invoiceFor({ lines: [line()], ordinal: 47 })

    assert.equal(invoice.number, 'INV/2627/000047')
    assert.equal(invoice.financial_year, '2026-27')
    assert.equal(invoice.ordinal, 47)
  })
})

describe('§8.1 — hide_invoice is a packing instruction, not a suppression', () => {
  it('still issues a fully numbered document for a gift order', () => {
    const invoice = invoiceFor({ lines: [line()], hide_invoice: true })

    assert.equal(invoice.hide_invoice, true)
    assert.equal(invoice.number, 'INV/2627/000047', 'suppressing it would put a gap in the series')
    assert.ok(invoice.total_minor > 0)
  })
})

describe('refusals', () => {
  it('refuses an invoice with no lines', () => {
    assert.throws(() => invoiceFor({ lines: [] }), TaxDataError)
  })

  it('refuses a line that nets negative under a discount', () => {
    assert.throws(
      () =>
        buildInvoice({
          order_id: 'ord_1',
          ordinal: 1,
          issued_on: '2026-10-18',
          seller_state_code: KARNATAKA,
          ship_to_state_code: KARNATAKA,
          lines: [line({ unit_inclusive_minor: 100 })],
          charges: [],
          discount_minor: 200,
          charged_minor: -100,
          hide_invoice: false,
        }),
      TaxDataError,
    )
  })

  it('refuses a zero quantity', () => {
    assert.throws(() => invoiceFor({ lines: [line({ quantity: 0 })] }), TaxDataError)
  })
})

describe('credit notes', () => {
  const invoice = invoiceFor({
    lines: [
      line({ line_id: 'a', unit_inclusive_minor: 129_900 }),
      line({ line_id: 'b', unit_inclusive_minor: 45_600, quantity: 2, hsn_code: '6913', gst_rate_bps: 1_800 }),
    ],
    charges: [{ kind: 'shipping', amount_minor: 7_900 }],
    discount_minor: 5_000,
  })

  it('mirrors the invoice to the paisa on a full refund', () => {
    const note = buildCreditNote({
      invoice,
      ordinal: 3,
      issued_on: '2026-10-25',
      refund_minor: invoice.total_minor,
    })

    assert.equal(note.total_minor, invoice.total_minor)
    assert.equal(note.taxable_minor, invoice.taxable_minor)
    assert.equal(note.cgst_minor, invoice.cgst_minor)
    assert.equal(note.sgst_minor, invoice.sgst_minor)
    assert.equal(note.igst_minor, invoice.igst_minor)
  })

  it('totals exactly the amount refunded on a partial', () => {
    for (const refund of [1, 100, 5_000, 99_999, invoice.total_minor - 1]) {
      const note = buildCreditNote({
        invoice,
        ordinal: 3,
        issued_on: '2026-10-25',
        refund_minor: refund,
      })
      assert.equal(note.total_minor, refund, `credit note did not tie at a refund of ${refund}`)
    }
  })

  it('is issued in its own series, referencing the invoice it reverses', () => {
    const note = buildCreditNote({
      invoice,
      ordinal: 3,
      issued_on: '2026-10-25',
      refund_minor: 10_000,
    })

    assert.equal(note.number, 'CRN/2627/000003')
    assert.equal(note.against_invoice_number, invoice.number)
    assert.notEqual(note.number, invoice.number)
  })

  it('keeps the ORIGINAL supply type, even when issued in a later financial year', () => {
    const interState = invoiceFor({ lines: [line()], ship_to: KERALA })
    const note = buildCreditNote({
      invoice: interState,
      ordinal: 1,
      issued_on: '2027-05-02',
      refund_minor: interState.total_minor,
    })

    assert.equal(note.supply_type, SUPPLY_TYPES.INTER_STATE)
    assert.equal(note.igst_minor, interState.igst_minor)
    assert.equal(note.cgst_minor, 0, 'reversing IGST with CGST/SGST never nets to zero on the return')
    assert.equal(note.financial_year, '2027-28', 'the note is dated when it is issued')
  })

  it('carries positive amounts — the direction is in the document type', () => {
    const note = buildCreditNote({
      invoice,
      ordinal: 3,
      issued_on: '2026-10-25',
      refund_minor: 10_000,
    })

    assert.ok(note.total_minor > 0)
    assert.ok(note.lines.every((item) => item.net_inclusive_minor > 0))
  })

  it('refuses a refund larger than the invoice, and a zero refund', () => {
    assert.throws(
      () =>
        buildCreditNote({
          invoice,
          ordinal: 3,
          issued_on: '2026-10-25',
          refund_minor: invoice.total_minor + 1,
        }),
      TaxDataError,
    )
    assert.throws(
      () => buildCreditNote({ invoice, ordinal: 3, issued_on: '2026-10-25', refund_minor: 0 }),
      TaxDataError,
    )
  })
})
