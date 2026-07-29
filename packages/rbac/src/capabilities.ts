/**
 * The Melted Muse — Capabilities
 *
 * §8: "Permissions are **capability-based**, checked server-side on every
 * request; the UI hides what a role cannot do as a courtesy, never as the
 * control."
 *
 * Fourteen capabilities, one per row of §8's table. Capabilities are named after
 * the *action a person takes*, not after an endpoint, because endpoints move and
 * split and the permission is supposed to survive that. `CHANGE_PRICE` is one
 * capability whether the price is edited on a product, a variant, a bundle or in
 * a bulk import — and §21.5's whole worked example is that staff must not have
 * it, by any route.
 *
 * @see TECHNICAL_ARCHITECTURE.md §8
 */

export const CAPABILITIES = {
  VIEW_ORDERS: 'view_orders',

  /**
   * Cause a §43.3 lifecycle transition. Deliberately *one* capability rather
   * than one per event: which events a role may fire is already decided, row by
   * row, by `allowedActors` in `@tmm/order-lifecycle`. Splitting it here would
   * create a second place to be wrong about the same question.
   */
  TRANSITION_ORDER_STATE: 'transition_order_state',

  /** Review, approve or correct a proof (§37). */
  REVIEW_PROOF: 'review_proof',

  /**
   * Download the print-ready artefact. §30.1 names print-file downloads
   * explicitly in the audit list — this is the customer's artwork, and who took
   * a copy of it is a question that gets asked after the fact.
   */
  DOWNLOAD_PRODUCTION_ARTEFACT: 'download_production_artefact',

  /** Upload a digitised embroidery file (§16). */
  UPLOAD_EMBROIDERY_FILE: 'upload_embroidery_file',

  EDIT_PRODUCT: 'edit_product',

  /**
   * Change a price. Separate from `EDIT_PRODUCT` because §21.5's example turns
   * on exactly this distinction: staff may maintain a product, never its price.
   * A single `EDIT_PRODUCT` capability would silently grant both.
   */
  CHANGE_PRICE: 'change_price',

  ADJUST_STOCK: 'adjust_stock',

  /** Publish a personalisation template — sample-gated by §7.1's publish gate. */
  PUBLISH_TEMPLATE: 'publish_template',

  CREATE_DISCOUNT: 'create_discount',

  ISSUE_REFUND: 'issue_refund',

  MANAGE_USERS_AND_ROLES: 'manage_users_and_roles',

  /** Export a customer's data in response to a DSAR (§19). */
  EXPORT_CUSTOMER_DATA: 'export_customer_data',

  VIEW_AUDIT_LOG: 'view_audit_log',
} as const

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES]

export const ALL_CAPABILITIES: readonly Capability[] = Object.freeze(
  Object.values(CAPABILITIES),
)

/* ========================================================================== *
 * SCOPES
 *
 * §8's grid is not binary. Four cells read "✅ (production-relevant only)",
 * "✅ (pack/ship)", "✅ (production consumption only)" and "⚠️ capped" — grants
 * narrower than the capability itself.
 *
 * Those qualifiers are the most valuable text in the table and the easiest to
 * lose, because the obvious data model for a permissions grid is a boolean. A
 * boolean turns "production may adjust stock for production consumption" into
 * "production may adjust stock", which is a stock-fraud control removed by a
 * type choice.
 *
 * So a grant is never a boolean here. A scoped grant returns the scope, and the
 * caller has to do something with it.
 * ========================================================================== */

export const SCOPES = {
  /**
   * §8: view orders "(production-relevant only)". The production floor sees the
   * orders it has work on, not the whole book — and never the money columns,
   * which is §19's data-minimisation applied to staff as well as to third
   * parties.
   */
  PRODUCTION_RELEVANT_ORDERS_ONLY: 'production_relevant_orders_only',

  /**
   * §8: staff transition "(pack/ship)", production transitions "(production/QC
   * only)". Both are already encoded, per transition row, in `allowedActors` in
   * `@tmm/order-lifecycle`. This scope means: the matrix has said yes, now ask
   * the machine which rows — do not re-implement the answer.
   */
  LIFECYCLE_MACHINE_DECIDES: 'lifecycle_machine_decides',

  /**
   * §8: adjust stock "(production consumption only)". Production may book stock
   * *out* against work it has done; it may not book stock *in*, which is the
   * movement that would let a shortage be papered over.
   */
  PRODUCTION_CONSUMPTION_ONLY: 'production_consumption_only',

  /**
   * §8: manager refunds are "⚠️ capped" by amount. The cap itself is not in the
   * planning document and is not invented here — see `REFUND_CAP_REQUIRED` in
   * `can.ts` and OQ20.
   */
  CAPPED_BY_AMOUNT: 'capped_by_amount',

  /** §8: manager views the audit log "(read)". Nobody at all may write to it — I10 enforces that with a database trigger. */
  READ_ONLY: 'read_only',
} as const

export type Scope = (typeof SCOPES)[keyof typeof SCOPES]
