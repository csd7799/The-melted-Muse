import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Add `expired` to `design.status`.
 *
 * §43.4: "The OpenAPI file is the source, not a description written afterwards
 * … **if the implementation and this file disagree, this file is right and the
 * implementation is a bug**." `components.schemas.Design.status` publishes
 * `[draft, attached, ordered, expired]`; E4.1's table shipped the first three.
 * This is that bug, closed in the direction the rule requires.
 *
 * WHY THE CONTRACT IS RIGHT ON THE MERITS TOO. A design that has outlived its
 * retention window is not absent, it is *finished*. A customer following a
 * month-old studio link — from a saved tab, a shared message, an abandoned-cart
 * email — should be told the design expired and offered a fresh start. A 404 is
 * indistinguishable from a broken link and produces a support ticket rather than
 * a second attempt at the purchase.
 *
 * Marking and erasing are therefore two steps: this status is the message,
 * §30.3's purge is the erasure, and they answer different obligations.
 *
 * Separate migration rather than an edit to Migration20260729160000, because
 * that one may already have run. §31.2: migrations are forward-only, versioned,
 * and applied by the pipeline — never edited after the fact.
 */
export class Migration20260729170000 extends Migration {

  override async up(): Promise<void> {
    // Postgres cannot widen a CHECK in place, so it is dropped and re-added.
    // Both statements are idempotent, so a re-run is harmless.
    this.addSql(`ALTER TABLE "design" DROP CONSTRAINT IF EXISTS "design_status_check";`);
    this.addSql(`ALTER TABLE "design" ADD CONSTRAINT "design_status_check" CHECK ("status" IN ('draft', 'attached', 'ordered', 'expired'));`);

    // The retention sweeper's index was partial on `status = 'draft'`, which was
    // right when a draft was the only thing that expired. An `attached` design
    // — sitting in an abandoned cart — expires on the same 30-day clock (§14.4
    // step 8: "uploads for abandoned carts are deleted after 30 days"), and the
    // old predicate would have hidden exactly those rows from the sweeper.
    //
    // `ordered` and `expired` stay out of it: the first is retained for the
    // reorder window on §30.3's separate clock, and the second has already been
    // swept.
    this.addSql(`DROP INDEX IF EXISTS "IDX_design_expiry_sweep";`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_expiry_sweep" ON "design" ("expires_at") WHERE "status" IN ('draft', 'attached') AND "expires_at" IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    // Narrowing back would fail against any row already `expired`, so those are
    // returned to `draft` first — the state they would have been in had this
    // migration never run.
    this.addSql(`UPDATE "design" SET "status" = 'draft' WHERE "status" = 'expired';`);

    this.addSql(`ALTER TABLE "design" DROP CONSTRAINT IF EXISTS "design_status_check";`);
    this.addSql(`ALTER TABLE "design" ADD CONSTRAINT "design_status_check" CHECK ("status" IN ('draft', 'attached', 'ordered'));`);

    this.addSql(`DROP INDEX IF EXISTS "IDX_design_expiry_sweep";`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_expiry_sweep" ON "design" ("expires_at") WHERE "status" = 'draft' AND "expires_at" IS NOT NULL AND deleted_at IS NULL;`);
  }

}
