/**
 * The Melted Muse — The exception queue (§36.1, roadmap E8)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT AN EXCEPTION IS, AND WHY IT IS NOT A STATE
 *
 * §43.3 already models every legal position an order can be in. None of those
 * states means "stuck": an order sits in `awaiting_proof` perfectly legitimately
 * for an hour and catastrophically for four days, and the state column is
 * identical in both cases. What distinguishes them is *elapsed time against an
 * obligation*, and time is not a state.
 *
 * So an exception is a **derived** fact — computed here, never stored — and that
 * is deliberate. A stored `is_exception` flag needs a job to set it and a job to
 * clear it, and the failure mode of a stale flag is an order that has been fixed
 * still shouting, or worse, an order that broke after the job ran and is silent.
 * Derived means the queue is right the instant it is rendered.
 *
 * The one thing this does NOT do is decide what to do about it. §43.3 is
 * explicit: "No administrative override that skips a state. If an exception is
 * genuinely needed, it is a transition with a reason code, so it appears in the
 * data." This file surfaces the order; the action is a transition like any
 * other, and the exception screen's buttons come from `legalEventsFrom` in
 * `@tmm/order-lifecycle` exactly as the order screen's do.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see Website Planning Document v6.0 §36.1, §37.1, §37.3, §43.3
 * @see IMPLEMENTATION_ROADMAP.md E8 — "Packing slips, invoices, exception queue"
 */

import {
  hoursBetween,
  instantMs,
  OperationsDataError,
  REFERENCED_STATES as S,
  type IsoInstant,
  type OrderSnapshot,
} from './types.ts'

/* ========================================================================== *
 * WHAT CAN BE WRONG
 * ========================================================================== */

export const EXCEPTION_CODES = {
  /** §43.3's `payment_failed`. Terminal, and someone should know why before the recovery flow gives up. */
  PAYMENT_FAILED: 'payment_failed',

  /** `pending_payment` past the reservation TTL: stock is held for an order that is not coming. */
  RESERVATION_OVERDUE: 'reservation_overdue',

  /** The workshop owes this customer a proof and has not sent one (§37.1's clock). */
  PROOF_OVERDUE: 'proof_overdue',

  /** A proof is out, both chases have been sent, and the customer has still not answered (§43.3's cut-off). */
  PROOF_RESPONSE_OVERDUE: 'proof_response_overdue',

  /** §37.3's bound reached: the fourth round is a phone call, not another proof. */
  PROOF_ROUNDS_EXHAUSTED: 'proof_rounds_exhausted',

  /** §43.3: "Never guess and produce." The order was cancelled and refunded; the *reason* still needs reading. */
  CANCELLED_NO_RESPONSE: 'cancelled_no_response',

  /** §36.3 QC failure. This is the remake rate in §0.5, and every row is a cost. */
  REMAKE_OPEN: 'remake_open',

  /** Sitting in a working state longer than that state's own allowance. */
  STALLED_IN_STATE: 'stalled_in_state',

  /** The promised dispatch date has passed and the order is not out of the door (§12.2). */
  PROMISE_AT_RISK: 'promise_at_risk',
} as const

export type ExceptionCode = (typeof EXCEPTION_CODES)[keyof typeof EXCEPTION_CODES]

/**
 * How loudly the queue should say it.
 *
 * Three levels, not five. §34.4's "nobody watches a dashboard at 11pm" applies
 * to severity too: a scale fine enough to argue about is a scale nobody sorts
 * by. `critical` means a customer has been let down or is about to be; `high`
 * means it will become critical if today ends without it; `normal` means look at
 * it this week.
 */
export const SEVERITIES = {
  CRITICAL: 'critical',
  HIGH: 'high',
  NORMAL: 'normal',
} as const

export type Severity = (typeof SEVERITIES)[keyof typeof SEVERITIES]

const SEVERITY_RANK: { readonly [K in Severity]: number } = {
  critical: 0,
  high: 1,
  normal: 2,
}

/* ========================================================================== *
 * THRESHOLDS
 *
 * Every number here is a *default with a stated reason*, not a tuned constant,
 * and every one of them is configuration the caller may override. Two of them
 * come straight out of §43.3; the rest do not appear in the planning document at
 * all and are recorded as OQ26 rather than buried in this file.
 * ========================================================================== */

export interface ExceptionThresholds {
  /** How long stock may stay reserved for an unpaid order before someone looks. */
  readonly reservationHours: number

  /** How long an order may sit in `awaiting_proof` before the workshop is late. */
  readonly proofSendHours: number

  /**
   * How long after the last chase a silent customer waits before the cut-off is
   * due. §43.3 chases at 24h and 72h; this is measured from entry to
   * `proof_sent`, so it must exceed 72 or the queue flags orders whose second
   * chase has not been sent yet.
   */
  readonly proofResponseHours: number

  /** §37.3's bound. Reaching it is the escalation, not a failure. */
  readonly maxProofRounds: number

  /** §43.3's two chases. Both must have gone out before silence counts as an answer. */
  readonly requiredChaseAttempts: number

  /** Per-state allowances for the working states. A state absent here is never "stalled". */
  readonly stallHours: Readonly<Record<string, number>>
}

/**
 * The defaults, each with the reasoning that produced it.
 *
 * **Two of these are the planning document's and must not be edited here:**
 * `maxProofRounds` is §37.3's three and `requiredChaseAttempts` is §43.3's two.
 * They are mirrored from `@tmm/order-lifecycle`'s `MAX_PROOF_ROUNDS` and
 * `REQUIRED_CHASE_ATTEMPTS`, and `lifecycle-parity.test.ts` asserts they agree —
 * a queue that flags exhaustion at a different count than the machine enforces
 * it would either cry wolf or stay silent through the escalation.
 *
 * The rest are **operational judgements this codebase is making explicitly**
 * because §36.1 does not state them. See `docs/archive/OPEN_QUESTIONS.md` OQ26: they are
 * defaults to be replaced by the owner's actual working rhythm, not discoveries.
 */
export const DEFAULT_EXCEPTION_THRESHOLDS: ExceptionThresholds = Object.freeze({
  // The reservation TTL is a checkout concern (§27.2, E7) and this is the
  // *observation* window, deliberately longer: an order that reached its TTL
  // three minutes ago is being handled by the sweeper, not by a person.
  reservationHours: 2,

  // A proof owed for more than one working day is late by any reading of §37.1,
  // and one day is also the shortest window in which "we are behind" is still
  // recoverable inside the promised date rather than after it.
  proofSendHours: 24,

  // 72h is the second chase; this is a day beyond it, which is the first moment
  // silence is a decision rather than a delay.
  proofResponseHours: 96,

  maxProofRounds: 3,
  requiredChaseAttempts: 2,

  stallHours: Object.freeze({
    // Approved artwork that has not entered production is the most expensive
    // idle state in the system: the customer has done their part and the clock
    // on the promised date is running.
    [S.PROOF_APPROVED]: 12,
    // A production run that has not finished in three days has either a problem
    // or a missing QC record; either way it is not progressing on its own.
    [S.IN_PRODUCTION]: 72,
    // Finished goods waiting to be packed. Half a working day.
    [S.READY_TO_PACK]: 12,
    // Packed but not handed over means it missed a dispatch cut-off (§36.1).
    [S.PACKED]: 24,
    // A shipment with no delivery confirmation after a week is a courier
    // exception, not a slow parcel.
    [S.SHIPPED]: 168,
    // Paid and un-routed. The router runs on the transition itself, so any dwell
    // here at all is a symptom.
    [S.PAID]: 6,
  }),
})

/* ========================================================================== *
 * ONE EXCEPTION
 * ========================================================================== */

export interface OrderException {
  readonly orderId: string
  readonly displayId: string
  readonly code: ExceptionCode
  readonly severity: Severity

  /** The §43.3 state the order is in. The screen shows it; it never offers to write it. */
  readonly state: string

  /** Hours in the current state at `now`. The number the queue sorts by. */
  readonly hoursInState: number

  /**
   * What was expected, in hours, where a duration is what was breached.
   * Absent for exceptions that are not about elapsed time — `remake_open` is
   * wrong the moment it exists, not after an interval.
   */
  readonly allowedHours?: number

  /** One sentence, written for the person on the floor, not for a log. */
  readonly summary: string
}

/** An order and everything currently wrong with it. */
export interface ExceptionQueueEntry {
  readonly order: OrderSnapshot
  /** Most severe first. Never empty — an order with nothing wrong is not in the queue. */
  readonly exceptions: readonly OrderException[]
  /** The severity of the worst one, which is what the queue sorts and filters by. */
  readonly severity: Severity
}

/* ========================================================================== *
 * THE RULES
 * ========================================================================== */

function exception(
  order: OrderSnapshot,
  code: ExceptionCode,
  severity: Severity,
  hoursInState: number,
  summary: string,
  allowedHours?: number,
): OrderException {
  return {
    orderId: order.orderId,
    displayId: order.displayId,
    code,
    severity,
    state: order.state,
    hoursInState,
    ...(allowedHours === undefined ? {} : { allowedHours }),
    summary,
  }
}

/**
 * Everything currently wrong with one order.
 *
 * Returns **all** applicable exceptions rather than the worst one. An order can
 * be both past its promised date and out of proof rounds, and those are two
 * different conversations with two different people — collapsing them to the
 * higher severity loses the one that is actually actionable.
 *
 * @param now  The instant to evaluate against. Supplied, never read (see `types.ts`).
 */
export function classifyOrder(
  order: OrderSnapshot,
  now: IsoInstant,
  thresholds: ExceptionThresholds = DEFAULT_EXCEPTION_THRESHOLDS,
): readonly OrderException[] {
  if (order.proofRoundsUsed < 0 || order.chaseAttemptsMade < 0) {
    throw new OperationsDataError(
      `Order \`${order.orderId}\` has a negative counter (proofRoundsUsed=${String(order.proofRoundsUsed)}, ` +
        `chaseAttemptsMade=${String(order.chaseAttemptsMade)}). Counters are written only by \`applyTransition\`, ` +
        'which increments; a negative one means the projection was assembled from the wrong column.',
    )
  }

  const hours = hoursBetween(order.stateEnteredAt, now, 'stateEnteredAt')
  const found: OrderException[] = []

  switch (order.state) {
    case S.PAYMENT_FAILED:
      found.push(
        exception(
          order,
          EXCEPTION_CODES.PAYMENT_FAILED,
          SEVERITIES.HIGH,
          hours,
          'Payment failed or timed out. The reservation is released and the §23.1 recovery flow has been triggered — this row is here so the recovery is watched rather than assumed.',
        ),
      )
      break

    case S.CANCELLED_NO_RESPONSE:
      found.push(
        exception(
          order,
          EXCEPTION_CODES.CANCELLED_NO_RESPONSE,
          SEVERITIES.NORMAL,
          hours,
          'Cancelled and refunded because the customer never answered the proof. §43.3: "Never guess and produce." Worth a read — a cluster of these is a proofing problem, not a customer problem.',
        ),
      )
      break

    case S.REMAKE:
      found.push(
        exception(
          order,
          EXCEPTION_CODES.REMAKE_OPEN,
          SEVERITIES.CRITICAL,
          hours,
          'Failed QC (§36.3) and is being remade. The customer is waiting on a second attempt against the original promised date.',
        ),
      )
      break

    case S.PENDING_PAYMENT:
      if (hours >= thresholds.reservationHours) {
        found.push(
          exception(
            order,
            EXCEPTION_CODES.RESERVATION_OVERDUE,
            SEVERITIES.NORMAL,
            hours,
            `Unpaid for ${String(hours)}h with stock still reserved. The TTL sweeper should have released it; a row here means it did not.`,
            thresholds.reservationHours,
          ),
        )
      }
      break

    case S.AWAITING_PROOF:
      if (hours >= thresholds.proofSendHours) {
        found.push(
          exception(
            order,
            EXCEPTION_CODES.PROOF_OVERDUE,
            SEVERITIES.CRITICAL,
            hours,
            `No proof sent after ${String(hours)}h. The customer cannot approve what they have not been shown, and the promised date is being spent on our side of the loop.`,
            thresholds.proofSendHours,
          ),
        )
      }
      break

    case S.PROOF_SENT:
      if (
        hours >= thresholds.proofResponseHours &&
        order.chaseAttemptsMade >= thresholds.requiredChaseAttempts
      ) {
        found.push(
          exception(
            order,
            EXCEPTION_CODES.PROOF_RESPONSE_OVERDUE,
            SEVERITIES.HIGH,
            hours,
            `Both chases sent and still no answer after ${String(hours)}h. §43.3's cut-off applies: cancel and refund rather than guess.`,
            thresholds.proofResponseHours,
          ),
        )
      }
      break

    default:
      // No state-specific rule. The generic stall check below still applies.
      break
  }

  /* §37.3's bound, which is about the order rather than about any one state:
   * three rounds have been used and the answer is a phone call. Checked outside
   * the switch because an order can reach the bound and then move on. */
  if (order.proofRoundsUsed >= thresholds.maxProofRounds && !isSettled(order.state)) {
    found.push(
      exception(
        order,
        EXCEPTION_CODES.PROOF_ROUNDS_EXHAUSTED,
        SEVERITIES.HIGH,
        hours,
        `${String(order.proofRoundsUsed)} proof rounds used (§37.3 bounds it at ${String(thresholds.maxProofRounds)}). The next step is a call, not a fourth proof.`,
      ),
    )
  }

  /* The generic stall. Deliberately last, so a state with a specific rule reads
   * as that rule first. */
  const allowed = thresholds.stallHours[order.state]
  if (allowed !== undefined && hours >= allowed) {
    found.push(
      exception(
        order,
        EXCEPTION_CODES.STALLED_IN_STATE,
        hours >= allowed * 2 ? SEVERITIES.HIGH : SEVERITIES.NORMAL,
        hours,
        `In \`${order.state}\` for ${String(hours)}h against an allowance of ${String(allowed)}h.`,
        allowed,
      ),
    )
  }

  return Object.freeze(found)
}

/**
 * States in which a proof-round count is history rather than a problem.
 *
 * An order that used all three rounds and then shipped does not belong in the
 * exception queue for the rest of time. Terminal and post-production states are
 * therefore excluded from the §37.3 check.
 */
function isSettled(state: string): boolean {
  return (
    state === S.SHIPPED ||
    state === S.DELIVERED ||
    state === S.CANCELLED_NO_RESPONSE ||
    state === S.PAYMENT_FAILED
  )
}

/* ========================================================================== *
 * THE QUEUE
 * ========================================================================== */

/**
 * Build the §36.1 exception queue.
 *
 * Sorted most severe first, then **oldest first within a severity** — the order
 * that has been wrong longest is the one whose customer has been waiting
 * longest, and a queue sorted newest-first is a queue whose tail never gets
 * worked. Ties break on `orderId` so the order is stable between renders; a list
 * that reshuffles under the cursor is a list people stop trusting.
 */
export function buildExceptionQueue(
  orders: readonly OrderSnapshot[],
  now: IsoInstant,
  thresholds: ExceptionThresholds = DEFAULT_EXCEPTION_THRESHOLDS,
): readonly ExceptionQueueEntry[] {
  const entries: ExceptionQueueEntry[] = []

  for (const order of orders) {
    const exceptions = [...classifyOrder(order, now, thresholds)].sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
    )

    const worst = exceptions[0]
    if (worst === undefined) continue

    entries.push({ order, exceptions: Object.freeze(exceptions), severity: worst.severity })
  }

  entries.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    if (bySeverity !== 0) return bySeverity

    // Ascending on the instant the order entered its state — i.e. oldest first.
    const byAge = instantOf(a) - instantOf(b)
    if (byAge !== 0) return byAge

    return a.order.orderId < b.order.orderId ? -1 : a.order.orderId > b.order.orderId ? 1 : 0
  })

  return Object.freeze(entries)
}

function instantOf(entry: ExceptionQueueEntry): number {
  // Safe without a guard: `classifyOrder` has already parsed this field through
  // `hoursBetween`, which refuses an unparseable one, and an entry only reaches
  // this array by way of that call.
  return instantMs(entry.order.stateEnteredAt, 'stateEnteredAt')
}

/** Counts by severity, for the dashboard tile and the alert threshold. */
export function summariseExceptions(
  queue: readonly ExceptionQueueEntry[],
): { readonly [K in Severity]: number } & { readonly total: number } {
  let critical = 0
  let high = 0
  let normal = 0

  for (const entry of queue) {
    if (entry.severity === SEVERITIES.CRITICAL) critical += 1
    else if (entry.severity === SEVERITIES.HIGH) high += 1
    else normal += 1
  }

  return Object.freeze({ critical, high, normal, total: queue.length })
}
