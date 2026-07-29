import { model } from "@medusajs/framework/utils"

/**
 * §21.4 — stock movements as an append-only ledger rather than a mutable count.
 *
 * The engine's `inventory_level` holds the current quantity and stays
 * authoritative for "can this be sold right now". This table holds *how it got
 * there*. Without it, "the count says 4 but the shelf has 3" is unanswerable;
 * with it, the divergence has a history and §18's nightly reconciliation has
 * something to reconcile against.
 *
 * Seeded in Sprint 1 per improvement I10, alongside the audit log, for the same
 * reason: a ledger that starts late has an opening balance nobody can explain.
 *
 * APPEND-ONLY. A correction is a new compensating row, never an edit — that is
 * the whole point of a ledger, and it is enforced by trigger in the migration.
 */
export const StockLedger = model.define("stock_ledger", {
  id: model.id().primaryKey(),

  /**
   * The engine's `product_variant.id`. Not a foreign key: the variant lives in
   * Medusa's own module and schema, and §4.2's rule is that nothing reaches
   * across a module boundary into another module's tables. Referential
   * integrity here is the application's obligation, and the trade is
   * deliberate — a ledger row must survive a variant being soft-deleted, or the
   * history of a discontinued product disappears with it.
   */
  variant_id: model.text(),

  /**
   * Signed. Negative consumes stock, positive returns it. Never zero — a
   * movement of nothing is not a movement, and allowing it invites rows written
   * to record an intention rather than a fact.
   *
   * Enforced by `CK_stock_ledger_delta_nonzero` (Migration20260729130000), not
   * by this comment.
   */
  delta: model.number(),

  /**
   * Why the stock moved. An enum rather than free text because §34's remake
   * rate, §18's reconciliation and the §0.5 metrics all depend on being able to
   * group by cause — and a text column becomes "adjustment", "Adjustment" and
   * "adj" within a month.
   *
   * `production_consumption` is separated from `sale` because they answer
   * different questions: one is revenue, the other is capacity.
   */
  reason: model.enum([
    "sale",
    "return",
    "manual_adjustment",
    "production_consumption",
    "remake",
    "reservation_release",
    "stock_receipt",
    "opening_balance",
  ]),

  /**
   * The thing that caused the movement — an order id, a QC record id, a manual
   * adjustment's audit-log id. Nullable only for `opening_balance`, which by
   * definition has no antecedent.
   *
   * The column stays nullable because `opening_balance` needs it to be; the
   * "only for" half is enforced by `CK_stock_ledger_reference_required`
   * (Migration20260729130000).
   */
  reference_id: model.text().nullable(),
})
