import { model } from "@medusajs/framework/utils"

/**
 * The transactional outbox — roadmap improvement **I4**, gap **G6**, `docs/architecture/erd.md` §6.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS TABLE EXISTS
 *
 * `@tmm/order-lifecycle` *names* the side effects a transition causes —
 * `refund_payment`, `lock_print_file`, `reserve_stock_with_ttl` — and
 * deliberately performs none of them, because §43.4 requires effects to be
 * replayable, retryable and idempotent, and a pure function is none of those.
 *
 * Something still has to perform them. The naive answer is "call the refund API
 * right after the state write", and the ERD's note on this table says why that
 * is not good enough: *"'The database write and the message send both happened'
 * is otherwise a hope."* A process that dies between the two leaves an order
 * marked `cancelled` whose customer was never refunded — and no record that a
 * refund was ever owed.
 *
 * So the effect is not performed at transition time. It is **written to this
 * table in the same transaction as the audit row**, and a dispatcher drains it
 * afterwards. The write and the intent-to-send commit together or not at all;
 * the send itself becomes a retry, not a coin flip.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * This lives in the compliance module because `index.ts` already said it would,
 * and because it shares that module's transaction boundary with `audit_log` —
 * which is the entire mechanism. A row here and a row there must commit as one.
 *
 * NOT append-only, unlike its two neighbours: a dispatcher must be able to move
 * a row from `pending` to `dispatched`. The append-only trigger deliberately
 * does not cover this table.
 *
 * @see docs/architecture/erd.md §6 — the column list this mirrors
 * @see apps/backend/src/jobs/outbox-dispatcher.ts — the drain
 */
export const Outbox = model.define("outbox", {
  id: model.id().primaryKey(),

  /**
   * What to do, in the vocabulary the state machine already speaks — an `Effect`
   * from `packages/order-lifecycle/src/context.ts`, verbatim.
   *
   * Deliberately not a database enum. The effect list grows every sprint, and a
   * `CHECK` constraint here would make adding one a migration; worse, a row
   * already queued under a name later removed from the union would become
   * unreadable. The dispatcher's handler registry is where an unknown topic is
   * caught, and it catches it by leaving the row alone rather than by failing.
   */
  topic: model.text(),

  /**
   * Everything the handler needs, frozen at transition time.
   *
   * A payload, never a reference. If this held only `{ orderId }`, a refund
   * dispatched an hour later would read whatever the order looks like *then* —
   * and the entire point of a transition record is that it describes the moment
   * it happened. This is the same rule §28.2 applies to `proof.design_snapshot`.
   *
   * Subject to §19's redaction rules like any other persisted surface: no card
   * data, tokens, full addresses, phone numbers, gift-note contents or
   * personalisation text land here.
   */
  payload: model.json(),

  /**
   * `pending`  — owed, not yet done. The only state a dispatcher will pick up.
   * `dispatched` — the handler returned successfully. Terminal.
   * `dead`     — retries exhausted. Terminal, and requires a human.
   *
   * There is no `failed`: a failure that will be retried is still `pending`, and
   * conflating "failing right now" with "given up" costs the operator the one
   * distinction they actually need at 2am.
   */
  status: model.enum(["pending", "dispatched", "dead"]).default("pending"),

  /** Dispatch attempts made. Drives the backoff and the dead-letter threshold. */
  attempts: model.number().default(0),

  /**
   * Not before this time. Set to now on write, pushed forward on each failure by
   * the dispatcher's exponential backoff.
   *
   * This column is also what makes a *delayed* effect expressible without a
   * second mechanism — §43.3's 24h and 72h chases are outbox rows with a future
   * `available_at`, not a scheduler entry that can disagree with the database.
   */
  available_at: model.dateTime(),

  /** When the handler succeeded. Null while pending; the audit of the send. */
  dispatched_at: model.dateTime().nullable(),

  /**
   * Why the last attempt failed. Not in `docs/architecture/erd.md`'s column list, added
   * because a `dead` row without a reason is unactionable — the operator's next
   * question is always "why", and the answer would otherwise be somewhere in
   * application logs that §19 permits the pipeline to have dropped by then.
   */
  last_error: model.text().nullable(),
})

export default Outbox
