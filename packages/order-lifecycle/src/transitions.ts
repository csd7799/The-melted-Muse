/**
 * The Melted Muse — The transition table
 *
 * §43.3 rendered as data. Every row below corresponds to exactly one row of the
 * planning document's table, cited in its `spec` field, and the two additions
 * that table leaves open are marked `beyondSpec` rather than quietly folded in.
 *
 * The table is data, not control flow, for a reason: a `switch` statement over
 * states hides the rows that are *missing*. A table can be walked by a test —
 * `machine.test.ts` asserts that every (state, event) pair not present here is
 * refused, which is how an illegal transition stays illegal after someone adds a
 * feature in Sprint 5.
 *
 * @see §43.3 Order lifecycle — the state machine
 * @see §37.3 Bounded proof rounds
 * @see DECISIONS.md C1 (proof non-response), D4 (single operational machine), D6 (roles)
 */

import {
  ACTOR_ROLES,
  EFFECTS,
  MAX_PROOF_ROUNDS,
  REFUSAL_CODES,
  REQUIRED_CHASE_ATTEMPTS,
  type ActorRole,
  type Effect,
  type OrderLifecycleContext,
  type RefusalCode,
} from './context.ts'
import { ORDER_EVENTS, type OrderEvent } from './events.ts'
import {
  ORDER_LIFECYCLE_STATES as S,
  STATES_BEFORE_PRODUCTION,
  type OrderLifecycleState,
} from './states.ts'

/* ========================================================================== *
 * GUARDS
 * ========================================================================== */

export type GuardResult =
  /** The guard is satisfied; the transition may proceed. */
  | { readonly kind: 'pass' }
  /**
   * This row is not the one that applies — used where §43.3 gives one event two
   * destinations chosen by a fact about the order (the routing branch at `paid`).
   * A skip is not a failure and produces no refusal.
   */
  | { readonly kind: 'skip' }
  /** The transition is illegal in these circumstances and is refused, with a code. */
  | { readonly kind: 'refuse'; readonly code: RefusalCode; readonly message: string }

export type Guard = (context: OrderLifecycleContext) => GuardResult

const PASS: GuardResult = { kind: 'pass' }
const SKIP: GuardResult = { kind: 'skip' }

/**
 * §43.4 — "Signature verified and handled idempotently." An unverified webhook
 * is not evidence that money moved.
 */
export const guardPaymentSignatureVerified: Guard = (context) =>
  context.paymentSignatureVerified === true
    ? PASS
    : {
        kind: 'refuse',
        code: REFUSAL_CODES.PAYMENT_SIGNATURE_NOT_VERIFIED,
        message:
          'Payment webhook signature was not verified. §43.4 requires signature verification before an order may reach `paid`.',
      }

/** §43.3 — "Order contains a personalised line → `awaiting_proof`." */
export const guardHasPersonalisedLine: Guard = (context) =>
  context.hasPersonalisedLine ? PASS : SKIP

/** §43.3 — "Order contains no personalised line → `ready_to_pack`. Skips the proofing branch entirely." */
export const guardHasNoPersonalisedLine: Guard = (context) =>
  context.hasPersonalisedLine ? SKIP : PASS

/**
 * §37.3 / §43.3 — "Bounded: after three rounds it escalates to a call rather
 * than a fourth proof."
 */
export const guardProofRoundsRemaining: Guard = (context) => {
  const used = context.proofRoundsUsed ?? 0
  if (used < MAX_PROOF_ROUNDS) return PASS
  return {
    kind: 'refuse',
    code: REFUSAL_CODES.PROOF_ROUNDS_EXHAUSTED,
    message: `Proof rounds exhausted (${used}/${MAX_PROOF_ROUNDS}). §37.3 escalates to a call rather than a fourth proof.`,
  }
}

/**
 * DECISIONS.md C7 — the late-cancellation guard.
 *
 * From `in_production`, `remake` and `packed`, cancellation is allowed for a
 * **non-personalised** order and refused for a personalised one. Both answers
 * live on the same rows deliberately: if the personalised case were a `skip`
 * here and a `REFUSAL_RULES` entry over there, the machine would fall through to
 * `illegal_transition` before ever reaching the refusal rule, and §30.4's
 * reason — the one the customer is owed — would never be the code they see.
 *
 * §30.4's wording is preserved verbatim, because it is also the wording that has
 * to appear at checkout and on the proof.
 */
export const guardNotPersonalisedAfterProduction: Guard = (context) =>
  context.hasPersonalisedLine
    ? {
        kind: 'refuse',
        code: REFUSAL_CODES.PERSONALISED_GOODS_NOT_CANCELLABLE,
        message:
          'Personalised goods cannot be resold, so cancellation is refused once production has begun. §30.4 requires this to be stated at checkout and on the proof, not discovered afterwards.',
      }
    : PASS

/**
 * §43.3 — "Chased at 24 and 72 hours, then refunded." Cancelling a paid order
 * is a money movement; it may not happen because one message went unread.
 */
export const guardChasesCompleted: Guard = (context) => {
  const made = context.chaseAttemptsMade ?? 0
  if (made >= REQUIRED_CHASE_ATTEMPTS) return PASS
  return {
    kind: 'refuse',
    code: REFUSAL_CODES.CHASE_ATTEMPTS_INCOMPLETE,
    message: `Only ${made} of ${REQUIRED_CHASE_ATTEMPTS} chases sent. §43.3 requires the 24h and 72h chases before cancelling and refunding.`,
  }
}

/* ========================================================================== *
 * THE TABLE
 * ========================================================================== */

export interface TransitionRule {
  readonly from: OrderLifecycleState
  readonly event: OrderEvent
  readonly to: OrderLifecycleState
  /** Roles permitted to cause this transition (§30.1 least privilege, D6). */
  readonly allowedActors: readonly ActorRole[]
  readonly guard?: Guard
  /** Named, never performed here — the caller applies them in the same transaction. */
  readonly effects: readonly Effect[]
  /** The row of §43.3 this implements, or the reason it exists if there is none. */
  readonly spec: string
  /** Set when the rule is not in §43.3 and needs an owner ruling to become permanent. */
  readonly beyondSpec?: string
}

const STAFF_AND_ABOVE: readonly ActorRole[] = [
  ACTOR_ROLES.OWNER,
  ACTOR_ROLES.MANAGER,
  ACTOR_ROLES.STAFF,
]

const PRODUCTION_AND_ABOVE: readonly ActorRole[] = [
  ACTOR_ROLES.OWNER,
  ACTOR_ROLES.MANAGER,
  ACTOR_ROLES.PRODUCTION,
]

/** Cancellation before production may be requested by the customer or recorded by staff on their behalf. */
const CANCELLATION_ACTORS: readonly ActorRole[] = [
  ACTOR_ROLES.CUSTOMER,
  ACTOR_ROLES.OWNER,
  ACTOR_ROLES.MANAGER,
  ACTOR_ROLES.STAFF,
]

/**
 * §43.3 — "Any state before `in_production` / Cancellation requested /
 * `cancelled` / Full refund."
 *
 * Generated from `STATES_BEFORE_PRODUCTION` rather than typed out six times, so
 * that adding a pre-production state cannot accidentally create a state from
 * which an order can never be cancelled. `pending_payment` releases the
 * reservation but has no payment to refund yet.
 */
const cancellationRules: readonly TransitionRule[] = STATES_BEFORE_PRODUCTION.map(
  (from) => ({
    from,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    to: S.CANCELLED,
    allowedActors: CANCELLATION_ACTORS,
    effects:
      from === S.PENDING_PAYMENT
        ? [EFFECTS.RELEASE_STOCK_RESERVATION]
        : [EFFECTS.RELEASE_STOCK_RESERVATION, EFFECTS.REFUND_PAYMENT],
    spec: '§43.3 — Any state before in_production / Cancellation requested / cancelled / Full refund',
  }),
)

/**
 * DECISIONS.md C7 — cancellation of a **non-personalised** order after
 * production has begun, up to and including `packed`.
 *
 * §43.3 defines cancellation before production, and refuses it after production
 * for personalised goods. It is silent on the plain candle that has been poured
 * but not yet handed to the courier. C7 rules that the line is the handover, not
 * the production start: while the unit is still in the building it is still
 * ours, so the customer gets their money and the unit goes back on the shelf.
 *
 * Each row carries the effects that make that literally true. `remake` does not
 * restock — the unit that reaches `remake` is the one that failed QC (§36.3) and
 * it is not sellable stock; its cost is already recorded as the remake rate in
 * §0.5. Restocking it would inflate inventory with an object nobody may ship.
 */
const lateCancellationRules: readonly TransitionRule[] = [
  {
    from: S.IN_PRODUCTION,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    to: S.CANCELLED,
    allowedActors: CANCELLATION_ACTORS,
    guard: guardNotPersonalisedAfterProduction,
    effects: [EFFECTS.REFUND_PAYMENT, EFFECTS.RESTOCK_UNIT],
    spec: 'No row in §43.3',
    beyondSpec:
      'DECISIONS.md C7 — §43.3 is silent on cancelling a NON-personalised order at or after in_production. Ruled by the owner 2026-07-29: allowed up to `packed` with a restock. See docs/archive/OPEN_QUESTIONS.md OQ2.',
  },
  {
    from: S.REMAKE,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    to: S.CANCELLED,
    allowedActors: CANCELLATION_ACTORS,
    guard: guardNotPersonalisedAfterProduction,
    // No restock: the unit in `remake` failed QC and is not sellable.
    effects: [EFFECTS.REFUND_PAYMENT],
    spec: 'No row in §43.3',
    beyondSpec:
      'DECISIONS.md C7. A remake is still pre-handover, so the customer may still cancel; there is simply nothing to put back on the shelf.',
  },
  {
    from: S.PACKED,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    to: S.CANCELLED,
    allowedActors: CANCELLATION_ACTORS,
    guard: guardNotPersonalisedAfterProduction,
    effects: [EFFECTS.REFUND_PAYMENT, EFFECTS.UNPACK_ORDER, EFFECTS.RESTOCK_UNIT],
    spec: 'No row in §43.3',
    beyondSpec:
      'DECISIONS.md C7 — the last state in which the goods are still ours. `shipped` is refused, because a cancellation after handover is a return and §43.3 defines no return states.',
  },
]

export const TRANSITIONS: readonly TransitionRule[] = Object.freeze([
  /* ---- payment ---------------------------------------------------------- */
  {
    from: S.PENDING_PAYMENT,
    event: ORDER_EVENTS.PAYMENT_CONFIRMED,
    to: S.PAID,
    allowedActors: [ACTOR_ROLES.SYSTEM],
    guard: guardPaymentSignatureVerified,
    effects: [EFFECTS.SEND_ORDER_CONFIRMATION],
    spec: '§43.3 — pending_payment / Payment webhook confirms / paid. Signature verified and handled idempotently (§43.4). Confirmation email and WhatsApp sent',
  },
  {
    from: S.PENDING_PAYMENT,
    event: ORDER_EVENTS.PAYMENT_FAILED,
    to: S.PAYMENT_FAILED,
    allowedActors: [ACTOR_ROLES.SYSTEM],
    effects: [EFFECTS.RELEASE_STOCK_RESERVATION, EFFECTS.TRIGGER_PAYMENT_RECOVERY],
    spec: '§43.3 — pending_payment / Failure or timeout / payment_failed. Reservation released; recovery flow triggered (§23.1)',
  },

  /* ---- the routing branch at `paid` ------------------------------------- */
  {
    from: S.PAID,
    event: ORDER_EVENTS.ROUTE_AFTER_PAYMENT,
    to: S.READY_TO_PACK,
    allowedActors: [ACTOR_ROLES.SYSTEM],
    guard: guardHasNoPersonalisedLine,
    effects: [],
    spec: '§43.3 — paid / Order contains no personalised line / ready_to_pack. Skips the proofing branch entirely',
  },
  {
    from: S.PAID,
    event: ORDER_EVENTS.ROUTE_AFTER_PAYMENT,
    to: S.AWAITING_PROOF,
    allowedActors: [ACTOR_ROLES.SYSTEM],
    guard: guardHasPersonalisedLine,
    effects: [EFFECTS.ENQUEUE_PROOF_GENERATION],
    spec: '§43.3 — paid / Order contains a personalised line / awaiting_proof. Enters the proofing queue (§21.5). Production must not begin',
  },

  /* ---- proofing --------------------------------------------------------- */
  {
    from: S.AWAITING_PROOF,
    event: ORDER_EVENTS.PROOF_SENT,
    to: S.PROOF_SENT,
    allowedActors: STAFF_AND_ABOVE,
    effects: [EFFECTS.START_PROOF_SLA_CLOCK],
    spec: '§43.3 — awaiting_proof / Staff generates and sends the proof / proof_sent. Signed, expiring link. The response SLA clock starts (§37.1)',
  },
  {
    from: S.PROOF_SENT,
    event: ORDER_EVENTS.PROOF_APPROVED,
    to: S.PROOF_APPROVED,
    allowedActors: [ACTOR_ROLES.CUSTOMER, ACTOR_ROLES.OWNER, ACTOR_ROLES.MANAGER],
    effects: [EFFECTS.RECORD_PROOF_APPROVAL],
    spec: '§43.3 — proof_sent / Customer approves / proof_approved. Approval recorded with timestamp — this is the evidence in any later dispute',
  },
  {
    from: S.PROOF_SENT,
    event: ORDER_EVENTS.PROOF_CHANGE_REQUESTED,
    to: S.AWAITING_PROOF,
    allowedActors: [
      ACTOR_ROLES.CUSTOMER,
      ACTOR_ROLES.OWNER,
      ACTOR_ROLES.MANAGER,
      ACTOR_ROLES.STAFF,
    ],
    guard: guardProofRoundsRemaining,
    effects: [EFFECTS.INCREMENT_PROOF_ROUND, EFFECTS.ENQUEUE_PROOF_GENERATION],
    spec: '§43.3 — proof_sent / Customer requests a change / awaiting_proof. Bounded: after three rounds it escalates to a call rather than a fourth proof (§37.3)',
  },
  {
    from: S.PROOF_SENT,
    event: ORDER_EVENTS.PROOF_RESPONSE_CUT_OFF_REACHED,
    to: S.CANCELLED_NO_RESPONSE,
    allowedActors: [ACTOR_ROLES.SYSTEM],
    guard: guardChasesCompleted,
    effects: [EFFECTS.REFUND_PAYMENT, EFFECTS.RELEASE_STOCK_RESERVATION],
    spec: '§43.3 — proof_sent / No response by the chase cut-off / cancelled_no_response. Chased at 24 and 72 hours, then refunded. Never guess and produce. Ruled in DECISIONS.md C1 over §14.5 auto-approve',
  },

  /* ---- production ------------------------------------------------------- *
   * §43.3: "For an order containing a personalised line, the only path into
   * in_production is through proof_approved." That rule is enforced
   * structurally: `proof_approved` is the ONLY `from` state on this row, so a
   * personalised order physically cannot reach production by another edge.
   * `machine.test.ts` asserts it by exhaustion over every state and event.
   * ----------------------------------------------------------------------- */
  {
    from: S.PROOF_APPROVED,
    event: ORDER_EVENTS.PRODUCTION_STARTED,
    to: S.IN_PRODUCTION,
    allowedActors: PRODUCTION_AND_ABOVE,
    effects: [
      EFFECTS.LOCK_PRINT_FILE,
      EFFECTS.FREEZE_DESIGN,
      EFFECTS.CONSUME_PRODUCTION_CAPACITY,
    ],
    spec: '§43.3 — proof_approved / Production begins / in_production. The print file is locked and the design becomes immutable',
  },
  {
    from: S.IN_PRODUCTION,
    event: ORDER_EVENTS.QC_PASSED,
    to: S.READY_TO_PACK,
    allowedActors: PRODUCTION_AND_ABOVE,
    effects: [],
    spec: '§43.3 — in_production / QC pass / ready_to_pack. Against the checklist in §36.3',
  },
  {
    from: S.IN_PRODUCTION,
    event: ORDER_EVENTS.QC_FAILED,
    to: S.REMAKE,
    allowedActors: PRODUCTION_AND_ABOVE,
    effects: [EFFECTS.RECORD_REMAKE_COST_AND_CAUSE],
    spec: '§43.3 — in_production / QC fail / remake. Never returns to the customer. Cost and cause recorded — this is the remake rate in §0.5',
  },
  {
    from: S.REMAKE,
    event: ORDER_EVENTS.REMAKE_PRODUCTION_STARTED,
    to: S.IN_PRODUCTION,
    allowedActors: PRODUCTION_AND_ABOVE,
    effects: [EFFECTS.CONSUME_PRODUCTION_CAPACITY],
    spec: 'No row in §43.3',
    beyondSpec:
      '§43.3 routes a QC failure to `remake` but never says how an order leaves it, which would make `remake` a dead end no order could ship from. This is the minimum edge that completes the table. See docs/archive/OPEN_QUESTIONS.md OQ1.',
  },

  /* ---- fulfilment ------------------------------------------------------- */
  {
    from: S.READY_TO_PACK,
    event: ORDER_EVENTS.PACKED,
    to: S.PACKED,
    allowedActors: [...PRODUCTION_AND_ABOVE, ACTOR_ROLES.STAFF],
    effects: [],
    spec: '§43.3 — ready_to_pack / Packed / packed. To the packing standard in §36.4',
  },
  {
    from: S.PACKED,
    event: ORDER_EVENTS.HANDED_TO_COURIER,
    to: S.SHIPPED,
    allowedActors: [...STAFF_AND_ABOVE, ACTOR_ROLES.PRODUCTION, ACTOR_ROLES.SYSTEM],
    effects: [EFFECTS.SEND_TRACKING],
    spec: '§43.3 — packed / Handed to courier / shipped. Tracking sent to the customer',
  },
  {
    from: S.SHIPPED,
    event: ORDER_EVENTS.DELIVERY_CONFIRMED,
    to: S.DELIVERED,
    allowedActors: [ACTOR_ROLES.SYSTEM, ACTOR_ROLES.OWNER, ACTOR_ROLES.MANAGER],
    effects: [EFFECTS.SCHEDULE_REVIEW_REQUEST],
    spec: '§43.3 — shipped / Delivery confirmed / delivered. Review request scheduled (§23.1)',
  },

  /* ---- cancellation ----------------------------------------------------- */
  ...cancellationRules,
  ...lateCancellationRules,
])

/* ========================================================================== *
 * EXPLICIT REFUSALS
 *
 * A refusal rule is not the absence of a transition — it is a documented "no"
 * with a reason the customer and the audit log both deserve. §43.3's final row
 * is one of these: a cancellation on a personalised item already in production
 * is refused, and §30.4 requires that refusal to be stated at checkout and on
 * the proof, "not discovered afterwards".
 * ========================================================================== */

export interface RefusalRule {
  readonly from: readonly OrderLifecycleState[]
  readonly event: OrderEvent
  readonly when?: (context: OrderLifecycleContext) => boolean
  readonly code: RefusalCode
  readonly message: string
  readonly effects: readonly Effect[]
  readonly spec: string
  readonly beyondSpec?: string
}

/**
 * After handover to the courier. `in_production`, `remake` and `packed` are
 * **not** here any more: since C7 they carry real transition rows whose guard
 * answers both cases, and a state that appears in `TRANSITIONS` for an event can
 * never reach `REFUSAL_RULES` for that event (see `machine.ts` step 3 vs 4).
 */
const AFTER_HANDOVER: readonly OrderLifecycleState[] = [S.SHIPPED]

export const REFUSAL_RULES: readonly RefusalRule[] = Object.freeze([
  {
    from: AFTER_HANDOVER,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    when: (context) => context.hasPersonalisedLine,
    code: REFUSAL_CODES.PERSONALISED_GOODS_NOT_CANCELLABLE,
    message:
      'Personalised goods cannot be resold, so cancellation is refused once production has begun. §30.4 requires this to be stated at checkout and on the proof, not discovered afterwards.',
    effects: [],
    spec: '§43.3 — in_production or later / Cancellation requested on a personalised item / refused',
  },
  {
    from: AFTER_HANDOVER,
    event: ORDER_EVENTS.CANCELLATION_REQUESTED,
    when: (context) => !context.hasPersonalisedLine,
    code: REFUSAL_CODES.CANCELLATION_WINDOW_CLOSED,
    message:
      'The order has been handed to the courier. Cancellation closes at handover; from this point it is a return, and returns are not modelled in Phase 1 (DECISIONS.md C7).',
    effects: [],
    spec: 'No row in §43.3',
    beyondSpec:
      'DECISIONS.md C7 ruled the cancellation cut-off at `packed`. §43.3 defines no return states, so a post-handover request is refused here and handled as a support case until returns are specified.',
  },
])
