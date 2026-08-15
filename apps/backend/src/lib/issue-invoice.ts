import { MedusaError, Modules } from '@medusajs/framework/utils'
import type { MedusaContainer } from '@medusajs/framework/types'
import {
  DOCUMENT_SERIES,
  buildInvoice,
  istCalendarDate,
  TaxDataError,
  type OrderLevelCharge,
} from '@tmm/tax-invoice'

import { COMPLIANCE_MODULE } from '../modules/compliance'
import type ComplianceModuleService from '../modules/compliance/service'

/**
 * Issue the tax invoice for an order that has just been paid for — §30.4, gap G7.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ITS OWN FILE AND NOT A BLOCK IN THE WEBHOOK
 *
 * Two callers need it, and they arrive from different directions:
 *
 *   - `POST /hooks/razorpay`, when a prepaid payment is captured.
 *   - the COD path, where the order is confirmed at checkout and there is no
 *     webhook at all (§11.2 — COD is an order property, not a payment method).
 *
 * A block inside the webhook would leave COD orders uninvoiced, which is the kind
 * of gap that is only noticed at the end of a quarter.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT READS THE FROZEN BASIS, NEVER THE LIVE CART OR CATALOGUE
 *
 * `invoice_basis` is written onto the order's metadata at checkout, in the same
 * moment the amount was agreed. Re-deriving it here would read the world as it is
 * *now* — a cart the customer edited in another tab, a GST rate the owner
 * corrected this morning, a template that changed — and produce an invoice that
 * does not match what was charged. §28.2's snapshot rule, applied to tax.
 *
 * The consequence is that this function does arithmetic and nothing else: it
 * cannot look anything up, so it cannot look anything up wrongly.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Failure here must not un-pay an order.** The caller is expected to log and
 * continue — see the note on the return type. An order that is paid but not yet
 * invoiced is a recoverable state a job can finish; an order rolled back because
 * its invoice failed is a customer charged for nothing.
 */

export type IssueInvoiceOutcome =
  | { readonly ok: true; readonly number: string; readonly replayed: boolean }
  /**
   * `reason` is for a log line and an operator, never for a customer. Every value
   * here means "a human must look", because the alternatives are all worse: an
   * order cannot be un-paid, and an invoice cannot be guessed.
   */
  | { readonly ok: false; readonly reason: string }

/** The shape frozen at checkout. Validated on read, because metadata is untyped. */
type InvoiceBasis = {
  ship_to_state_code?: unknown
  hide_invoice?: unknown
  charged_minor?: unknown
  discount_minor?: unknown
  charges?: unknown
  lines?: unknown
}

/**
 * The seller's own registered GST state — the *other* half of the place-of-supply
 * decision (§30.4).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THERE IS NO DEFAULT
 *
 * The tempting default is Karnataka, because that is where the workshop is. It is
 * refused for the same reason a defaulted GST rate is: getting it wrong does not
 * change what the customer pays by a paisa — the rate is identical either way —
 * so an invoice built against the wrong seller state looks completely correct and
 * files **every intra-state supply as inter-state**, or vice versa. GSTR-1 reports
 * the two separately, so the error surfaces as a year of amendments.
 *
 * A missing value therefore stops the invoice rather than guessing at it. The order
 * stays paid and uninvoiced, which is recoverable in an afternoon.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function sellerStateCodeFromEnv(): string | null {
  const code = process.env['TMM_SELLER_GST_STATE_CODE'] ?? ''
  return code === '' ? null : code
}

export async function issueInvoiceForOrder(
  container: MedusaContainer,
  input: { readonly orderId: string; readonly sellerStateCode: string; readonly now: Date },
): Promise<IssueInvoiceOutcome> {
  const orderModule = container.resolve(Modules.ORDER)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

  const order = await orderModule
    .retrieveOrder(input.orderId, { select: ['id', 'metadata'] })
    .catch(() => undefined)

  if (order === undefined) {
    return { ok: false, reason: `order ${input.orderId} not found` }
  }

  const basis = (order.metadata as Record<string, unknown> | null)?.['invoice_basis'] as
    | InvoiceBasis
    | undefined

  if (basis === undefined) {
    /* An order created before this code existed, or by a path that is not
     * `POST /store/checkout`. Refusing is right: the alternative is reconstructing
     * the basis from the live catalogue, which is exactly what the snapshot exists
     * to prevent. A human issues it, from what the customer was actually charged. */
    return {
      ok: false,
      reason:
        `order ${input.orderId} has no frozen invoice_basis, so no invoice can be issued from it ` +
        `without re-deriving the tax from a catalogue that may have moved. Issue manually.`,
    }
  }

  /* ── The document. `buildInvoice` asserts it ties to the payment. ────────── */

  /**
   * The IST calendar date, not the instant — and this is the 31 March trap.
   *
   * An order paid at 03:00 IST on 1 April is 21:30 UTC on 31 March. A naive UTC
   * reading files it in the *previous* financial year, which is a real gap in a real
   * series on the one day of the year it is least noticeable. `istCalendarDate` is
   * what stops it, and `buildInvoice` derives the year from this calendar date —
   * refusing an instant outright — so the mistake cannot be made silently.
   */
  const issuedOn = istCalendarDate(input.now)

  /**
   * The ordinal is allocated **inside** `issueInvoice`'s transaction, together with
   * the row — see that method's header on why the two cannot be separated.
   *
   * So the document is built twice in effect: once here with a **provisional
   * ordinal of 1** purely to run `buildInvoice`'s arithmetic and its two invariant
   * assertions, and then persisted with the real ordinal the transaction allocates.
   *
   * That is deliberate, and the alternative is worse. `buildInvoice` is what
   * guarantees the lines net to the amount charged and that taxable + tax equals it
   * exactly; running it *before* consuming a number means a basis that does not add
   * up is refused **without burning an ordinal**. Allocating first and then
   * discovering the arithmetic fails would leave a gap.
   *
   * The provisional ordinal touches nothing but the rendered `number` string, which
   * is discarded — every amount, the HSN summary and the place of supply are
   * independent of it.
   */
  let document
  try {
    document = buildInvoice({
      order_id: input.orderId,
      ordinal: 1,
      issued_on: issuedOn,
      seller_state_code: input.sellerStateCode,
      ship_to_state_code: requireString(basis.ship_to_state_code, 'ship_to_state_code'),
      lines: requireLines(basis.lines),
      charges: requireCharges(basis.charges),
      discount_minor: requireInteger(basis.discount_minor, 'discount_minor'),
      charged_minor: requireInteger(basis.charged_minor, 'charged_minor'),
      hide_invoice: basis.hide_invoice === true,
    })
  } catch (error) {
    if (error instanceof TaxDataError || error instanceof MedusaError) {
      /* The arithmetic or the data is wrong, and **no ordinal was consumed**. This is
       * the case the provisional-ordinal ordering above exists for. */
      return {
        ok: false,
        reason: `invoice for ${input.orderId} does not add up: ${error.message}`,
      }
    }
    throw error
  }

  /* ── Allocate and persist, in one transaction ────────────────────────────── */

  const issued = await compliance.issueInvoice({
    orderId: input.orderId,
    series: DOCUMENT_SERIES.INVOICE,
    financialYear: document.financial_year,
    issuedOn: input.now,
    placeOfSupply: document.place_of_supply,
    supplyType: document.supply_type,
    lines: document.lines,
    hsnSummary: document.hsn_summary,
    taxableMinor: document.taxable_minor,
    cgstMinor: document.cgst_minor,
    sgstMinor: document.sgst_minor,
    igstMinor: document.igst_minor,
    taxMinor: document.tax_minor,
    totalMinor: document.total_minor,
    hideInvoice: document.hide_invoice,
    creditNoteOf: null,
  })

  return { ok: true, number: issued.number, replayed: issued.replayed }
}

/* ── Reading an untyped snapshot ──────────────────────────────────────────── */

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TaxDataError(`invoice_basis.${field} is missing.`)
  }
  return value.trim()
}

function requireInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TaxDataError(`invoice_basis.${field} is not an integer number of paise.`)
  }
  return value
}

function requireCharges(value: unknown): readonly OrderLevelCharge[] {
  if (!Array.isArray(value)) return []

  return value
    .map((raw) => {
      const charge = raw as { kind?: unknown; amount_minor?: unknown }
      const kind: OrderLevelCharge['kind'] =
        charge.kind === 'gift_wrap' ? 'gift_wrap' : 'shipping'
      return { kind, amount_minor: requireInteger(charge.amount_minor, 'charges[].amount_minor') }
    })
    // A zero charge is dropped rather than allocated. `allocateOrderLevelAmounts`
    // already skips it, so this is only about keeping the stored document tidy — a
    // gift-wrap row of ₹0 on an invoice invites the question "why is this here".
    .filter((charge) => charge.amount_minor > 0)
}

function requireLines(value: unknown): readonly {
  line_id: string
  description: string
  hsn_code: string
  quantity: number
  unit_inclusive_minor: number
  gst_rate_bps: number
}[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new TaxDataError('invoice_basis.lines is empty; an invoice with no lines describes no supply.')
  }

  return value.map((raw) => {
    const line = raw as Record<string, unknown>
    return {
      line_id: requireString(line['line_id'], 'lines[].line_id'),
      description: requireString(line['description'], 'lines[].description'),
      hsn_code: requireString(line['hsn_code'], 'lines[].hsn_code'),
      quantity: requireInteger(line['quantity'], 'lines[].quantity'),
      unit_inclusive_minor: requireInteger(
        line['unit_inclusive_minor'],
        'lines[].unit_inclusive_minor',
      ),
      gst_rate_bps: requireInteger(line['gst_rate_bps'], 'lines[].gst_rate_bps'),
    }
  })
}
