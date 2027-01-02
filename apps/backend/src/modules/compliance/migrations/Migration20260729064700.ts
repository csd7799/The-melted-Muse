import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Append-only enforcement for `audit_log` and `stock_ledger`.
 *
 * The ERD's rule (docs/architecture/erd.md §1) is that `UPDATE` and `DELETE` are "revoked at
 * the database role level, not merely avoided by convention". This migration
 * implements that, and then goes one step further, because a plain `REVOKE` has
 * a hole worth naming:
 *
 *   **A table's owner bypasses `REVOKE`.** In development the application
 *   connects as the same role that created the tables, so revoking `UPDATE` and
 *   `DELETE` from that role changes nothing at all — the gate would read as
 *   enforced while being trivially bypassable, which is worse than no gate.
 *
 * So enforcement is a trigger, which no role bypasses, and the `REVOKE` is kept
 * as defence in depth for the production topology where the application role is
 * not the owner (§30.1's least privilege).
 *
 * `deleted_at` exists on both tables because Medusa adds it to every model. It
 * is unusable here by design: a soft delete is an `UPDATE`, so the trigger
 * refuses it too. These tables have no deletion of any kind, soft or hard — the
 * audit log is explicitly excluded from retention purging (§19), and a stock
 * movement that can vanish silently changes every balance computed after it.
 */
export class Migration20260729064700 extends Migration {

  override async up(): Promise<void> {
    // One shared function; the offending table names itself via TG_TABLE_NAME so
    // the error points at the real table rather than at a generic guard.
    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_refuse_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION
          '% is append-only: % is not permitted. Append a compensating row instead.',
          TG_TABLE_NAME, TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$;
    `);

    for (const table of ["audit_log", "stock_ledger"]) {
      this.addSql(`DROP TRIGGER IF EXISTS "${table}_append_only" ON "${table}";`);
      this.addSql(`
        CREATE TRIGGER "${table}_append_only"
        BEFORE UPDATE OR DELETE ON "${table}"
        FOR EACH ROW EXECUTE FUNCTION tmm_refuse_mutation();
      `);

      // Defence in depth for the production topology, where the application
      // role is not the table owner. A no-op when it is.
      this.addSql(`REVOKE UPDATE, DELETE, TRUNCATE ON "${table}" FROM PUBLIC;`);
    }

    // §5.6: "indexes that exist for a stated reason".
    //
    // stock_ledger(variant_id, created_at) — the nightly reconciliation job
    // (§18) sums movements per variant in time order. Without this it is a
    // sequential scan that grows with every sale the business ever makes.
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_stock_ledger_variant_created"
      ON "stock_ledger" ("variant_id", "created_at");
    `);

    // audit_log(entity_type, entity_id, occurred_at) — the access pattern is
    // always "show me everything that happened to this order", from the admin
    // order screen and from any dispute. Ordered by event time, not write time,
    // because those differ whenever a queued job records the entry.
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_audit_log_entity_occurred"
      ON "audit_log" ("entity_type", "entity_id", "occurred_at" DESC);
    `);
  }

  override async down(): Promise<void> {
    for (const table of ["audit_log", "stock_ledger"]) {
      this.addSql(`DROP TRIGGER IF EXISTS "${table}_append_only" ON "${table}";`);
    }
    this.addSql(`DROP FUNCTION IF EXISTS tmm_refuse_mutation();`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_stock_ledger_variant_created";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_audit_log_entity_occurred";`);
  }

}
