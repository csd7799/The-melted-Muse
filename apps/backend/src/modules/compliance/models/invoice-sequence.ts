import { model } from "@medusajs/framework/utils"

/**
 * The gapless document counter — roadmap gap **G7**, risk **R11**,
 * `docs/architecture/erd.md` §6.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE ROW PER (SERIES, FINANCIAL YEAR). THAT ROW IS A LOCK.
 *
 * Rule 46 of the CGST Rules requires a tax invoice to carry a *"consecutive
 * serial number … unique for a financial year"*. The roadmap names the failure
 * mode directly: **`count(*) + 1` breaks under concurrency**. Two checkouts
 * completing in the same millisecond both read 46 and both issue 47.
 *
 * A duplicate and a gap are the *same violation* seen from opposite sides, and
 * both put the burden of explanation on the business rather than on the assessing
 * officer. "Our allocator had a race condition" does not remove that burden.
 *
 * So the number is not counted. It is **held**: `SELECT … FOR UPDATE` on this
 * row, increment, issue, commit. Two concurrent allocations serialise on the row
 * and come out 47 and 48. See
 * `ComplianceModuleService#allocateDocumentNumber`, which is the only legal
 * writer of this table.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY A TABLE AND NOT A POSTGRES SEQUENCE
 *
 * A `SEQUENCE` is faster and is the obvious answer, and it is the wrong one here
 * for a reason that only shows up in production: **sequences are non-
 * transactional by design.** `nextval` does not roll back. A checkout that
 * allocates 47 and then fails — a payment that does not capture, an exception in
 * the same transaction — leaves 47 consumed and never issued. That is a gap, in
 * the one series where a gap is a statutory problem, produced by the mechanism
 * chosen to prevent gaps.
 *
 * A row that participates in the transaction rolls back with it. The cost is
 * serialisation on one row per financial year, which at this business's order
 * volume (§41.2: tens per day) is not a cost at all.
 *
 * @see packages/tax-invoice/src/sequence.ts — the format, the financial-year
 *      boundary and `findSequenceBreaks`, which proves the series intact
 * @see apps/backend/src/modules/compliance/service.ts#allocateDocumentNumber
 */
export const InvoiceSequence = model
  .define("invoice_sequence", {
    id: model.id().primaryKey(),

    /**
     * `INV` or `CRN`, from `DOCUMENT_SERIES` in `@tmm/tax-invoice`.
     *
     * Two independent counters, and the independence is load-bearing: a credit
     * note is not an invoice with a minus sign, and sharing one counter would
     * punch a hole in the invoice series every time a refund was issued —
     * manufacturing the exact defect this table exists to prevent.
     *
     * Deliberately not a database enum. The set is closed today and a third
     * document type (a delivery challan, say) is a row, not a migration.
     */
    series: model.text(),

    /**
     * `2026-27`. April to March, per `financialYearOf`.
     *
     * Stored as the printed string rather than a start year, because it is what
     * appears on the document and what the series is unique within. A display
     * derived at three call sites is how `2026-27` and `2026-2027` end up on
     * invoices from the same month.
     */
    financial_year: model.text(),

    /**
     * The last ordinal issued in this (series, financial year). One-based.
     *
     * `0` means the year has been opened and nothing issued yet, which is a real
     * and distinct state from "no row": the row's existence is what a concurrent
     * allocation locks against, so the first allocation of a financial year has
     * to create it before it can hold it.
     */
    last_ordinal: model.number().default(0),
  })
  /**
   * The uniqueness that makes the lock meaningful. Two rows for one
   * (series, financial year) would be two counters issuing the same numbers, and
   * `FOR UPDATE` on one of them would not see the other.
   */
  .indexes([{ on: ["series", "financial_year"], unique: true }])

export default InvoiceSequence
