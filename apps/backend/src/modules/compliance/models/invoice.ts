import { model } from "@medusajs/framework/utils"

/**
 * The issued tax document — §30.4, `docs/architecture/erd.md` §6.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE TABLE FOR INVOICES AND CREDIT NOTES, AND WHY
 *
 * A credit note is not an invoice with a minus sign — its amounts are positive
 * and its series is its own — but it is otherwise the same document with the same
 * columns, the same HSN summary and the same place of supply. Two tables would
 * duplicate every column and then need a union in every report, in the GSTR
 * export, and in the admin list.
 *
 * `series` is what tells them apart, and `credit_note_of` is what links the
 * second to the first. `docs/architecture/erd.md` names that column on `invoice`, which is the
 * ERD already having made this decision.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Append-only, by trigger.** Once issued, a tax document may not be edited: a
 * mistake is corrected by a credit note and a fresh invoice, which is what the
 * statute expects and what leaves the paper trail an assessment needs. This table
 * therefore joins `audit_log` and `stock_ledger` under `tmm_refuse_mutation()`,
 * and the generated `updateInvoices`/`deleteInvoices` are narrowed to throw — see
 * the append-only refusals at the foot of `service.ts`.
 *
 * That is a stronger rule than the outbox's, and deliberately so. The outbox
 * moves rows from `pending` to `dispatched` because that is its mechanism; an
 * invoice has no lifecycle. `pdf_key` is the one thing that arrives late, and it
 * is handled by the renderer writing the row *after* the PDF exists rather than
 * by making the row mutable.
 *
 * @see packages/tax-invoice — the arithmetic, the format and the invariants
 * @see docs/architecture/erd.md §6 — the column list this mirrors
 */
export const Invoice = model
  .define("invoice", {
    id: model.id().primaryKey(),

    /**
     * The printed serial: `INV/2627/000047`. Sixteen characters or fewer, per
     * Rule 46 — `formatDocumentNumber` refuses to produce a longer one.
     *
     * Unique across the whole table rather than within a year, which is free: the
     * financial year is already inside the string, so global uniqueness *is*
     * per-year uniqueness and there is no composite index to get wrong.
     */
    number: model.text(),

    /** `INV` or `CRN`. Mirrors `invoice_sequence.series`. */
    series: model.text(),

    /** `2026-27`. Mirrors `invoice_sequence.financial_year`. */
    financial_year: model.text(),

    /**
     * The ordinal inside (series, financial_year). One-based.
     *
     * Stored alongside the rendered number, redundantly, and the redundancy is
     * the point: §11.3's reconciliation asks "is this series consecutive", and
     * answering it by parsing a string out of every row is both slow and a second
     * place the format is implemented. `findSequenceBreaks` reads this column.
     */
    ordinal: model.number(),

    /** Our own order. Not a foreign key — §4.2's module boundary. */
    order_id: model.text(),

    /**
     * The GST state code of the place of supply — `29`, `32`. Derived from the
     * **ship-to** address, never the billing one (§30.4, and the gifting case
     * makes the difference routine).
     */
    place_of_supply: model.text(),

    /**
     * `intra_state` or `inter_state`.
     *
     * Stored rather than derived from `place_of_supply` at read time, because
     * deriving it needs the seller's registered state — which is configuration,
     * and configuration changes. A credit note issued after the business
     * re-registers in another state must reverse the tax the way the *original*
     * supply was taxed; a derived column would silently reverse IGST with
     * CGST/SGST, which never nets to zero on the return.
     */
    supply_type: model.enum(["intra_state", "inter_state"]),

    /** ISO calendar date in IST, per `istCalendarDate`. Decides the financial year. */
    issued_on: model.dateTime(),

    /**
     * The document's lines and its HSN-wise summary, frozen as JSON.
     *
     * A snapshot, never a join back to the order — the same rule §28.2 applies to
     * `proof.design_snapshot`, for the same reason. A product renamed or
     * re-priced next season must not change what a filed invoice says. An invoice
     * that reads the current catalogue is an invoice that rewrites history.
     */
    lines: model.json(),
    hsn_summary: model.json(),

    /* ── The amounts. Integer paise, every one (§43.4). ─────────────────────── */

    taxable_minor: model.number(),
    cgst_minor: model.number(),
    sgst_minor: model.number(),
    igst_minor: model.number(),
    /** `cgst + sgst + igst`. */
    tax_minor: model.number(),
    /** `taxable + tax`. Equal to what the customer was charged, by assertion. */
    total_minor: model.number(),

    /**
     * §8.1 — the parcel is a gift, so the invoice must not travel with it.
     *
     * A **packing** instruction carried on the document, not a suppression. The
     * invoice is still issued, still numbered and still filed; it is emailed to
     * the buyer instead of printed for the box. Suppressing it would leave a gap
     * in the series, which is the one thing this whole mechanism exists to
     * prevent.
     */
    hide_invoice: model.boolean().default(false),

    /**
     * For a `CRN` row: the `invoice.id` it reverses. Null on an `INV` row.
     *
     * Rule 53 requires a credit note to reference its invoice, and this is that
     * reference. Nullable rather than split into a second table — see the header.
     */
    credit_note_of: model.text().nullable(),

    /**
     * Storage key for the rendered PDF, in the private `artefacts` bucket
     * (§10, every read audit-logged).
     *
     * Nullable because the row is written inside the payment transaction and the
     * PDF is rendered by a worker afterwards. That ordering is deliberate: a
     * renderer that is down must not be able to stop an invoice from being
     * *numbered*, because the number is the thing with the statutory deadline and
     * the PDF is a rendering of a row that already exists.
     */
    pdf_key: model.text().nullable(),
  })
  .indexes([
    /** The serial is unique by construction; the index is what enforces it. */
    { on: ["number"], unique: true },
    /**
     * §11.3's reconciliation query: every ordinal in one series and year, in
     * order, so `findSequenceBreaks` can walk it.
     */
    { on: ["series", "financial_year", "ordinal"] },
    /** "Show me this order's documents" — the admin order screen and the refund path. */
    { on: ["order_id"] },
  ])

export default Invoice
