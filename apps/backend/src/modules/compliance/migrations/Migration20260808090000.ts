import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * The two tables gap **G7** asks for, and the constraints that make the invoice
 * series a *statutory* guarantee rather than an application convention.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS MIGRATION CREATES ITS TABLES BY HAND
 *
 * The convention established in this folder is that the model generator owns
 * `CREATE TABLE` (it keeps `.snapshot-compliance.json` in step) and hand-written
 * migrations add only what a generator cannot infer — partial indexes, CHECK
 * constraints, triggers. See the header of `Migration20260729150000.ts`.
 *
 * This one breaks that convention deliberately, and states it here rather than
 * leaving the next reader to discover it: `medusa db:generate compliance` needs a
 * running database and a developer at a terminal, and E7's checkout path cannot
 * be deployed without these tables. Creating them with `IF NOT EXISTS` means the
 * generator's own migration — whenever it is next run — finds them present and
 * proposes nothing, so the two do not fight. The snapshot will catch up on the
 * next generate.
 *
 * If a later `db:generate` *does* propose to recreate either table, that is the
 * signal that a column here and a column in the model have drifted. Reconcile;
 * do not accept the drop.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/modules/compliance/models/invoice-sequence.ts
 * @see apps/backend/src/modules/compliance/models/invoice.ts
 * @see apps/backend/src/modules/compliance/service.ts#allocateDocumentNumber
 * @see packages/tax-invoice — the format, the arithmetic and the invariants
 */
export class Migration20260808090000 extends Migration {

  override async up(): Promise<void> {
    /* ── invoice_sequence: one row per (series, financial year) ─────────────── */

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "invoice_sequence" (
        "id"             text        NOT NULL,
        "series"         text        NOT NULL,
        "financial_year" text        NOT NULL,
        "last_ordinal"   integer     NOT NULL DEFAULT 0,
        "created_at"     timestamptz NOT NULL DEFAULT now(),
        "updated_at"     timestamptz NOT NULL DEFAULT now(),
        "deleted_at"     timestamptz NULL,
        CONSTRAINT "PK_invoice_sequence" PRIMARY KEY ("id")
      );
    `);

    /**
     * THE INDEX THAT MAKES THE LOCK MEAN ANYTHING.
     *
     * `allocateDocumentNumber` opens a financial year with
     * `INSERT … ON CONFLICT DO NOTHING` and then increments under the row lock
     * that `UPDATE` takes. Both halves depend on this index: without it the
     * `ON CONFLICT` has no conflict to detect, so two concurrent first
     * allocations of a year each insert their own row — and then each locks its
     * own copy, sees `last_ordinal = 0`, and issues **1**.
     *
     * Partial on `deleted_at IS NULL` to match the shape Medusa's own generator
     * produces for a unique index, so a future `db:generate` sees no difference
     * to propose.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_sequence_series_fy_unique"
      ON "invoice_sequence" ("series", "financial_year")
      WHERE "deleted_at" IS NULL;
    `);

    /**
     * Rule 46's series is one-based, so the counter is zero (year opened, nothing
     * issued) or higher. A negative counter would render as `INV/2627/00000-1`,
     * and `formatDocumentNumber` refuses it — but the refusal happens after the
     * row has already been written, which is the wrong end.
     */
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      DROP CONSTRAINT IF EXISTS "CK_invoice_sequence_ordinal_non_negative";
    `);
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      ADD CONSTRAINT "CK_invoice_sequence_ordinal_non_negative"
      CHECK ("last_ordinal" >= 0);
    `);

    /**
     * The two series that exist, mirroring `DOCUMENT_SERIES` in
     * `@tmm/tax-invoice`. Per the ERD §1 rule that enumerations are enforced by
     * constraints mirroring the TypeScript unions rather than trusted to the
     * application layer.
     *
     * A typo'd series is the failure this catches, and it is a nasty one: `IVN`
     * silently opens a *third* counter, so the invoice series appears to stop at
     * whatever number preceded the typo. A gap that looks like a business that
     * stopped invoicing.
     */
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      DROP CONSTRAINT IF EXISTS "CK_invoice_sequence_series";
    `);
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      ADD CONSTRAINT "CK_invoice_sequence_series"
      CHECK ("series" IN ('INV', 'CRN'));
    `);

    /** `2026-27`, and nothing else. The format is printed on the document. */
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      DROP CONSTRAINT IF EXISTS "CK_invoice_sequence_financial_year_format";
    `);
    this.addSql(`
      ALTER TABLE "invoice_sequence"
      ADD CONSTRAINT "CK_invoice_sequence_financial_year_format"
      CHECK ("financial_year" ~ '^[0-9]{4}-[0-9]{2}$');
    `);

    /* ── invoice: the issued document, append-only ──────────────────────────── */

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "invoice" (
        "id"              text        NOT NULL,
        "number"          text        NOT NULL,
        "series"          text        NOT NULL,
        "financial_year"  text        NOT NULL,
        "ordinal"         integer     NOT NULL,
        "order_id"        text        NOT NULL,
        "place_of_supply" text        NOT NULL,
        "supply_type"     text        NOT NULL,
        "issued_on"       timestamptz NOT NULL,
        "lines"           jsonb       NOT NULL,
        "hsn_summary"     jsonb       NOT NULL,
        "taxable_minor"   bigint      NOT NULL,
        "cgst_minor"      bigint      NOT NULL,
        "sgst_minor"      bigint      NOT NULL,
        "igst_minor"      bigint      NOT NULL,
        "tax_minor"       bigint      NOT NULL,
        "total_minor"     bigint      NOT NULL,
        "hide_invoice"    boolean     NOT NULL DEFAULT false,
        "credit_note_of"  text        NULL,
        "pdf_key"         text        NULL,
        "created_at"      timestamptz NOT NULL DEFAULT now(),
        "updated_at"      timestamptz NOT NULL DEFAULT now(),
        "deleted_at"      timestamptz NULL,
        CONSTRAINT "PK_invoice" PRIMARY KEY ("id")
      );
    `);

    /**
     * The serial is unique across the table, which — because the financial year
     * is inside the string — *is* Rule 46's per-year uniqueness, with no
     * composite index to get wrong.
     *
     * Note that this is a genuine second line of defence and not a restatement
     * of the sequence's index. They fail differently: the sequence index stops
     * two counters existing, this one stops two documents carrying one number
     * however they got there — including by a hand-written INSERT during an
     * incident, which is precisely when it will happen.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_number_unique"
      ON "invoice" ("number")
      WHERE "deleted_at" IS NULL;
    `);

    /**
     * ALSO unique, and this one is the constraint that actually enforces
     * gaplessness at rest.
     *
     * `number` being unique does not stop ordinal 47 appearing twice in a year
     * if the rendered string differed for any reason. This does, and it is the
     * pair that `findSequenceBreaks` reports as `duplicate`. Belt and braces on
     * the one series where the cost of being wrong is an assessment.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_series_fy_ordinal_unique"
      ON "invoice" ("series", "financial_year", "ordinal")
      WHERE "deleted_at" IS NULL;
    `);

    /** §11.3's reconciliation walk, and the admin order screen. */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_invoice_order"
      ON "invoice" ("order_id")
      WHERE "deleted_at" IS NULL;
    `);

    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_series";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_series"
      CHECK ("series" IN ('INV', 'CRN'));
    `);

    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_supply_type";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_supply_type"
      CHECK ("supply_type" IN ('intra_state', 'inter_state'));
    `);

    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_ordinal_positive";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_ordinal_positive"
      CHECK ("ordinal" >= 1);
    `);

    /**
     * THE INVARIANT FROM `buildInvoice`, RESTATED IN THE DATABASE.
     *
     * `packages/tax-invoice` asserts that taxable + tax equals what the customer
     * was charged, and that the three tax components sum to `tax_minor`. Those
     * assertions protect the path that goes through the package. This protects
     * the table — from a second writer, from a repair script, from a future
     * import of historical invoices.
     *
     * It is the cheapest possible check on the thing that is most expensive to be
     * wrong about: an invoice whose parts do not add up is a return that does not
     * reconcile.
     */
    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_totals_tie";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_totals_tie"
      CHECK (
        "tax_minor" = "cgst_minor" + "sgst_minor" + "igst_minor"
        AND "total_minor" = "taxable_minor" + "tax_minor"
      );
    `);

    /**
     * §30.4's two shapes are mutually exclusive, and CGST always equals SGST.
     *
     * The equality is the half that catches a real arithmetic slip: an odd number
     * of paise cannot be halved, and the resolution in `splitTaxInclusive` is to
     * move a paisa into the taxable value. A row where CGST and SGST differ by
     * one is that resolution having been skipped — an invoice that is visibly
     * wrong to anyone who reads it.
     */
    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_tax_shape";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_tax_shape"
      CHECK (
        CASE "supply_type"
          WHEN 'intra_state' THEN "igst_minor" = 0 AND "cgst_minor" = "sgst_minor"
          WHEN 'inter_state' THEN "cgst_minor" = 0 AND "sgst_minor" = 0
          ELSE false
        END
      );
    `);

    /**
     * Money is never negative on either document. A credit note carries positive
     * amounts and says what it is in its `series` — §30.4's direction lives in
     * the document type, not in a minus sign.
     */
    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_amounts_non_negative";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_amounts_non_negative"
      CHECK (
        "taxable_minor" >= 0 AND "cgst_minor" >= 0 AND "sgst_minor" >= 0
        AND "igst_minor" >= 0 AND "tax_minor" >= 0 AND "total_minor" >= 0
      );
    `);

    /**
     * Rule 53: a credit note references the invoice it reverses. An `INV` row
     * must not, and a `CRN` row must — stated as a strict equivalence because
     * both halves are real mistakes. A credit note with no reference cannot be
     * matched to a supply; an invoice carrying one is a credit note filed under
     * the wrong series.
     */
    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_credit_note_reference";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_credit_note_reference"
      CHECK (("series" = 'CRN') = ("credit_note_of" IS NOT NULL));
    `);

    /**
     * Rule 46 caps a tax invoice serial at sixteen characters.
     * `formatDocumentNumber` refuses to produce a longer one; this refuses to
     * *store* one, which covers the writer that did not go through the package.
     */
    this.addSql(`
      ALTER TABLE "invoice" DROP CONSTRAINT IF EXISTS "CK_invoice_number_length";
    `);
    this.addSql(`
      ALTER TABLE "invoice" ADD CONSTRAINT "CK_invoice_number_length"
      CHECK (char_length("number") BETWEEN 1 AND 16);
    `);

    /**
     * APPEND-ONLY, joining `audit_log` and `stock_ledger` under the trigger
     * function `Migration20260729064700` installed.
     *
     * An issued tax document has no lifecycle to update through. A mistake is
     * corrected by a credit note and a fresh invoice — which is what the statute
     * expects and what leaves the trail an assessment needs. `UPDATE` here would
     * be a document quietly saying something different from what was filed.
     *
     * `pdf_key` is the apparent counter-example and is deliberately not treated
     * as one: it arrives after the row, and the renderer writes the row once the
     * PDF exists rather than editing one that already does. See the model.
     */
    this.addSql(`DROP TRIGGER IF EXISTS "invoice_append_only" ON "invoice";`);
    this.addSql(`
      CREATE TRIGGER "invoice_append_only"
      BEFORE UPDATE OR DELETE ON "invoice"
      FOR EACH ROW EXECUTE FUNCTION tmm_refuse_mutation();
    `);

    // Defence in depth for the production topology, where the application role is
    // not the table owner. A no-op when it is.
    this.addSql(`REVOKE UPDATE, DELETE, TRUNCATE ON "invoice" FROM PUBLIC;`);
  }

  override async down(): Promise<void> {
    // The trigger first: it would otherwise refuse the DROP's own bookkeeping on
    // some Postgres configurations, and dropping a table out from under a trigger
    // that names it is untidy either way.
    this.addSql(`DROP TRIGGER IF EXISTS "invoice_append_only" ON "invoice";`);
    this.addSql(`DROP TABLE IF EXISTS "invoice" CASCADE;`);
    this.addSql(`DROP TABLE IF EXISTS "invoice_sequence" CASCADE;`);
    // `tmm_refuse_mutation()` is deliberately left in place — it is shared with
    // `audit_log` and `stock_ledger`, and Migration20260729064700 owns it.
  }
}

export default Migration20260808090000;
