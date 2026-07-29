/**
 * The Melted Muse — Transition context, actors, effects and audit
 *
 * Everything a guard is allowed to read, and everything a transition produces.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS PACKAGE PERFORMS NO SIDE EFFECTS
 *
 * §43.3's table has a "Guard and side effect" column: reserve stock, release a
 * reservation, refund, send a confirmation, lock a print file. This package
 * *names* those effects and returns them; it never performs one. Three reasons:
 *
 *   1. TECHNICAL_ARCHITECTURE.md §1 principle 2 — the domain is pure and has no
 *      I/O, no framework and no vendor import, so it is unit-testable in
 *      milliseconds and survives a change of engine.
 *   2. A refund that happens inside a pure function cannot be replayed, retried
 *      or made idempotent. §43.4 requires all three on the money path.
 *   3. The caller writes the state column, the effects and the audit row in one
 *      database transaction. If effects fired here, the write and the effect
 *      could not be atomic.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §43.3, §43.4
 * @see DECISIONS.md D4
 */

import type { OrderEvent } from './events.ts'
import type { OrderLifecycleState } from './states.ts'

/* ========================================================================== *
 * ACTORS (§30.1 roles, DECISIONS.md D6)
 * ========================================================================== */

export const ACTOR_ROLES = {
  /** The platform itself: webhooks, schedulers, the outbox dispatcher. */
  SYSTEM: 'system',
  /** The buyer, acting through the storefront or a signed proof link (no session — D6). */
  CUSTOMER: 'customer',
  OWNER: 'owner',
  MANAGER: 'manager',
  STAFF: 'staff',
  PRODUCTION: 'production',
} as const

export type ActorRole = (typeof ACTOR_ROLES)[keyof typeof ACTOR_ROLES]

export interface Actor {
  readonly role: ActorRole
  /** User id, customer id, or the name of the system process. Never blank — §43.3 requires the actor in every audit row. */
  readonly id: string
}

/* ========================================================================== *
 * CONTEXT — the facts a guard may read
 *
 * Every field here is a column on the order or a counter maintained alongside
 * it. Nothing is derived by querying other tables at guard time: §43.3's "state
 * is stored, never derived" applies to the inputs of a decision as much as to
 * the decision itself.
 * ========================================================================== */

export interface OrderLifecycleContext {
  readonly orderId: string

  /**
   * True if any line on the order carries a personalisation design.
   *
   * This single flag drives the two most expensive rules in the business: the
   * routing branch at `paid`, and the refusal to cancel once production has
   * started. It is set at checkout from the cart's lines and never recomputed —
   * a design deleted later must not silently turn a personalised order into an
   * ordinary one.
   */
  readonly hasPersonalisedLine: boolean

  /**
   * Razorpay webhook signature verification result (§43.4). A payment event
   * without a verified signature is not a payment event.
   */
  readonly paymentSignatureVerified?: boolean

  /** Proof rounds already consumed. Bounded by `MAX_PROOF_ROUNDS` (§37.3). */
  readonly proofRoundsUsed?: number

  /** Chase messages already sent on the current proof, at 24h and 72h (§43.3). */
  readonly chaseAttemptsMade?: number
}

/**
 * §37.3 / §43.3: "Bounded: after three rounds it escalates to a call rather than
 * a fourth proof."
 */
export const MAX_PROOF_ROUNDS = 3

/**
 * §43.3: "Chased at 24 and 72 hours, then refunded." Both chases must have been
 * sent before the cut-off can cancel an order and refund a customer who may
 * simply not have seen the first message.
 */
export const REQUIRED_CHASE_ATTEMPTS = 2

/* ========================================================================== *
 * EFFECTS — named, not performed
 * ========================================================================== */

export const EFFECTS = {
  RESERVE_STOCK_WITH_TTL: 'reserve_stock_with_ttl',
  RELEASE_STOCK_RESERVATION: 'release_stock_reservation',
  /**
   * Return a finished, non-personalised unit to sellable stock as a positive
   * `stock_ledger` movement (§21.4). Distinct from releasing a reservation: a
   * reservation is a promise that can be withdrawn, whereas this is a physical
   * object that exists and must be counted back in. Ruled in DECISIONS.md C7.
   */
  RESTOCK_UNIT: 'restock_unit',
  /**
   * Undo the packing standard in §36.4 before restocking. Named separately
   * because it is warehouse work with a cost, not a database write — the
   * difference between cancelling at `in_production` and at `packed`.
   */
  UNPACK_ORDER: 'unpack_order',
  SEND_ORDER_CONFIRMATION: 'send_order_confirmation',
  TRIGGER_PAYMENT_RECOVERY: 'trigger_payment_recovery',
  ENQUEUE_PROOF_GENERATION: 'enqueue_proof_generation',
  START_PROOF_SLA_CLOCK: 'start_proof_sla_clock',
  RECORD_PROOF_APPROVAL: 'record_proof_approval',
  INCREMENT_PROOF_ROUND: 'increment_proof_round',
  REFUND_PAYMENT: 'refund_payment',
  LOCK_PRINT_FILE: 'lock_print_file',
  FREEZE_DESIGN: 'freeze_design',
  CONSUME_PRODUCTION_CAPACITY: 'consume_production_capacity',
  RECORD_REMAKE_COST_AND_CAUSE: 'record_remake_cost_and_cause',
  SEND_TRACKING: 'send_tracking',
  SCHEDULE_REVIEW_REQUEST: 'schedule_review_request',
  ESCALATE_TO_CALL: 'escalate_to_call',
} as const

export type Effect = (typeof EFFECTS)[keyof typeof EFFECTS]

/* ========================================================================== *
 * REFUSALS
 * ========================================================================== */

export const REFUSAL_CODES = {
  /** No row in §43.3's table matches this (state, event) pair. */
  ILLEGAL_TRANSITION: 'illegal_transition',
  /** The order is in a terminal state; nothing further is legal. */
  TERMINAL_STATE: 'terminal_state',
  /** This actor's role may not cause this transition (§30.1 least privilege). */
  NOT_AUTHORISED: 'not_authorised',
  /** §43.4 — a payment event whose webhook signature did not verify. */
  PAYMENT_SIGNATURE_NOT_VERIFIED: 'payment_signature_not_verified',
  /** §37.3 — three rounds used; the next step is a call, not a fourth proof. */
  PROOF_ROUNDS_EXHAUSTED: 'proof_rounds_exhausted',
  /** §43.3 — the 24h and 72h chases must both have been sent before cancelling. */
  CHASE_ATTEMPTS_INCOMPLETE: 'chase_attempts_incomplete',
  /** §43.3 / §30.4 — personalised goods cannot be resold, so cancellation is refused once production has begun. */
  PERSONALISED_GOODS_NOT_CANCELLABLE: 'personalised_goods_not_cancellable',
  /**
   * Cancellation requested on a non-personalised order that has already been
   * handed to the courier. DECISIONS.md C7 draws the line at the handover: up to
   * `packed` the unit is still ours and cancellation is allowed with a restock;
   * once it is in transit it is a return, and returns are not modelled in
   * Phase 1 (§43.3 defines no return states).
   */
  CANCELLATION_WINDOW_CLOSED: 'cancellation_window_closed',
} as const

export type RefusalCode = (typeof REFUSAL_CODES)[keyof typeof REFUSAL_CODES]

/* ========================================================================== *
 * AUDIT (§28.3, §43.3)
 *
 * "Every transition is audited. Actor, timestamp, before and after, written to
 *  the append-only audit_log — including transitions performed by the system
 *  rather than a person."
 *
 * A *refused* transition is audited too. §43.3's last bullet asks for exceptions
 * to appear in the data; a cancellation refused because the goods were already
 * in production is precisely the kind of event that turns into a customer
 * complaint three weeks later, and it must be in the log.
 * ========================================================================== */

export interface TransitionAudit {
  readonly orderId: string
  readonly event: OrderEvent
  readonly from: OrderLifecycleState
  /** Null on a refusal — nothing moved. */
  readonly to: OrderLifecycleState | null
  readonly actor: Actor
  /** ISO-8601. Supplied by the caller: a pure function may not read the clock. */
  readonly occurredAt: string
  readonly outcome: 'applied' | 'refused'
  readonly refusalCode?: RefusalCode
  /**
   * Free-text reason code required for exception transitions, so that an
   * override "appears in the data" (§43.3) instead of looking like routine work.
   */
  readonly reason?: string
}

export interface TransitionInput {
  readonly state: OrderLifecycleState
  readonly event: OrderEvent
  readonly context: OrderLifecycleContext
  readonly actor: Actor
  /** ISO-8601 timestamp of the real-world event. The machine never calls `Date.now()`. */
  readonly occurredAt: string
  readonly reason?: string
}

export interface TransitionApplied {
  readonly ok: true
  readonly from: OrderLifecycleState
  readonly to: OrderLifecycleState
  readonly effects: readonly Effect[]
  readonly audit: TransitionAudit
}

export interface TransitionRefused {
  readonly ok: false
  readonly from: OrderLifecycleState
  readonly code: RefusalCode
  readonly message: string
  readonly effects: readonly Effect[]
  readonly audit: TransitionAudit
}

export type TransitionOutcome = TransitionApplied | TransitionRefused
