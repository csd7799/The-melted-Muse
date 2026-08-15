/**
 * `@tmm/tax-invoice` — public surface.
 *
 * Roadmap **E7** and gap **G7**. §30.4's GST invoice: place of supply derived
 * from the ship-to state, tax extracted from GST-inclusive prices, an HSN-wise
 * summary, a **gapless per-financial-year serial**, and credit notes in their own
 * series.
 *
 * Pure, zero-dependency, no clock, no environment — like every other package
 * here, so the whole of `packages/` still runs under `node --test` with nothing
 * installed and nothing built. `apportion` lives in this package rather than in
 * `@tmm/checkout` because the property it guarantees exists for the benefit of a
 * statutory document; see the header of `money.ts`.
 *
 * The row lock that makes the sequence actually gapless lives in
 * `apps/backend/src/modules/compliance/service.ts`. This package holds the
 * format, the financial-year boundary and the reconciliation check.
 */

export {
  GST_RATES,
  allocateOrderLevelAmounts,
  assertRate,
  splitTaxInclusive,
  summariseByHsn,
  type HsnSummaryRow,
  type OrderLevelCharge,
  type RateBps,
  type TaxSplit,
} from './gst.ts'

export {
  buildCreditNote,
  buildInvoice,
  type CreditNote,
  type Invoice,
  type InvoiceLine,
  type InvoiceLineInput,
} from './invoice.ts'

export { apportion, assertMinor, type MinorUnits } from './money.ts'

export {
  GST_STATE_CODES,
  SUPPLY_TYPES,
  TaxDataError,
  assertGstStateCode,
  determinePlaceOfSupply,
  isGstStateCode,
  type GstStateCode,
  type SupplyType,
} from './place-of-supply.ts'

export {
  DOCUMENT_SERIES,
  MAX_SERIAL_LENGTH,
  assertFinancialYear,
  financialYearFromShort,
  financialYearOf,
  financialYearShort,
  findSequenceBreaks,
  formatDocumentNumber,
  istCalendarDate,
  nextOrdinal,
  parseDocumentNumber,
  type DocumentSeries,
  type FinancialYear,
  type IsoDate,
  type SequenceBreak,
} from './sequence.ts'
