import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * `design_asset.design_id` becomes nullable, and orphans become sweepable.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A CORRECTION AND NOT A RELAXATION
 *
 * E4.1 gave `design_asset` a required parent, which reads as the safer choice
 * and contradicts §14.4's actual ordering. The pipeline uploads **first**:
 *
 *   step 1 — issue a signed URL. The storage key is built from the asset id, so
 *            the asset row must already exist.
 *   …
 *   later  — the customer finishes configuring, and `POST /store/personalisation
 *            /designs` creates the design that references the asset by id.
 *
 * The published contract states the same sequence: `/store/uploads/sign` returns
 * an `asset_id`, and `DesignInput.asset_ids` takes it back afterwards.
 *
 * A required parent would force the studio to write an empty design before the
 * customer had chosen a photograph — a row recording an intention rather than a
 * fact, which is the thing the stock ledger's "never zero" rule exists to
 * prevent elsewhere in this schema.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE COST, AND WHERE IT IS PAID. Nullable means orphans: a signed URL nobody
 * used, or an upload the customer abandoned before finishing. They are swept by
 * the same §14.4 step 8 job that expires drafts, on the same 30-day clock, and
 * the index below is what lets it find them without scanning every asset the
 * business has ever stored.
 */
export class Migration20260729180000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`ALTER TABLE "design_asset" ALTER COLUMN "design_id" DROP NOT NULL;`);

    // The existing FK stays exactly as it is. `ON DELETE CASCADE` with a
    // nullable column is still correct: a NULL never matches a parent, so an
    // orphan is simply unaffected by a design being deleted.

    // The orphan sweep (§14.4 step 8). Partial on the null case, because that is
    // the entire question — "which uploads never joined a design, and how old
    // are they?" — and the answer is a vanishing fraction of the table.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_asset_orphans" ON "design_asset" ("created_at") WHERE "design_id" IS NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_design_asset_orphans";`);

    // Restoring NOT NULL would fail against any orphan, and there is no parent
    // to invent for one. They are deleted — which is what the sweeper would have
    // done to them anyway, and they reference objects still sitting unscanned in
    // the quarantine prefix.
    this.addSql(`DELETE FROM "design_asset" WHERE "design_id" IS NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ALTER COLUMN "design_id" SET NOT NULL;`);
  }

}
