import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `proof`. Roadmap **E5.1**.
 *
 * > "order_line_item_id, **design_snapshot (jsonb)**, render_key, status, round,
 * >  generated_at, sent_at, responded_at, responded_by, staff_notes,
 * >  change_request_text. `design_snapshot` is a **frozen copy, never a
 * >  reference** — §28.2's stated reason: editing a template must never rewrite
 * >  history. `round ≤ 3`, then escalation (§43.3)."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE COLUMN THIS TABLE EXISTS FOR
 *
 * `design_snapshot`. Everything else here is bookkeeping around it.
 *
 * The tempting design is `template_id` plus `design_id` and a join at render
 * time. It is wrong, and §28.2 says why in one line: *editing a template must
 * never rewrite history.* Move an area 3mm in November and every proof approved
 * in October silently becomes a proof of something else — and the evidence that
 * the customer approved a different thing no longer exists anywhere. The order
 * would then print correctly against a template nobody agreed to.
 *
 * `design.status = 'ordered'` is frozen by a trigger for the same reason, and it
 * is only half the guarantee: it freezes the customer's *values*, which are
 * meaningless without the geometry, fonts, DPI and colour profile they were
 * composed against. This column is the other half. `takeSnapshot` in
 * `@tmm/proofing` is what fills it, and it refuses rather than repairs when the
 * design and the template disagree.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * **THE COPY IS NOT TAKEN HERE. IT IS COPIED IN FROM THE ORDER LINE (E4.7).**
 *
 * A proof is rendered after payment confirms, by a queued job. Calling
 * `takeSnapshot` at that moment would read the template *as it is then* — and
 * §14.3 is about a **placed order**: "later edits to the template must never
 * alter what a placed order looks like." The window between the money being
 * agreed and the render running is unbounded, and longer exactly when the queue
 * is busiest (§38.3).
 *
 * So `POST /store/checkout` freezes the snapshot onto the order line's metadata
 * at the instant the price is agreed — beside `invoice_basis`, which is frozen
 * there for the same reason — and proof generation reads it with
 * `frozenDesignOf` in `apps/backend/src/lib/design-snapshot.ts`. That function
 * **throws** for a line that names a design and carries no snapshot rather than
 * re-deriving one, because re-deriving is precisely the substitution this note
 * exists to prevent.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY A PROOF HAS ITS OWN STATUS AND IT IS NOT THE ORDER'S
 *
 * An order has one `lifecycle_state` (D4). It may have several proofs — one per
 * personalised line per round — and a two-line order can have one line approved
 * while the other is being re-rendered. Collapsing the two would make that order
 * unrepresentable. §43.3's machine answers "may this order go into production";
 * this column answers "what happened to this piece of artwork".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/snapshot.ts, §14.5, §28.2, §37.3
 */
export const Proof = model.define('proof', {
  id: model.id().primaryKey(),

  /**
   * The engine's `order_line_item.id`, and the engine's `order.id` alongside it.
   * Neither is a foreign key — §4.2's module boundary rule, consistent with every
   * other cross-module reference in this codebase.
   *
   * `order_id` is denormalised on purpose rather than reached through the line
   * item. The proofing queue's every read is "proofs for orders in this state",
   * the chase scheduler's every read is "proofs for this order", and both would
   * otherwise cross a module boundary to resolve a parent that never changes.
   */
  order_line_item_id: model.text(),
  order_id: model.text(),

  /**
   * The frozen copy. Shaped like `DesignSnapshot` in `@tmm/proofing`, which
   * carries its own `schemaVersion` so a document written today stays readable by
   * code that has moved on.
   *
   * Never updated. A change request produces a *new* proof row with a new
   * snapshot; this one keeps `changes_requested` and its original artwork,
   * because "what did round 2 look like" is a question a dispute asks.
   */
  design_snapshot: model.json(),

  /**
   * `contentHash(snapshot)` — a 64-bit fingerprint of the artwork, excluding the
   * timestamp.
   *
   * Stored rather than recomputed so the artefact job can ask "have I already
   * made this exact file?" with an indexed equality read. Excluding `takenAt` is
   * what makes a retry after a crash produce the same key instead of a second
   * file (see `hashableContent`).
   */
  snapshot_hash: model.text(),

  /** The rendered proof image the customer is shown. Null until the render lands. */
  render_key: model.text().nullable(),

  /**
   * Mirrors `PROOF_STATUSES` in `@tmm/proofing`. The CHECK in the migration
   * mirrors this list; the union is the error message, the constraint is the
   * guarantee.
   */
  status: model
    .enum([
      'pending_render',
      'awaiting_review',
      'rejected_internally',
      'sent',
      'approved',
      'changes_requested',
      'escalated',
      'expired_no_response',
      'superseded',
    ])
    .default('pending_render'),

  /**
   * 1, 2 or 3 — §37.3's bound, `CHECK`ed at 3 in the migration.
   *
   * The *authoritative* counter is `order_lifecycle.proof_rounds_used`, because
   * that is what the machine's guard reads (D4: transitions are the only writer).
   * This is the round **this artwork** was produced for, which is not the same
   * question: a two-line order on its second round has two proofs at round 2, and
   * the order has consumed one round, not two.
   */
  round: model.number().default(1),

  /**
   * The auto-flags from `flagProof`, stored as taken.
   *
   * Stored rather than recomputed on every queue render for two reasons. The
   * cheap one: the batch screen would otherwise re-run the whole flag pass for
   * forty proofs on every page load. The load-bearing one: a flag is a statement
   * about *this* proof at the moment it was rendered, and recomputing it against
   * today's thresholds would silently change what a reviewer was warned about
   * after they acted on it.
   */
  flags: model.json().nullable(),

  generated_at: model.dateTime().nullable(),

  /**
   * When the proof went to the customer. **The C1 clock starts here** — every
   * chase offset and the cut-off are measured from it (`buildChaseSchedule`), so
   * a null here with `status = 'sent'` is an order nothing will ever chase.
   */
  sent_at: model.dateTime().nullable(),

  responded_at: model.dateTime().nullable(),

  /**
   * Who decided. `customer` for the ordinary path; a staff actor id when an
   * approval was recorded on the customer's behalf, which OQ5 has not yet ruled
   * on — so the column records who, and the route decides who may.
   */
  responded_by: model.text().nullable(),

  /**
   * Chases sent **on this proof**, not on this order.
   *
   * Per-proof by OQ4's default: a new proof starts a new response window, so a
   * customer who engaged twice and then went quiet gets the full chase sequence
   * rather than fewer than one who was silent from the start. The machine reads
   * the order's counter; the transition endpoint resets it on `proof_sent`.
   */
  chase_attempts_made: model.number().default(0),

  /** Internal. Never shown to the customer — §19's data minimisation cuts both ways. */
  staff_notes: model.text().nullable(),

  /**
   * The customer's own words, bounded at `MAX_CHANGE_REQUEST_CHARACTERS`.
   *
   * On the proof that was *superseded*, not on its successor: this is what the
   * customer said about **this** artwork. Reading round 2's request off round 2's
   * row is what lets the studio see the instruction next to the thing it was
   * about.
   */
  change_request_text: model.text().nullable(),
})
  .indexes([
    // §5.6 names this one explicitly: "`proof(status, sent_at)` for the ageing
    // alert (§31.3)". It is also the chase scheduler's only read — "sent proofs,
    // oldest first" — and the proofing queue's status filter.
    { on: ['status', 'sent_at'] },

    // "The proofs for this order", asked on every order screen and by every
    // transition that touches the proofing branch.
    { on: ['order_id'] },

    // The current proof for a line, and its history. Not unique: a line has one
    // row per round, and §27.2 keeps history because history is evidence.
    { on: ['order_line_item_id', 'round'] },

    // "Have we already rendered exactly this artwork?" — the artefact job's
    // idempotency check, and the reorder path's shortcut.
    { on: ['snapshot_hash'] },
  ])
