import { model } from "@medusajs/framework/utils"

/**
 * §27.2 — "Every state change is auditable. Actor, timestamp, before, after —
 * append-only, including changes made by the system."
 *
 * This table is evidence, not diagnosis. Application logs (§19) answer "why did
 * this break"; this answers "who changed this order's state, when, and what did
 * it look like before". §43.3 makes the distinction concrete: a proof approval
 * recorded here is "the evidence in any later dispute".
 *
 * Seeded in Sprint 1 rather than later, per roadmap improvement I10 — the cost
 * is "none if done first; expensive later", because retrofitting an audit trail
 * leaves a period of history that cannot be explained.
 *
 * APPEND-ONLY. Enforced by a database trigger, not by convention — see the
 * migration in ../migrations. Nothing in this codebase may update or delete a
 * row here, including the retention job (§30.3): the audit log is explicitly
 * excluded from log-pipeline purging.
 */
export const AuditLog = model.define("audit_log", {
  id: model.id().primaryKey(),

  /**
   * Nullable because `system` actors have no user row. A scheduled transition —
   * the proof cut-off cancelling an order (ADR 0002) — is still an auditable
   * state change, and §27.2 requires it be recorded "including changes made by
   * the system".
   */
  actor_id: model.text().nullable(),

  /**
   * Mirrors the four RBAC roles of §21.5/§30.1, plus the two actors that are not
   * staff: the customer (who approves their own proof) and the system.
   */
  actor_role: model.enum([
    "owner",
    "manager",
    "staff",
    "production",
    "customer",
    "system",
  ]),

  /** Verb, past tense, snake_case. e.g. `order_transitioned`, `price_changed`. */
  action: model.text(),

  /** e.g. `order`, `order_line_item`, `product_variant`, `proof`. */
  entity_type: model.text(),
  entity_id: model.text(),

  /**
   * Before and after are nullable independently: a creation has no `before`, a
   * deletion has no `after`. Both are redacted at the write site — §19 requires
   * card data, passwords, tokens, full addresses, phone numbers, email
   * addresses, gift-note contents and personalisation text never be persisted
   * to a diagnostic surface.
   */
  before: model.json().nullable(),
  after: model.json().nullable(),

  /**
   * Nullable: a scheduled job has no request and therefore no source address.
   * Stored as text rather than Postgres `inet` because the value arrives from a
   * proxy header and may be a comma-separated forwarding chain; parsing it into
   * a strict type at the write site would discard evidence.
   */
  ip: model.text().nullable(),

  /**
   * When the change happened, which is not necessarily when the row was written
   * — a queued job may record an event minutes after it occurred. `created_at`
   * (added automatically) is the write time; this is the event time. Keeping
   * both is what makes a delayed write distinguishable from a delayed change.
   */
  occurred_at: model.dateTime(),
})
