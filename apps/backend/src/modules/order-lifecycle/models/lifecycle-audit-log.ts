import { model } from '@medusajs/framework/utils'

/**
 * The append-only audit trail for every lifecycle transition (§28.3, §43.3).
 *
 * > §43.3: "Every transition is audited. Actor, timestamp, before and after,
 * > written to the append-only `audit_log` — **including transitions performed
 * > by the system rather than a person**."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * REFUSALS ARE AUDITED TOO
 *
 * `to_state` is nullable precisely so a refusal can be recorded: nothing moved,
 * but something was attempted. §43.3's closing bullet asks for exceptions to
 * "appear in the data", and a cancellation refused because the goods were
 * already in production is exactly the event that becomes a customer complaint
 * three weeks later. A refusal that leaves no trace is an exception that never
 * happened.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Append-only is not yet enforced at the database role level.** The ERD
 * requires `UPDATE` and `DELETE` to be revoked from the application role rather
 * than merely avoided by convention; that is a migration against the deployment
 * role, not a model definition, and it belongs with E0.11's role work. Until
 * then this is append-only by discipline, which is weaker — tracked as OQ11.
 *
 * @see docs/architecture/erd.md §5
 */
export const LifecycleAuditLog = model
  .define('lifecycle_audit_log', {
    id: model.id().primaryKey(),

    order_id: model.text(),

    /** What happened in the world — never a target state (§43.3). */
    event: model.text(),

    from_state: model.text(),

    /** Null on a refusal. Nothing moved. */
    to_state: model.text().nullable(),

    actor_id: model.text(),
    actor_role: model.text(),

    /** `applied` or `refused`. */
    outcome: model.text(),

    /** The machine's refusal code, e.g. `personalised_goods_not_cancellable`. */
    refusal_code: model.text().nullable(),

    /**
     * Required for exception transitions, so an override "appears in the data"
     * (§43.3) instead of looking like routine work.
     */
    reason: model.text().nullable(),

    /**
     * When the real-world event happened — supplied by the caller, not read from
     * a clock inside the machine. Distinct from `created_at`, which is when we
     * wrote the row.
     */
    occurred_at: model.dateTime(),
  })
  .indexes([{ on: ['order_id', 'occurred_at'] }])

export default LifecycleAuditLog
