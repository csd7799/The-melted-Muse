/**
 * The Melted Muse — The proofing queue (§38.3, §37.1, roadmap E8/E5.5)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE QUEUE IS AN ORDERING DECISION, NOT A LIST
 *
 * §38.3 is blunt about it: one-at-a-time review does not survive Diwali. On a
 * quiet Tuesday any ordering works, because the queue is four items long and the
 * person clears it. The ordering only matters on the week where it is forty
 * items long — and that is precisely the week where the wrong ordering is
 * invisible, because everything is late and nobody can tell which lateness was
 * avoidable.
 *
 * So the rule is stated once, here, and tested against that week:
 *
 *   **Work the order whose promise is closest to breaking, not the one that
 *   arrived first.**
 *
 * Arrival order feels fair and is wrong. Two orders placed a minute apart can
 * have promised dates a fortnight apart — one is a next-day gift, the other a
 * pre-order for a festival — and first-in-first-out spends the next-day order's
 * entire margin on a job that had two weeks of slack.
 *
 * A queue with no promised date falls back to age, which is the only honest
 * answer when nothing better is known, and is flagged as such so the gap is
 * visible rather than assumed.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS FILE DOES NOT DO
 *
 * It does not decide whether a proof is *good*. That is `@tmm/proofing`'s
 * auto-flagging and a human's judgement. This decides only what a reviewer sees
 * first and what the screen must say about how late it already is.
 *
 * @see Website Planning Document v6.0 §37.1 (the SLA clock), §38.3 (batch review)
 */

import {
  hoursBetween,
  instantMs,
  OperationsDataError,
  REFERENCED_STATES as S,
  type IsoDate,
  type IsoInstant,
  type OrderSnapshot,
} from './types.ts'

/* ========================================================================== *
 * THE TWO SIDES OF THE LOOP
 * ========================================================================== */

/**
 * Which half of the proofing loop an order is waiting on.
 *
 * Kept explicit because the two are worked by different people and confusing
 * them makes the queue meaningless: `awaiting_proof` is **our** backlog, and
 * `proof_sent` is the customer's. A single "proofing" count that mixes them
 * tells the workshop it has forty items of work when thirty-five of them are
 * waiting on somebody else's inbox.
 */
export const PROOF_WAITING_ON = {
  /** We owe the customer a proof. This is workshop backlog. */
  US: 'us',
  /** They owe us an answer. This is a chase, not a task. */
  CUSTOMER: 'customer',
} as const

export type ProofWaitingOn = (typeof PROOF_WAITING_ON)[keyof typeof PROOF_WAITING_ON]

/** How the promised date is faring. The colour on the row. */
export const SLA_STATUS = {
  ON_TIME: 'on_time',
  DUE_SOON: 'due_soon',
  BREACHED: 'breached',
} as const

export type SlaStatus = (typeof SLA_STATUS)[keyof typeof SLA_STATUS]

/* ========================================================================== *
 * CONFIGURATION
 * ========================================================================== */

export interface ProofQueueConfig {
  /** How long a proof may be owed before the row is `breached` (mirrors the exception threshold). */
  readonly proofSendHours: number

  /** How much of that allowance may be spent before the row is `due_soon`. */
  readonly dueSoonFraction: number

  /** §43.3's chases, in hours since the proof was sent. Drives "chase due" on the customer side. */
  readonly chaseHours: readonly number[]
}

export const DEFAULT_PROOF_QUEUE_CONFIG: ProofQueueConfig = Object.freeze({
  proofSendHours: 24,
  // Three-quarters. Early enough to act on within a working day, late enough
  // that the amber state is not the permanent state — an amber that is always
  // on is a green nobody reads.
  dueSoonFraction: 0.75,
  chaseHours: Object.freeze([24, 72]),
})

/* ========================================================================== *
 * A ROW
 * ========================================================================== */

export interface ProofQueueRow {
  readonly orderId: string
  readonly displayId: string
  readonly state: string

  readonly waitingOn: ProofWaitingOn

  /** Hours since the order entered its current proofing state. */
  readonly hoursWaiting: number

  readonly sla: SlaStatus

  /**
   * The promised dispatch date this row is ranked against, if there is one.
   * Absent means the row was ranked on age instead — see `rankedOnAgeOnly`.
   */
  readonly promisedDispatchDate?: IsoDate

  /**
   * True when no promised date was available and the row fell back to age.
   *
   * Surfaced rather than hidden: a queue in which half the rows are ranked by a
   * different rule than the other half is a queue whose ordering cannot be
   * explained, and an unexplainable ordering is one people override.
   */
  readonly rankedOnAgeOnly: boolean

  /** Proof rounds used. Three is §37.3's bound and the row should say so. */
  readonly proofRoundsUsed: number

  /** Chases sent on the current proof. Only meaningful on the customer side. */
  readonly chaseAttemptsMade: number

  /**
   * How many chases §43.3's schedule says should have gone out by now, on the
   * customer side. Greater than `chaseAttemptsMade` means a chase is overdue.
   */
  readonly chasesDue: number
}

export interface ProofQueue {
  /** Ranked. Most urgent first. */
  readonly rows: readonly ProofQueueRow[]
  readonly summary: ProofQueueSummary
}

export interface ProofQueueSummary {
  /** Proofs we owe. The number that is actually workshop backlog. */
  readonly awaitingUs: number
  /** Proofs out with customers. Not backlog — chases. */
  readonly awaitingCustomer: number
  readonly breached: number
  readonly dueSoon: number
  /** Rows on the customer side with a chase overdue. */
  readonly chasesOverdue: number
  /** Rows ranked by age because no promise was available. */
  readonly rankedOnAgeOnly: number
}

/* ========================================================================== *
 * BUILDING IT
 * ========================================================================== */

/**
 * Is this order in the proofing loop at all?
 *
 * Exported because the route handler filters the database query with the same
 * question, and two different answers to "what is in the proofing queue" is
 * exactly the drift this package exists to prevent.
 */
export function isInProofingLoop(order: OrderSnapshot): boolean {
  return (
    order.hasPersonalisedLine &&
    (order.state === S.AWAITING_PROOF || order.state === S.PROOF_SENT)
  )
}

function slaFor(hoursWaiting: number, config: ProofQueueConfig): SlaStatus {
  if (hoursWaiting >= config.proofSendHours) return SLA_STATUS.BREACHED
  if (hoursWaiting >= config.proofSendHours * config.dueSoonFraction) return SLA_STATUS.DUE_SOON
  return SLA_STATUS.ON_TIME
}

function chasesDueBy(hoursWaiting: number, config: ProofQueueConfig): number {
  return config.chaseHours.filter((due) => hoursWaiting >= due).length
}

function toRow(order: OrderSnapshot, now: IsoInstant, config: ProofQueueConfig): ProofQueueRow {
  const hoursWaiting = hoursBetween(order.stateEnteredAt, now, 'stateEnteredAt')
  const waitingOn =
    order.state === S.AWAITING_PROOF ? PROOF_WAITING_ON.US : PROOF_WAITING_ON.CUSTOMER

  return {
    orderId: order.orderId,
    displayId: order.displayId,
    state: order.state,
    waitingOn,
    hoursWaiting,
    // The SLA on the customer side is not ours to breach — the row is graded on
    // the chase schedule instead, which is why it reports `on_time` here and
    // `chasesDue` carries the signal.
    sla: waitingOn === PROOF_WAITING_ON.US ? slaFor(hoursWaiting, config) : SLA_STATUS.ON_TIME,
    ...(order.promisedDispatchDate === undefined
      ? {}
      : { promisedDispatchDate: order.promisedDispatchDate }),
    rankedOnAgeOnly: order.promisedDispatchDate === undefined,
    proofRoundsUsed: order.proofRoundsUsed,
    chaseAttemptsMade: order.chaseAttemptsMade,
    chasesDue:
      waitingOn === PROOF_WAITING_ON.CUSTOMER ? chasesDueBy(hoursWaiting, config) : 0,
  }
}

/**
 * Rank the proofing queue.
 *
 * The comparator, in order, and each clause is a decision worth arguing with:
 *
 *   1. **Our side before theirs.** A proof we have not sent is work; a proof
 *      awaiting an answer is a reminder. Mixing them buries the work.
 *   2. **Earliest promised date first.** The §38.3 rule above.
 *   3. **Rows with a promise before rows without.** A known deadline beats an
 *      unknown one; the alternative silently promotes every order the Delivery
 *      Promise does not cover to the top of the list.
 *   4. **Oldest first.** The fallback, and the whole ordering for rows with no
 *      promise.
 *   5. **Order id.** Stability. A queue that reshuffles between renders is one
 *      reviewers lose their place in.
 */
export function buildProofQueue(
  orders: readonly OrderSnapshot[],
  now: IsoInstant,
  config: ProofQueueConfig = DEFAULT_PROOF_QUEUE_CONFIG,
): ProofQueue {
  if (config.dueSoonFraction <= 0 || config.dueSoonFraction > 1) {
    throw new OperationsDataError(
      `\`dueSoonFraction\` must be in (0, 1]; got ${String(config.dueSoonFraction)}. ` +
        'Outside that range the amber band is either permanent or unreachable, and both read as "no warning".',
    )
  }

  const rows = orders
    .filter(isInProofingLoop)
    .map((order) => ({ order, row: toRow(order, now, config) }))

  rows.sort((a, b) => {
    if (a.row.waitingOn !== b.row.waitingOn) {
      return a.row.waitingOn === PROOF_WAITING_ON.US ? -1 : 1
    }

    const aPromise = a.row.promisedDispatchDate
    const bPromise = b.row.promisedDispatchDate

    if (aPromise !== undefined && bPromise !== undefined && aPromise !== bPromise) {
      return aPromise < bPromise ? -1 : 1
    }
    if (aPromise !== undefined && bPromise === undefined) return -1
    if (aPromise === undefined && bPromise !== undefined) return 1

    const byAge =
      instantMs(a.order.stateEnteredAt, 'stateEnteredAt') -
      instantMs(b.order.stateEnteredAt, 'stateEnteredAt')
    if (byAge !== 0) return byAge

    return a.row.orderId < b.row.orderId ? -1 : a.row.orderId > b.row.orderId ? 1 : 0
  })

  const ranked = Object.freeze(rows.map((entry) => entry.row))

  return Object.freeze({
    rows: ranked,
    summary: summariseProofQueue(ranked),
  })
}

export function summariseProofQueue(rows: readonly ProofQueueRow[]): ProofQueueSummary {
  let awaitingUs = 0
  let awaitingCustomer = 0
  let breached = 0
  let dueSoon = 0
  let chasesOverdue = 0
  let rankedOnAgeOnly = 0

  for (const row of rows) {
    if (row.waitingOn === PROOF_WAITING_ON.US) awaitingUs += 1
    else awaitingCustomer += 1

    if (row.sla === SLA_STATUS.BREACHED) breached += 1
    else if (row.sla === SLA_STATUS.DUE_SOON) dueSoon += 1

    if (row.chasesDue > row.chaseAttemptsMade) chasesOverdue += 1
    if (row.rankedOnAgeOnly) rankedOnAgeOnly += 1
  }

  return Object.freeze({
    awaitingUs,
    awaitingCustomer,
    breached,
    dueSoon,
    chasesOverdue,
    rankedOnAgeOnly,
  })
}

/* ========================================================================== *
 * BATCH SELECTION (§38.3)
 * ========================================================================== */

/**
 * The first `size` rows the reviewer should work as one batch.
 *
 * **Only rows waiting on us.** A "batch" that includes proofs sitting in a
 * customer's inbox is a batch a reviewer cannot action, and the first time that
 * happens they stop using the batch button.
 *
 * Returned as ids rather than as rows because the caller has to re-read each
 * proof before acting on it anyway — a batch approval built from a list rendered
 * ninety seconds ago is a batch approval of whatever those orders looked like
 * ninety seconds ago.
 */
export function selectReviewBatch(queue: ProofQueue, size: number): readonly string[] {
  if (!Number.isInteger(size) || size < 1) {
    throw new OperationsDataError(
      `Batch size must be a positive integer; got ${String(size)}.`,
    )
  }

  return Object.freeze(
    queue.rows
      .filter((row) => row.waitingOn === PROOF_WAITING_ON.US)
      .slice(0, size)
      .map((row) => row.orderId),
  )
}
