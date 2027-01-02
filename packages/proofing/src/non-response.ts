/**
 * E5.8 — non-response handling, **per the C1 ruling**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULING, AND WHY IT IS NOT THE OBVIOUS ONE
 *
 * §14.5 said: auto-approve after 72 hours of silence. §43.3 said: chase, then
 * `cancelled_no_response` and refund. DECISIONS.md **C1** rules for §43.3, and
 * the reason is worth carrying at the top of the file that implements it:
 *
 *   *"Never guess and produce."* Auto-approval means producing a personalised
 *   gift on the strength of an unread email. If the name is misspelled, §30.4
 *   says that item cannot be resold — so the business eats the cost of a unit,
 *   the materials, the slot in a capacity-constrained day, and a customer who
 *   received something wrong. Cancelling and refunding costs a refund.
 *
 * C1's guard rails, both implemented here:
 *
 *   - Two chases, at **24h** and **72h** from `proof_sent`. The machine in
 *     `@tmm/order-lifecycle` refuses to cancel until both are *recorded*
 *     (`REQUIRED_CHASE_ATTEMPTS`), so a customer is never refunded because one
 *     message went unread.
 *   - The cut-off hour is **not in §43.3**. It is scheduler configuration with a
 *     default of 96h — a day after the second chase — and it is an owner input.
 *     See docs/archive/OPEN_QUESTIONS.md OQ3.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see DECISIONS.md C1, §43.3, §38.3 (why the schedule has to compress), OQ3, OQ4
 */

import {
  PROOF_STATUSES,
  ProofingDataError,
  REQUIRED_CHASE_ATTEMPTS,
  type IsoInstant,
  type ProofStatus,
} from './types.ts'

export { REQUIRED_CHASE_ATTEMPTS }

/**
 * §43.3, verbatim: "Chased at 24 and 72 hours". Hours from `proof_sent`.
 *
 * The array length and `REQUIRED_CHASE_ATTEMPTS` are asserted equal in the
 * tests. They are two statements of one fact living in two packages, and the day
 * they disagree the machine refuses to cancel an order the scheduler has stopped
 * chasing — an order that then sits in `proof_sent` forever.
 */
export const CHASE_SCHEDULE_HOURS: readonly number[] = Object.freeze([24, 72])

/**
 * The cut-off, in hours from `proof_sent`. **A default, not a rule.**
 *
 * 96 — twenty-four hours after the second chase, so the last message has a full
 * day to be read. OQ3 records that §43.3 never names this number and that it is
 * the owner's to set; it lives here as a default so that nothing is undefined,
 * and every function below takes it as a parameter so that nothing depends on
 * the default.
 */
export const DEFAULT_CUT_OFF_HOURS = 96

/* ========================================================================== *
 * THE SCHEDULE
 * ========================================================================== */

export interface ChaseSchedule {
  /** One instant per chase, in order. `PROOF_CHASE` jobs are booked against these. */
  readonly chaseAt: readonly IsoInstant[]
  /** When `proof_response_cut_off_reached` may fire. */
  readonly cutOffAt: IsoInstant
  /** The hours this schedule was built from, for the audit row and the proof footer. */
  readonly offsetHours: readonly number[]
  readonly cutOffHours: number
}

/**
 * Build the chase and cut-off timetable for a proof that has just been sent.
 *
 * **The invariant enforced here is the one that would otherwise wedge an order
 * permanently.** If the cut-off falls at or before the last chase, then when the
 * scheduler fires the cut-off, `guardChasesCompleted` sees fewer than
 * `REQUIRED_CHASE_ATTEMPTS` recorded chases and refuses. The refusal is correct
 * — a customer must not be refunded on one unread message — but nothing ever
 * retries it, so the order stays in `proof_sent` until a human notices. The two
 * halves of C1 disagree, quietly, forever.
 *
 * That is a configuration mistake, not a runtime condition, so it throws. §38.3
 * makes it a live risk rather than a theoretical one: the obvious festive
 * response is to shorten the cut-off, and shortening it past 72h is exactly the
 * mistake. `compressSchedule` below is the safe way to do the same thing.
 */
export function buildChaseSchedule(input: {
  readonly sentAt: IsoInstant
  readonly offsetHours?: readonly number[]
  readonly cutOffHours?: number
}): ChaseSchedule {
  const sent = Date.parse(input.sentAt)

  if (Number.isNaN(sent)) {
    throw new ProofingDataError(`\`${input.sentAt}\` is not a parseable RFC 3339 instant.`)
  }

  const offsets = input.offsetHours ?? CHASE_SCHEDULE_HOURS
  const cutOffHours = input.cutOffHours ?? DEFAULT_CUT_OFF_HOURS

  if (offsets.length < REQUIRED_CHASE_ATTEMPTS) {
    throw new ProofingDataError(
      `The schedule books ${offsets.length} chase(s) but the lifecycle machine requires ` +
        `${REQUIRED_CHASE_ATTEMPTS} before it will cancel and refund (C1). An order chased fewer ` +
        'times than that can never leave `proof_sent`.',
    )
  }

  for (let index = 1; index < offsets.length; index += 1) {
    const previous = offsets[index - 1]
    const current = offsets[index]
    if (previous === undefined || current === undefined || current <= previous) {
      throw new ProofingDataError(
        `Chase offsets must strictly increase; got [${offsets.join(', ')}]. Two chases at the same ` +
          'hour is one message the customer sees twice and one attempt the machine never counts.',
      )
    }
  }

  const last = offsets[offsets.length - 1]

  if (last === undefined || cutOffHours <= last) {
    throw new ProofingDataError(
      `The cut-off is at ${cutOffHours}h but the last chase is at ${last ?? 'n/a'}h. The cut-off ` +
        'would fire before the required chases were sent, the guard would refuse the cancellation, ' +
        'and nothing would retry it — the order sits in `proof_sent` indefinitely. Compress the ' +
        'whole schedule with `compressSchedule` instead of moving the cut-off alone.',
    )
  }

  return {
    chaseAt: Object.freeze(offsets.map((hours) => addHours(sent, hours))),
    cutOffAt: addHours(sent, cutOffHours),
    offsetHours: Object.freeze([...offsets]),
    cutOffHours,
  }
}

/**
 * Shorten the whole timetable to fit inside a window, keeping its shape.
 *
 * §38.3 is the reason this exists: *"a 96h wait in Diwali week can miss the
 * delivery date entirely"* (OQ3). The naive fix — set the cut-off to 48h — moves
 * one number and breaks the invariant above. This scales every offset and the
 * cut-off by the same factor, so the customer still gets two chases with real
 * gaps between them and the machine still gets its two recorded attempts.
 *
 * The floor is not negotiable: chases must remain at least an hour apart and the
 * cut-off at least an hour after the last one. Below that the "chase" is three
 * messages in an afternoon, which is not a chase — it is the reason someone
 * blocks the sender.
 */
export const MIN_CHASE_GAP_HOURS = 1

export function compressSchedule(input: {
  readonly availableHours: number
  readonly offsetHours?: readonly number[]
  readonly cutOffHours?: number
}): { readonly offsetHours: readonly number[]; readonly cutOffHours: number } {
  const offsets = input.offsetHours ?? CHASE_SCHEDULE_HOURS
  const cutOffHours = input.cutOffHours ?? DEFAULT_CUT_OFF_HOURS

  if (!Number.isFinite(input.availableHours) || input.availableHours <= 0) {
    throw new ProofingDataError(
      `availableHours must be a positive number, got ${input.availableHours}.`,
    )
  }

  // The tightest the shape can legally get: one hour per step.
  const minimum = (offsets.length + 1) * MIN_CHASE_GAP_HOURS

  if (input.availableHours < minimum) {
    throw new ProofingDataError(
      `A ${input.availableHours}h window cannot hold ${offsets.length} chases and a cut-off at ` +
        `${MIN_CHASE_GAP_HOURS}h apart (${minimum}h minimum). At this point the honest answer is ` +
        'not to compress the schedule — it is that the delivery date cannot be met, which §38.2 ' +
        'requires saying plainly rather than absorbing.',
    )
  }

  if (input.availableHours >= cutOffHours) {
    return { offsetHours: Object.freeze([...offsets]), cutOffHours }
  }

  const factor = input.availableHours / cutOffHours

  /* Scale, then walk forward under a floor AND a ceiling.
   *
   * The floor is the minimum gap: scaling alone can round two adjacent offsets
   * onto the same hour, which `buildChaseSchedule` rejects.
   *
   * The ceiling is what makes the result honour the window it was given. Pushing
   * an offset up to satisfy the floor eats into the hours the *later* steps
   * need, and without a ceiling the last chase can be pushed so late that the
   * cut-off has to follow it past `availableHours` — a "compressed" schedule
   * longer than the window it was compressed to fit. That is not a rounding
   * artefact: it is a promise to the customer that the caller has already used
   * to compute a delivery date.
   *
   * So each offset is capped at the latest hour that still leaves one minimum
   * gap for every step after it, the cut-off included. */
  const scaled: number[] = []
  let previous = 0

  for (const [index, offset] of offsets.entries()) {
    // Steps still to place after this one: the remaining chases, plus the cut-off.
    const stepsAfter = offsets.length - index - 1 + 1
    const ceiling = input.availableHours - stepsAfter * MIN_CHASE_GAP_HOURS
    const candidate = Math.min(
      ceiling,
      Math.max(previous + MIN_CHASE_GAP_HOURS, round2(offset * factor)),
    )

    scaled.push(round2(candidate))
    previous = candidate
  }

  return {
    offsetHours: Object.freeze(scaled),
    // Never past the window. The ceiling above guarantees there is room for this
    // last minimum gap, so the `max` can only ever pick `availableHours`.
    cutOffHours: Math.max(round2(previous + MIN_CHASE_GAP_HOURS), round2(input.availableHours)),
  }
}

/** Hours to two places. Beyond that the number is noise in a scheduler. */
function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/* ========================================================================== *
 * WHAT TO DO RIGHT NOW
 * ========================================================================== */

export type NonResponseAction =
  /** Nothing is due. `nextAt` is when something will be. */
  | { readonly kind: 'wait'; readonly nextAt: IsoInstant | null }
  /** Send chase number `attempt`. Externally visible — the job's policy dedupes it. */
  | { readonly kind: 'chase'; readonly attempt: number; readonly dueAt: IsoInstant }
  /** Fire `proof_response_cut_off_reached`. The machine cancels and refunds. */
  | { readonly kind: 'cut_off'; readonly dueAt: IsoInstant }
  /**
   * The cut-off has passed, every chase the schedule books has been sent, and it
   * is *still* fewer than the machine requires. **Do not cancel.** The schedule
   * and the guard disagree, and refunding a customer over that is punishing them
   * for our configuration.
   *
   * With a well-formed schedule this is **unreachable**, and that is the point —
   * see the note on `nextNonResponseAction`.
   */
  | {
      readonly kind: 'hold'
      readonly chasesSent: number
      readonly chasesRequired: number
      readonly message: string
    }
  /** The proof has been decided, or was never sent. Nothing to chase. */
  | { readonly kind: 'inactive' }

/**
 * The single decision the `proof.chase` job makes each time it runs.
 *
 * Written as one function returning a discriminated union rather than as three
 * predicates the scheduler composes, because the composition is where the bug
 * lives: "should I chase" and "should I cut off" are true at the same time on the
 * hour the second chase is late, and a scheduler answering them separately
 * cancels an order it was about to chase.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW C1's GUARANTEE IS ACTUALLY OBTAINED — AND WHY `hold` SHOULD NEVER FIRE
 *
 * A chase that is due always wins over a due cut-off. That single ordering is
 * what makes "never refunded because one message went unread" structural rather
 * than hopeful: a chase that failed to send stays due forever, so this function
 * keeps answering `chase` and can never answer `cut_off` — however late it is —
 * until the message has actually gone out. An order whose messaging is broken
 * therefore sits being retried, visibly, instead of being quietly refunded.
 *
 * `hold` is the remaining seam. It can only be reached when the schedule books
 * fewer chases than `chasesRequired`, and `buildChaseSchedule` refuses to
 * construct such a schedule — so a caller only gets here by passing a
 * `chasesRequired` that its own schedule does not satisfy. It is kept as a
 * refusal rather than an assertion because the caller of this function is a
 * scheduled job: throwing would dead-letter the job and stop the queue, whereas
 * a `hold` leaves the order visible on the operations screen with the reason
 * attached. The lifecycle machine's `guardChasesCompleted` would refuse the
 * cancellation regardless — that refusal is the guarantee; this is the alert.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function nextNonResponseAction(input: {
  readonly status: ProofStatus
  readonly sentAt: IsoInstant | null
  readonly now: IsoInstant
  readonly chasesSent: number
  readonly schedule: ChaseSchedule
  readonly chasesRequired?: number
}): NonResponseAction {
  if (input.status !== PROOF_STATUSES.SENT || input.sentAt === null) {
    return { kind: 'inactive' }
  }

  const required = input.chasesRequired ?? REQUIRED_CHASE_ATTEMPTS

  if (!Number.isInteger(input.chasesSent) || input.chasesSent < 0) {
    throw new ProofingDataError(
      `chasesSent must be a non-negative integer, got ${input.chasesSent}.`,
    )
  }

  const now = input.now

  /* A due chase always wins over a due cut-off. See the note above: on the hour
   * both are true, chasing is the reversible action and cancelling is not. */
  const dueChase = input.schedule.chaseAt[input.chasesSent]

  if (dueChase !== undefined && dueChase <= now) {
    return { kind: 'chase', attempt: input.chasesSent + 1, dueAt: dueChase }
  }

  if (input.schedule.cutOffAt <= now) {
    if (input.chasesSent < required) {
      return {
        kind: 'hold',
        chasesSent: input.chasesSent,
        chasesRequired: required,
        message:
          `The cut-off has passed with ${input.chasesSent} of ${required} chases sent. C1 refuses to ` +
          'cancel and refund on fewer — a customer is not refunded because one message went unread, ' +
          'and they are certainly not refunded because our messaging failed. Someone should look at ' +
          'why the chase did not go out.',
      }
    }
    return { kind: 'cut_off', dueAt: input.schedule.cutOffAt }
  }

  return { kind: 'wait', nextAt: dueChase ?? input.schedule.cutOffAt }
}

/**
 * Copy for the proof itself, as C1 requires: *"Published on the site as policy
 * and stated on the proof itself."*
 *
 * Generated from the same numbers the scheduler runs on rather than written as
 * static copy, because a policy statement that drifts from the behaviour is
 * worse than none — it is a promise the system does not keep, in writing.
 */
export function nonResponsePolicyText(schedule: ChaseSchedule): string {
  const [first, second] = schedule.offsetHours

  if (first === undefined || second === undefined) {
    throw new ProofingDataError('A policy statement needs at least two chase offsets.')
  }

  return (
    `Please approve or request a change within ${schedule.cutOffHours} hours. ` +
    `We will remind you after ${first} hours and again after ${second}. ` +
    'If we have not heard from you by then we will cancel the order and refund you in full — ' +
    'we would rather do that than guess at a personalised gift and get it wrong.'
  )
}

function addHours(fromMs: number, hours: number): IsoInstant {
  return new Date(fromMs + hours * 3_600_000).toISOString()
}
