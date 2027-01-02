import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * The two `stock_ledger` invariants that were documented but not enforced.
 *
 * `models/stock-ledger.ts` states both as rules — delta is "Never zero", and
 * `reference_id` is "Nullable only for `opening_balance`" — but the schema
 * carried neither, so both were comments a writer could contradict without
 * anything noticing.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS MATTERS MORE ON THIS TABLE THAN ON AN ORDINARY ONE
 *
 * `stock_ledger` is append-only, enforced by trigger (Migration20260729064700).
 * On a mutable table a bad row is an `UPDATE` away from being fixed. Here it is
 * permanent: the only correction is a compensating row, which means a malformed
 * entry is not cleaned up but *explained*, forever, in every reconciliation that
 * reads the table afterwards.
 *
 * That asymmetry is the argument for validating on the way in. It is also why
 * this is cheap now and expensive later — the table currently holds one row.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY `audit_log` GETS NO EQUIVALENT CONSTRAINT
 *
 * The obvious parallel would be to require that `audit_log` carries at least one
 * of `before` / `after`, since a row with neither appears to record nothing. It
 * is deliberately NOT added: §27.3 requires print-file downloads to be
 * access-logged, and an access is an event with no state change — no before, no
 * after, and legitimately so. Constraining it would forbid exactly the records
 * §30.1 asks for.
 *
 * @see docs/architecture/erd.md §1  — the append-only rule
 * @see §21.4           — stock movements as a ledger
 */
export class Migration20260729130000 extends Migration {

  override async up(): Promise<void> {
    /**
     * Postgres has no `ADD CONSTRAINT IF NOT EXISTS`, so each is dropped first.
     * This mirrors the `DROP TRIGGER IF EXISTS` / `CREATE TRIGGER` pairing in
     * Migration20260729064700 and makes the migration safe to re-run against a
     * database where the constraint was applied by hand.
     */
    this.addSql(`
      ALTER TABLE "stock_ledger"
      DROP CONSTRAINT IF EXISTS "CK_stock_ledger_delta_nonzero";
    `);
    /**
     * "Never zero — a movement of nothing is not a movement, and allowing it
     * invites rows written to record an intention rather than a fact."
     * (models/stock-ledger.ts). A zero-delta row also silently corrupts nothing
     * and explains nothing, which is the worst combination in a ledger read by
     * a reconciliation job.
     */
    this.addSql(`
      ALTER TABLE "stock_ledger"
      ADD CONSTRAINT "CK_stock_ledger_delta_nonzero"
      CHECK ("delta" <> 0);
    `);

    this.addSql(`
      ALTER TABLE "stock_ledger"
      DROP CONSTRAINT IF EXISTS "CK_stock_ledger_reference_required";
    `);
    /**
     * Every movement has a cause. `opening_balance` is the single exception —
     * "by definition has no antecedent" — so it is the only reason permitted to
     * carry a null reference.
     *
     * Stated as `reason = 'opening_balance' OR reference_id IS NOT NULL` rather
     * than as a strict equivalence on purpose: an opening balance MAY carry a
     * reference (to the stock-take that produced it), it simply is not required
     * to. Forbidding one would enforce a rule the model does not state.
     */
    this.addSql(`
      ALTER TABLE "stock_ledger"
      ADD CONSTRAINT "CK_stock_ledger_reference_required"
      CHECK ("reason" = 'opening_balance' OR "reference_id" IS NOT NULL);
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`
      ALTER TABLE "stock_ledger"
      DROP CONSTRAINT IF EXISTS "CK_stock_ledger_delta_nonzero";
    `);
    this.addSql(`
      ALTER TABLE "stock_ledger"
      DROP CONSTRAINT IF EXISTS "CK_stock_ledger_reference_required";
    `);
  }

}
