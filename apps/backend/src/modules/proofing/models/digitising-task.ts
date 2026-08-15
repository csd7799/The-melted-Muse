import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `digitising_task`. Roadmap **E5.3**, decision **D3**.
 *
 * > "order_line_item_id, assigned_to, status, source_proof_id, output_artefact_id,
 * >  due_at. **The manual step §14.3 assumed away.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TABLE THAT EXISTS BECAUSE A DOCUMENT WAS WRONG
 *
 * §14.3 describes a pipeline in which the system generates a print-ready file for
 * every personalised line. §14.1 says teddies are personalised by embroidery. Put
 * together, the teddy line had **no production path at all** — D3's words: *no
 * renderer can generate it.*
 *
 * This row is the honest replacement for the render that cannot happen. Its
 * states are operationally distinct because each is a different answer to "why has
 * this order not moved": `unassigned` is our problem, `awaiting_supplier` is
 * theirs, `rejected` is a conversation. A single `pending` would collapse all
 * three into "somebody look into it".
 *
 * WHY RESUBMISSION IS UNBOUNDED, UNLIKE THE CUSTOMER'S THREE ROUNDS
 *
 * §37.3 bounds the customer at three proofs because a fourth is a phone call.
 * A supplier we are paying is not in that position: capping their attempts would
 * leave the order with no production path rather than with a difficult
 * conversation. `DIGITISING_TRANSITIONS` allows `rejected → submitted` forever,
 * and `due_at` is what keeps that from becoming indefinite.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Risk **R2** is the operational side of this table: a digitising supplier must be
 * identified before Sprint 4, and until one is, every row here sits `unassigned`.
 * That is the correct appearance of an unresolved dependency — visible, counted,
 * and attached to specific orders.
 *
 * @see packages/proofing/src/artefact.ts, DECISIONS.md D3, §14.3, risk R2
 */
export const DigitisingTask = model.define('digitising_task', {
  id: model.id().primaryKey(),

  /** The engine's ids. Not foreign keys — §4.2. */
  order_line_item_id: model.text(),
  order_id: model.text(),

  /**
   * The **approved** proof the stitch file must be digitised from.
   *
   * Not nullable, and a real FK within this module. A stitch file digitised from
   * anything other than the approved proof is a stitch file of artwork nobody
   * approved — and since the teddy proof is a *rendered simulation* (D3's stated
   * consequence), this reference is the only thing tying the physical stitch-out
   * back to a customer's decision.
   */
  source_proof_id: model.text(),

  /** Mirrors `DIGITISING_STATUSES`. */
  status: model
    .enum(['unassigned', 'awaiting_supplier', 'submitted', 'accepted', 'rejected', 'abandoned'])
    .default('unassigned'),

  /**
   * A staff user id or a supplier identifier. Null while `unassigned`.
   *
   * Free text rather than an FK to the engine's user table, because the assignee
   * is routinely *not* a user of this system — R2's supplier is an external
   * workshop with an email address.
   */
  assigned_to: model.text().nullable(),

  /**
   * The artefact produced. Null until a submission is accepted.
   *
   * The pair (`status = 'accepted'`, `output_artefact_id IS NOT NULL`) is enforced
   * by a CHECK in the migration: an accepted task with no file is a line the
   * production board believes is ready and cannot make.
   */
  output_artefact_id: model.text().nullable(),

  /**
   * When the file is needed by.
   *
   * Computed by the caller from the delivery promise, never from a fixed offset —
   * §21.4's capacity table exists precisely because a Diwali week and a February
   * week are not the same week. A task with no deadline competes with the festive
   * queue and loses, which is why this is not nullable.
   */
  due_at: model.dateTime(),

  /** Set on acceptance or rejection. The supplier's turnaround, measurable. */
  resolved_at: model.dateTime().nullable(),

  /**
   * Why a submission was sent back.
   *
   * On the task rather than on the rejected artefact, because the next submission
   * is a new artefact row and the reason has to survive into it — "the underlay
   * shows through the satin on the descender" is the instruction for attempt two.
   */
  rejection_reason: model.text().nullable(),

  /** What the studio wants: thread palette, placement notes, hoop constraints. */
  brief: model.text().nullable(),
})
  .indexes([
    // THE QUEUE. "What is outstanding, soonest deadline first" — the same
    // promise-first ordering §38.3 imposes on the proofing queue, for the same
    // reason. Partial on the live statuses: accepted and abandoned rows are the
    // bulk of the table and never the answer.
    {
      on: ['due_at'],
      where:
        "status IN ('unassigned', 'awaiting_supplier', 'submitted', 'rejected') AND deleted_at IS NULL",
    },

    // "What is this supplier holding?" — the chase, and the invoice check.
    { on: ['assigned_to', 'status'] },

    // One live task per line: a second would mean two people digitising the same
    // teddy, and the artefact table would then have two version-1 claims.
    {
      on: ['order_line_item_id'],
      unique: true,
      where: "status <> 'abandoned' AND deleted_at IS NULL",
    },

    { on: ['order_id'] },
    { on: ['source_proof_id'] },
  ])
