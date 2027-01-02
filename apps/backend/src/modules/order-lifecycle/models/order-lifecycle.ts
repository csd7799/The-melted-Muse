import { model } from '@medusajs/framework/utils'

/**
 * The operational state of an order — `DECISIONS.md` **D4**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A ROW AND NOT A COLUMN ON MEDUSA'S ORDER
 *
 * §43.3's state machine is ours, not the engine's. Medusa's own `order` keeps
 * `payment_status` (money) and `fulfillment_status` (shipment); this table keeps
 * `lifecycle_state` (operations). Three separate statuses over one order is
 * exactly what D4 rules on: each has one owner, and none of them derives the
 * others.
 *
 * Keeping it in our own module rather than patching a column onto the engine's
 * table means an engine upgrade cannot silently reshape the one piece of state
 * production depends on.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The counter fields exist because §43.3's guards read them and a pure function
 * cannot query a database. They are stored per order and passed into the machine
 * as context, honouring §43.3's "state is stored, never derived" for the inputs
 * of a decision as much as for the decision itself.
 *
 * @see packages/order-lifecycle — the machine these rows feed
 * @see docs/architecture/erd.md §2
 */
export const OrderLifecycle = model
  .define('order_lifecycle', {
    id: model.id().primaryKey(),

    /** Medusa's order id. One row per order — the unique index enforces it. */
    order_id: model.text().unique(),

    /**
     * §43.3's state. Written ONLY by the transition endpoint, and only with a
     * value the machine returned. No screen writes this.
     */
    lifecycle_state: model.text(),

    /**
     * Set once at checkout from the cart's lines, then never recomputed.
     *
     * It drives the two most expensive rules in the business — the routing
     * branch at `paid`, and the refusal to cancel once production has begun. A
     * design deleted or expired later must never quietly turn a personalised
     * order into an ordinary one.
     */
    has_personalised_line: model.boolean().default(false),

    /** Proof rounds consumed. Bounded at three, then escalation (§37.3). */
    proof_rounds_used: model.number().default(0),

    /** Chases sent on the current proof, at 24h and 72h (§43.3). Reset per proof. */
    chase_attempts_made: model.number().default(0),
  })
  /**
   * The proofing queue and the dispatch view both filter on state and order by
   * age — the two screens §21.5 says the owner spends ninety percent of their
   * time in. An index that exists for a stated reason (docs/architecture/erd.md §8).
   */
  .indexes([{ on: ['lifecycle_state', 'created_at'] }])

export default OrderLifecycle
