/**
 * E5.7 — the change-request loop, bounded at three rounds, then escalation
 * (§37.3, §43.3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A BOUND IS NOT A REFUSAL
 *
 * `@tmm/order-lifecycle` already refuses a fourth round: `guardProofRoundsRemaining`
 * returns `proof_rounds_exhausted` and the order stays where it is. That is
 * correct and it is only half of what §37.3 asks for. The sentence is:
 *
 *   *"Bounded: after three rounds it escalates **to a call** rather than a
 *    fourth proof."*
 *
 * A customer on their fourth attempt to get their mother's name right is not
 * someone to say "no" to — they are someone to phone. An order that merely
 * stalls at `proof_sent` with a refusal in the audit log is an order nobody
 * picks up, and eleven days later C1's cut-off cancels and refunds it. The
 * bound, implemented as a refusal alone, produces exactly the outcome §43.3 was
 * trying to avoid.
 *
 * So this file turns the bound into **work**: the fourth request produces an
 * escalation with an owner and a reason, and the queue shows it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The round counter itself lives on the order (`order_lifecycle.proof_rounds_used`),
 * because the guard that reads it lives there. This package decides what a
 * change request *means*; the transition endpoint applies it.
 *
 * @see §37.3, §43.3, DECISIONS.md C1, docs/archive/OPEN_QUESTIONS.md OQ4
 */

import {
  MAX_PROOF_ROUNDS,
  PROOF_STATUSES,
  ProofingDataError,
  type IsoInstant,
  type ProofStatus,
} from './types.ts'

export { MAX_PROOF_ROUNDS }

/**
 * Longest change request we will store, in characters.
 *
 * 1000. Long enough for "the name should be Aisha not Ayesha, and could the
 * heart be a little higher" plus context; short enough that it is read rather
 * than skimmed, and short enough that it cannot be used to push a payload
 * through a field that ends up rendered in an admin screen and quoted back in an
 * email. Graphemes, not code units — see `countGraphemes`.
 */
export const MAX_CHANGE_REQUEST_CHARACTERS = 1000

/**
 * The first round is 1, not 0.
 *
 * The number appears in the customer's email ("proof 2 of 3") and in the admin
 * grid. Zero-indexing an artefact a customer is shown is how "round 0 of 3" ends
 * up in an inbox.
 */
export const FIRST_ROUND = 1

/* ========================================================================== *
 * THE DECISION
 * ========================================================================== */

export const CHANGE_REQUEST_REFUSAL_CODES = {
  /** The proof is not one the customer can still act on. */
  NOT_ACTIONABLE: 'proof_not_actionable',
  /** Empty, or nothing but whitespace. */
  EMPTY: 'change_request_empty',
  /** Past `MAX_CHANGE_REQUEST_CHARACTERS`. */
  TOO_LONG: 'change_request_too_long',
} as const

export type ChangeRequestRefusalCode =
  (typeof CHANGE_REQUEST_REFUSAL_CODES)[keyof typeof CHANGE_REQUEST_REFUSAL_CODES]

export type ChangeRequestOutcome =
  | {
      readonly kind: 'new_round'
      /** The round the *next* proof will carry. */
      readonly nextRound: number
      readonly remainingAfter: number
      readonly text: string
    }
  | {
      readonly kind: 'escalate'
      readonly roundsUsed: number
      /** Recorded on the escalation and shown to whoever picks up the phone. */
      readonly reason: string
      readonly text: string
    }
  | {
      readonly kind: 'refuse'
      readonly code: ChangeRequestRefusalCode
      readonly message: string
    }

/**
 * What happens when a customer asks for a change.
 *
 * Three outcomes, and the middle one is the whole point of the file. Note what
 * is *not* an outcome: there is no "silently ignore". A fourth request is always
 * either a new proof or a person's job.
 *
 * `text` is returned trimmed on the successful paths so that the caller stores
 * exactly what was judged — a validator that trims a copy and a caller that
 * stores the original is how a 1001-character request passes a 1000-character
 * check.
 */
export function decideChangeRequest(input: {
  readonly status: ProofStatus
  /** Rounds already consumed on this order. `order_lifecycle.proof_rounds_used`. */
  readonly roundsUsed: number
  readonly text: string
  readonly maxRounds?: number
}): ChangeRequestOutcome {
  const maxRounds = input.maxRounds ?? MAX_PROOF_ROUNDS

  if (!Number.isInteger(input.roundsUsed) || input.roundsUsed < 0) {
    throw new ProofingDataError(
      `roundsUsed must be a non-negative integer, got ${input.roundsUsed}. A negative round count ` +
        'would hand the customer unlimited proofs, which is the one direction this must not fail in.',
    )
  }

  if (input.status !== PROOF_STATUSES.SENT) {
    return {
      kind: 'refuse',
      code: CHANGE_REQUEST_REFUSAL_CODES.NOT_ACTIONABLE,
      message:
        `This proof is \`${input.status}\`. Changes can only be requested on a proof that is with ` +
        'you and undecided.',
    }
  }

  const text = input.text.trim()

  if (text.length === 0) {
    return {
      kind: 'refuse',
      code: CHANGE_REQUEST_REFUSAL_CODES.EMPTY,
      message:
        'Tell us what to change. An empty change request costs the customer a round and tells the ' +
        'studio nothing, so it is refused rather than counted.',
    }
  }

  const graphemes = countGraphemes(text)

  if (graphemes > MAX_CHANGE_REQUEST_CHARACTERS) {
    return {
      kind: 'refuse',
      code: CHANGE_REQUEST_REFUSAL_CODES.TOO_LONG,
      message:
        `That is ${graphemes} characters; the limit is ${MAX_CHANGE_REQUEST_CHARACTERS}. If there is ` +
        'more to say than that, a call will be faster than a form.',
    }
  }

  if (input.roundsUsed >= maxRounds) {
    return {
      kind: 'escalate',
      roundsUsed: input.roundsUsed,
      reason:
        `${input.roundsUsed} of ${maxRounds} proof rounds used. §37.3 escalates to a call rather ` +
        'than a fourth proof — three rounds that did not land is a conversation, not a rendering ' +
        'problem.',
      text,
    }
  }

  return {
    kind: 'new_round',
    nextRound: input.roundsUsed + FIRST_ROUND + 1,
    remainingAfter: maxRounds - (input.roundsUsed + 1),
    text,
  }
}

/* ========================================================================== *
 * ESCALATION
 * ========================================================================== */

/**
 * The record §37.3's "a call" produces.
 *
 * A row rather than a notification, because a notification is read once and a
 * row is worked. It carries `dueAt` for the same reason the digitising task
 * does: an escalation with no deadline is an escalation that competes with the
 * festive queue and loses.
 */
export interface ProofEscalation {
  readonly proofId: string
  readonly orderId: string
  readonly roundsUsed: number
  readonly reason: string
  /** The customer's own words from the request that triggered it. */
  readonly customerText: string
  readonly raisedAt: IsoInstant
  readonly dueAt: IsoInstant
}

/**
 * How long the call has to happen in, hours.
 *
 * 24. Short, because an escalated order is by definition one that has already
 * consumed three rounds of the delivery promise, and every further hour comes
 * out of production time rather than out of slack. Also an owner input — OQ41.
 */
export const ESCALATION_SLA_HOURS = 24

export function buildEscalation(input: {
  readonly proofId: string
  readonly orderId: string
  readonly outcome: Extract<ChangeRequestOutcome, { kind: 'escalate' }>
  readonly raisedAt: IsoInstant
  readonly slaHours?: number
}): ProofEscalation {
  const raised = Date.parse(input.raisedAt)

  if (Number.isNaN(raised)) {
    throw new ProofingDataError(`\`${input.raisedAt}\` is not a parseable RFC 3339 instant.`)
  }

  const hours = input.slaHours ?? ESCALATION_SLA_HOURS

  return {
    proofId: input.proofId,
    orderId: input.orderId,
    roundsUsed: input.outcome.roundsUsed,
    reason: input.outcome.reason,
    customerText: input.outcome.text,
    raisedAt: input.raisedAt,
    dueAt: new Date(raised + hours * 3_600_000).toISOString(),
  }
}

/* ========================================================================== *
 * ROUND BOOKKEEPING
 * ========================================================================== */

/**
 * The status the outgoing proof takes when a change request supersedes it.
 *
 * `changes_requested`, not `superseded`. The distinction is the audit trail:
 * `changes_requested` says the customer acted, `superseded` says we replaced it
 * ourselves — a re-render after an internal rejection, say. Both end the proof's
 * life; only one is evidence about the customer.
 */
export function statusAfterChangeRequest(): ProofStatus {
  return PROOF_STATUSES.CHANGES_REQUESTED
}

/** Human copy for the proof email and the admin grid. "Proof 2 of 3." */
export function roundLabel(round: number, maxRounds: number = MAX_PROOF_ROUNDS): string {
  if (!Number.isInteger(round) || round < FIRST_ROUND) {
    throw new ProofingDataError(`A round is an integer from ${FIRST_ROUND} upward, got ${round}.`)
  }
  return `Proof ${round} of ${maxRounds}`
}

/**
 * Characters as a person counts them.
 *
 * The same reasoning `@tmm/personalisation-core`'s `countCharacters` gives:
 * `String.length` counts UTF-16 code units, so a Devanagari cluster or an
 * accented Latin character is two or three, and a limit measured in code units
 * refuses a shorter Hindi message than an English one. Spreading a string
 * iterates code *points*, which is not the same as graphemes but is the
 * difference that matters at this scale and needs no table.
 */
export function countGraphemes(text: string): number {
  return [...text].length
}
