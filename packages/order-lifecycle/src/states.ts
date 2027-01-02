/**
 * The Melted Muse — Order lifecycle states
 *
 * The exact state set from Website Planning Document v6.0 §43.3. Nothing is
 * added, nothing is renamed, and nothing is inferred — §43.3 is a set of
 * decisions about money, production and liability, so a state that is not in
 * that table does not exist here either.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO RULES FROM §43.3 THAT SHAPE THIS ENTIRE PACKAGE
 *
 *   1. "State is stored, never derived."  The order carries its state as a
 *      column. Nothing in this package reads other records to work out where an
 *      order is. Inferring state from the presence of a proof row or a shipment
 *      row produces two components that disagree about whether something shipped.
 *
 *   2. "The only path into `in_production` for an order containing a
 *      personalised line is through `proof_approved`."  §43.3 calls the guard
 *      that enforces this "the single most valuable line of code in the system".
 *      It is `guardProofApprovedBeforeProduction` in `transitions.ts`.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * No TypeScript `enum` is used. The repo compiles with `erasableSyntaxOnly`
 * (see `tsconfig.base.json`) so that Node can strip types natively without a
 * build step; `enum` emits runtime code and is therefore not erasable. A frozen
 * const object plus a derived union type gives the same safety.
 *
 * @see §43.3 Order lifecycle — the state machine
 * @see DECISIONS.md D4 — `order.lifecycle_state` is the single operational machine
 */

export const ORDER_LIFECYCLE_STATES = {
  /** Checkout submitted. Stock is reserved with a TTL; the reservation releases itself if payment never confirms. */
  PENDING_PAYMENT: 'pending_payment',

  /** Payment webhook confirmed, signature verified, handled idempotently (§43.4). */
  PAID: 'paid',

  /** Payment failed or timed out. Reservation released; the recovery flow in §23.1 is triggered. */
  PAYMENT_FAILED: 'payment_failed',

  /** The order contains at least one personalised line and is in the proofing queue (§21.5). Production must not begin. */
  AWAITING_PROOF: 'awaiting_proof',

  /** A proof has been sent on a signed, expiring link. The response SLA clock is running (§37.1). */
  PROOF_SENT: 'proof_sent',

  /** The customer approved, with a timestamp. This record is the evidence in any later dispute. */
  PROOF_APPROVED: 'proof_approved',

  /** The customer did not respond by the chase cut-off. Refunded. §43.3: "Never guess and produce." */
  CANCELLED_NO_RESPONSE: 'cancelled_no_response',

  /** Production has begun. The print file is locked and the design is immutable from this point. */
  IN_PRODUCTION: 'in_production',

  /** QC failed (§36.3). Never returns to the customer. Cost and cause are recorded — this is the remake rate in §0.5. */
  REMAKE: 'remake',

  /** Ready for packing — reached either by skipping the proofing branch entirely, or by passing QC. */
  READY_TO_PACK: 'ready_to_pack',

  /** Packed to the standard in §36.4. */
  PACKED: 'packed',

  /** Handed to the courier; tracking sent to the customer. */
  SHIPPED: 'shipped',

  /** Delivery confirmed; the review request is scheduled (§23.1). */
  DELIVERED: 'delivered',

  /** Cancelled on request before production began. Full refund. */
  CANCELLED: 'cancelled',
} as const

export type OrderLifecycleState =
  (typeof ORDER_LIFECYCLE_STATES)[keyof typeof ORDER_LIFECYCLE_STATES]

/**
 * Every state, in the order §43.3 presents them. Useful for exhaustiveness
 * tests, for the admin filter list, and for the database CHECK constraint that
 * mirrors this union (see `docs/architecture/erd.md`).
 */
export const ALL_ORDER_LIFECYCLE_STATES: readonly OrderLifecycleState[] =
  Object.freeze(Object.values(ORDER_LIFECYCLE_STATES))

/**
 * States from which no further transition is legal.
 *
 * `delivered` is terminal for the Phase 1 lifecycle. Returns and post-delivery
 * refunds are **deliberately not modelled here**: §43.3 does not define them,
 * and inventing them would be exactly the kind of quiet policy authorship this
 * package exists to prevent. When the returns policy is ruled on, it arrives as
 * new states and new rows in the transition table, not as a special case.
 */
export const TERMINAL_STATES: readonly OrderLifecycleState[] = Object.freeze([
  ORDER_LIFECYCLE_STATES.DELIVERED,
  ORDER_LIFECYCLE_STATES.CANCELLED,
  ORDER_LIFECYCLE_STATES.CANCELLED_NO_RESPONSE,
  ORDER_LIFECYCLE_STATES.PAYMENT_FAILED,
])

/**
 * The state an order is created in. §43.3's first row has no `from` state:
 * "— / Checkout submitted / pending_payment".
 */
export const INITIAL_STATE: OrderLifecycleState =
  ORDER_LIFECYCLE_STATES.PENDING_PAYMENT

/**
 * States that count as "before production" for the cancellation rule in §43.3:
 * "Any state before `in_production` / Cancellation requested / `cancelled` /
 * Full refund."
 *
 * Terminal states are excluded — an order that is already cancelled or already
 * failed cannot be cancelled again.
 */
export const STATES_BEFORE_PRODUCTION: readonly OrderLifecycleState[] =
  Object.freeze([
    ORDER_LIFECYCLE_STATES.PENDING_PAYMENT,
    ORDER_LIFECYCLE_STATES.PAID,
    ORDER_LIFECYCLE_STATES.AWAITING_PROOF,
    ORDER_LIFECYCLE_STATES.PROOF_SENT,
    ORDER_LIFECYCLE_STATES.PROOF_APPROVED,
    ORDER_LIFECYCLE_STATES.READY_TO_PACK,
  ])

export function isTerminalState(state: OrderLifecycleState): boolean {
  return TERMINAL_STATES.includes(state)
}

export function isBeforeProduction(state: OrderLifecycleState): boolean {
  return STATES_BEFORE_PRODUCTION.includes(state)
}
