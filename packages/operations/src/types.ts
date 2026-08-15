/**
 * `@tmm/operations` — the shared vocabulary.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PACKAGE IS FOR
 *
 * Roadmap **E8** builds the screens the shop is actually run from: the order
 * queue, the proofing queue, the §36.1 exception queue, the §34.3 reports, the
 * §34.4 founder dashboard and the packing slip. Those screens are mostly layout
 * — but underneath each one is a *rule* that decides what appears, in what
 * order, and what is missing when it should not be.
 *
 * Those rules live here rather than in a route handler, for the same reason
 * §43.3's transitions live in `@tmm/order-lifecycle`: a queue that quietly stops
 * surfacing overdue proofs fails silently, in production, on the busiest week of
 * the year (§38.3). A pure function that says "this order is 31 hours past its
 * proof SLA" can be tested against that week in milliseconds.
 *
 * TIME IS AN INPUT, NEVER READ. No `Date.now()`, no `new Date()` without
 * arguments — the rule `@tmm/delivery-promise` states and the reason it states
 * it. `Date` appears below only as a *parser* for ISO instants, never as a
 * clock. Every function that needs "now" takes it as an argument.
 *
 * NO I/O, NO DATABASE, NO FRAMEWORK. This package receives projections of rows
 * and returns decisions. The route handler owns the query; this owns the answer.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE LIFECYCLE STATES ARE STRINGS HERE
 *
 * They are `@tmm/order-lifecycle`'s states, and this package deliberately does
 * not import that package — `package.json` stays at zero dependencies, so an
 * admin screen does not have to load the order state machine to count a queue.
 *
 * The safety that would otherwise come from the union comes instead from
 * `lifecycle-parity.test.ts`, which imports the machine from source by relative
 * path and asserts that **every state string named anywhere in this package
 * exists there** — so a renamed state fails a test rather than silently emptying
 * a queue. `REFERENCED_STATES` at the foot of this file is what that test walks.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §6.3, §34.3–§34.4
 * @see Website Planning Document v6.0 §36.1, §37.1, §38.3, §43.3
 * @see DECISIONS.md D4, D5
 */

/** An RFC 3339 instant, UTC. Sorts lexicographically, which is half of why it is a string. */
export type IsoInstant = string

/** `YYYY-MM-DD`, shop-local (Asia/Kolkata). Same convention as `@tmm/delivery-promise`. */
export type IsoDate = string

/**
 * A lifecycle state, as §43.3 spells it.
 *
 * Typed as a plain string rather than as `@tmm/order-lifecycle`'s union — see
 * the header. The parity test is what stops that being a licence to invent one.
 */
export type LifecycleState = string

/**
 * Thrown when a caller hands this package data it cannot be right about.
 *
 * Distinct from returning an empty result, because the two mean opposite things
 * on an operations screen: an empty queue says "nothing needs you", and that is
 * the single most dangerous thing a screen can say when it is wrong. A malformed
 * timestamp therefore raises rather than sorting to the bottom.
 */
export class OperationsDataError extends Error {
  override readonly name = 'OperationsDataError'

  constructor(message: string) {
    super(message)
  }
}

/* ========================================================================== *
 * TIME
 *
 * `Date` as a parser and nothing else. Every helper takes both instants.
 * ========================================================================== */

const MS_PER_HOUR = 3_600_000

/**
 * Parse an RFC 3339 instant, or refuse.
 *
 * `Date.parse` returns `NaN` for garbage rather than throwing, and `NaN` in an
 * age comparison is silently `false` — which would file every malformed row
 * under "not overdue". That is the failure this function exists to convert into
 * a loud one.
 */
export function instantMs(instant: IsoInstant, field: string): number {
  const ms = Date.parse(instant)

  if (Number.isNaN(ms)) {
    throw new OperationsDataError(
      `\`${field}\` is not an RFC 3339 instant: ${JSON.stringify(instant)}. ` +
        'An unparseable timestamp would read as "not overdue" in every age comparison below.',
    )
  }

  return ms
}

/**
 * Whole hours between two instants, rounded **down**, and never negative.
 *
 * Down because "23.9 hours old" is not yet a 24-hour breach and rounding up
 * would raise an alert an hour early, every time, until somebody stopped
 * believing the queue. Clamped at zero because a row timestamped in the future
 * is a clock-skew artefact, not an order that has aged negatively.
 */
export function hoursBetween(from: IsoInstant, to: IsoInstant, field = 'timestamp'): number {
  const elapsed = instantMs(to, 'now') - instantMs(from, field)
  return elapsed <= 0 ? 0 : Math.floor(elapsed / MS_PER_HOUR)
}

/* ========================================================================== *
 * THE ORDER PROJECTION
 * ========================================================================== */

/**
 * What every E8 screen needs to know about an order, and nothing more.
 *
 * This is a **projection**, not the row. It is assembled by the route handler
 * from `order_lifecycle` and the engine's own order, and it deliberately carries
 * no money, no address, no email and no phone number: §19's data minimisation
 * applies to staff screens as much as to third parties, and three of the four
 * roles in §8 have no business seeing any of it. The screens that legitimately
 * need money — the reports and the dashboard — take their own inputs.
 */
export interface OrderSnapshot {
  /** The engine's order id. */
  readonly orderId: string

  /** The human-facing order number, for a screen a person reads aloud on the phone. */
  readonly displayId: string

  /** §43.3's stored state. Never derived — see `@tmm/order-lifecycle`. */
  readonly state: LifecycleState

  /**
   * Set once at checkout and never recomputed (see the model's own comment).
   * It decides whether an order belongs in the proofing queue at all.
   */
  readonly hasPersonalisedLine: boolean

  /** Proof rounds consumed. Bounded at three, then escalation (§37.3). */
  readonly proofRoundsUsed: number

  /** Chases sent on the current proof, at 24h and 72h (§43.3). Reset per proof. */
  readonly chaseAttemptsMade: number

  /**
   * When the order entered its current state.
   *
   * In practice this is `order_lifecycle.updated_at`, which is safe to read as
   * "state entered at" **only because** `applyTransition` is the sole writer of
   * that row (D4). If a second writer ever appears, this field becomes a lie and
   * every ageing rule below quietly resets whenever that writer runs.
   */
  readonly stateEnteredAt: IsoInstant

  /** When the order was placed. The age a customer would recognise. */
  readonly createdAt: IsoInstant

  /**
   * The date the customer was promised, if one was made (§12.2 — a date, never a
   * duration). Absent for orders placed before the Delivery Promise applied, and
   * for lines it does not cover.
   */
  readonly promisedDispatchDate?: IsoDate
}

/* ========================================================================== *
 * STATE NAMES
 *
 * Every §43.3 state this package mentions, in one place, so the parity test has
 * something to walk and so a rule cannot quietly reference a state that no
 * longer exists.
 * ========================================================================== */

/**
 * The states named by the rules in this package.
 *
 * Not every §43.3 state appears — `delivered` needs no queue and `cancelled` no
 * attention — and the parity test asserts membership in one direction only for
 * exactly that reason.
 */
export const REFERENCED_STATES = {
  PENDING_PAYMENT: 'pending_payment',
  PAID: 'paid',
  PAYMENT_FAILED: 'payment_failed',
  AWAITING_PROOF: 'awaiting_proof',
  PROOF_SENT: 'proof_sent',
  PROOF_APPROVED: 'proof_approved',
  CANCELLED_NO_RESPONSE: 'cancelled_no_response',
  IN_PRODUCTION: 'in_production',
  REMAKE: 'remake',
  READY_TO_PACK: 'ready_to_pack',
  PACKED: 'packed',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
} as const satisfies Record<string, LifecycleState>

export type ReferencedState = (typeof REFERENCED_STATES)[keyof typeof REFERENCED_STATES]

/** Every state string this package names. The parity test's input. */
export const ALL_REFERENCED_STATES: readonly ReferencedState[] = Object.freeze(
  Object.values(REFERENCED_STATES),
)
