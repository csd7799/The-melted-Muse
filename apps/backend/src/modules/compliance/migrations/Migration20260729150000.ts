import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Constraints and query indexes for the transactional outbox (I4, G6,
 * `docs/architecture/erd.md` §6).
 *
 * **The table itself is created by `Migration20260729072116`**, which the model
 * generator owns and keeps in step with `.snapshot-compliance.json`. This
 * migration adds only what a generator cannot infer from a model definition:
 * partial indexes and CHECK constraints. Keeping the two separate is what stops
 * the next `medusa db:generate compliance` from proposing to recreate a table
 * that already exists.
 *
 * Three things about this table are deliberate and worth stating here rather
 * than only in the model:
 *
 * 1. **It is NOT covered by `tmm_refuse_mutation()`.** Its two neighbours in
 *    this module are append-only by trigger; this one must be updatable, because
 *    moving a row from `pending` to `dispatched` is the whole mechanism. The
 *    append-only trigger is applied per table, so nothing needs undoing — but a
 *    reader who knows the module's rule will ask, and the answer is here.
 *
 * 2. **The dispatcher index is partial.** `outbox` accumulates every effect the
 *    business ever emits, and all of it ends up `dispatched`. The dispatcher
 *    only ever asks for `pending` rows that are due, so indexing the whole table
 *    would spend space and write time on rows no query will ever look at again.
 *
 * 3. **`status`'s CHECK constraint** comes from the model's enum, per the ERD §1
 *    rule that enumerations are enforced by constraints mirroring the TypeScript
 *    unions rather than trusted to the application layer. The two added below
 *    are the ones the model cannot state.
 */
export class Migration20260729150000 extends Migration {

  override async up(): Promise<void> {
    // The dispatcher's only query: the oldest due, pending rows. Partial, so the
    // index holds the backlog rather than the archive.
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_outbox_pending_due"
      ON "outbox" ("available_at")
      WHERE "status" = 'pending' AND "deleted_at" IS NULL;
    `);

    // The operator's query: "what has been given up on". Small by construction —
    // if it is not, that is the alert.
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_outbox_dead"
      ON "outbox" ("created_at" DESC)
      WHERE "status" = 'dead' AND "deleted_at" IS NULL;
    `);

    // attempts cannot be negative, and a dispatched row must carry the timestamp
    // that says when. Both are invariants the dispatcher maintains; a constraint
    // is what makes a future second writer maintain them too.
    this.addSql(`
      ALTER TABLE "outbox"
      ADD CONSTRAINT "CK_outbox_attempts_non_negative"
      CHECK ("attempts" >= 0);
    `);
    this.addSql(`
      ALTER TABLE "outbox"
      ADD CONSTRAINT "CK_outbox_dispatched_has_timestamp"
      CHECK (("status" = 'dispatched') = ("dispatched_at" IS NOT NULL));
    `);
  }

  /** Drops only what `up` added. The table belongs to Migration20260729072116. */
  override async down(): Promise<void> {
    this.addSql(`ALTER TABLE "outbox" DROP CONSTRAINT IF EXISTS "CK_outbox_dispatched_has_timestamp";`);
    this.addSql(`ALTER TABLE "outbox" DROP CONSTRAINT IF EXISTS "CK_outbox_attempts_non_negative";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_outbox_dead";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_outbox_pending_due";`);
  }

}
