/**
 * E5.5 — proofing queue review: **single and batch/grid**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHERE THIS STOPS AND `@tmm/operations` STARTS
 *
 * Read that package's `proof-queue.ts` first; it is the other half of E5.5 and
 * it owns the questions this file deliberately does not answer:
 *
 *   - **what is in the queue** (`isInProofingLoop`),
 *   - **in what order** — the §38.3 rule, *work the order whose promise is
 *     closest to breaking, not the one that arrived first*,
 *   - **how late each row is** (`SLA_STATUS`, `chasesDue`),
 *   - **which rows form the next batch** (`selectReviewBatch`, which returns
 *     ids and says why: "a batch approval built from a list rendered ninety
 *     seconds ago is a batch approval of whatever those orders looked like
 *     ninety seconds ago").
 *
 * That handoff is this file's entire remit. `selectReviewBatch` hands over ids;
 * the caller re-reads each proof; and then somebody has to decide **what a bulk
 * action is actually allowed to do with them**. That decision is not an ordering
 * question and it is not an admin-screen question — it is a proofing rule, and
 * it needs the flags, the snapshot drift and the round count that only this
 * package has.
 *
 * Duplicating the ranking here would have been the easy mistake: two orderings
 * of one queue, agreeing until somebody tunes one of them.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE ONE RULE THAT MAKES BATCH SAFE. §38.3 forced batch review into Phase 1 —
 * *one-at-a-time does not survive Diwali* — and the danger it introduces is
 * precise: a bulk approval must never send something a person would have stopped
 * had they seen it alone. So `planBatch` **partitions** rather than filters.
 * Everything excluded comes back with the reason, so the screen says "38 sent,
 * 2 held — here's why" instead of quietly sending 38.
 *
 * @see packages/operations/src/proof-queue.ts, §14.5, §38.3, §37.3
 */

import { hasBlockingFlag, type ProofFlag } from './flags.ts'
import { PROOF_STATUSES, type IsoInstant, type ProofStatus } from './types.ts'

/* ========================================================================== *
 * THE ITEM
 * ========================================================================== */

/**
 * One proof, re-read at action time.
 *
 * A projection assembled by the caller, not a database row: it spans `proof`,
 * `order_line_item` and `personalisation_template`, and a type mirroring any one
 * of those would push the join into this package.
 *
 * Note what is **not** here: no order state, no SLA band, no promised-date
 * ranking. Those live on `ProofQueueRow` in `@tmm/operations`, and repeating
 * them would invite a second opinion about them.
 */
export interface QueueItem {
  readonly proofId: string
  readonly orderId: string
  readonly orderLineItemId: string
  readonly templateId: string
  readonly artefactType: string
  readonly status: ProofStatus
  /** 1, 2 or 3. §37.3 bounds it; `rounds.ts` decides what happens at the bound. */
  readonly round: number
  readonly generatedAt: IsoInstant | null
  readonly flags: readonly ProofFlag[]
  /** Set when the live template has moved since the snapshot (`snapshotDrift`). */
  readonly driftedFields?: readonly string[]
}

/* ========================================================================== *
 * GRIDS
 * ========================================================================== */

/**
 * How many proofs may appear in one grid.
 *
 * 12. Not a layout constant — a review one. A grid is only faster than a list
 * because the eye compares neighbours, and that stops working somewhere past a
 * dozen: past it, a reviewer is scanning rather than comparing, and scanning is
 * the failure mode batch was adopted to avoid. Twelve also fits three or four to
 * a row at every breakpoint §29 defines without a proof shrinking below the size
 * a misspelling is visible at.
 *
 * An owner input; recorded as OQ41.
 */
export const MAX_GRID_SIZE = 12

/**
 * Split a batch into grids of **comparable** work, preserving the order the
 * caller supplied.
 *
 * Grouped by `(templateId, round)`, because those are the two things that make
 * proofs comparable at a glance. Twelve different products in a grid is twelve
 * separate acts of attention with extra steps; twelve of the same mug with
 * different names is one act of attention, which is the whole gain over a list.
 *
 * Round is in the key because a round-2 proof is read differently — the reviewer
 * is checking whether the requested change was made, not whether the artwork is
 * right — and mixing the two means doing both jobs badly.
 *
 * **Input order is preserved within and between grids.** The ranking already
 * happened in `@tmm/operations`; re-sorting here would silently override the
 * §38.3 decision with a grouping convenience.
 */
export function buildGrids(
  items: readonly QueueItem[],
  maxGridSize: number = MAX_GRID_SIZE,
): readonly (readonly QueueItem[])[] {
  if (!Number.isInteger(maxGridSize) || maxGridSize < 1) {
    throw new RangeError(`maxGridSize must be a positive integer, got ${maxGridSize}.`)
  }

  const groups = new Map<string, QueueItem[]>()

  for (const item of items) {
    const key = `${item.templateId}|${item.round}`
    const bucket = groups.get(key)
    if (bucket === undefined) groups.set(key, [item])
    else bucket.push(item)
  }

  const grids: (readonly QueueItem[])[] = []

  // `Map` iterates in insertion order, so the first grid is the group containing
  // the most urgent item the caller gave us. That is the ranking surviving the
  // grouping rather than being replaced by it.
  for (const bucket of groups.values()) {
    for (let index = 0; index < bucket.length; index += maxGridSize) {
      grids.push(Object.freeze(bucket.slice(index, index + maxGridSize)))
    }
  }

  return Object.freeze(grids)
}

/* ========================================================================== *
 * BULK ACTIONS
 * ========================================================================== */

export const BATCH_HOLD_CODES = {
  /** A flag that makes the file unsendable. `flags.ts` decides which those are. */
  BLOCKING_FLAG: 'blocking_flag',
  /** The live template has moved since the snapshot. A person decides whether that matters. */
  TEMPLATE_DRIFT: 'template_drift',
  /** Not in a status a bulk send can act on — already sent, already approved, escalated. */
  NOT_ACTIONABLE: 'not_actionable',
  /** The final round. §37.3 escalates rather than sending a fourth, and that is a conversation. */
  FINAL_ROUND: 'final_round',
} as const

export type BatchHoldCode = (typeof BATCH_HOLD_CODES)[keyof typeof BATCH_HOLD_CODES]

export interface BatchHold {
  readonly proofId: string
  readonly code: BatchHoldCode
  readonly message: string
}

export interface BatchPlan {
  /** Proofs the bulk action may act on, in the order supplied. */
  readonly proceed: readonly QueueItem[]
  /** Everything it may not, each with its reason. Never silently dropped. */
  readonly held: readonly BatchHold[]
}

/**
 * Decide what a bulk send may actually touch.
 *
 * **Partition, never filter.** A filter returns a shorter list and the screen
 * reports a number; the two proofs that quietly vanished are noticed a week
 * later by a customer. Every exclusion carries a code and a sentence, and the
 * admin screen is expected to show them — `held` being non-empty is normal, not
 * an error.
 *
 * `FINAL_ROUND` is a hold rather than a refusal for a reason worth stating: a
 * final-round proof is perfectly sendable. But it is the last one the customer
 * gets before §37.3 escalates to a call, and that is a judgement about a
 * specific person. Sending it inside a batch of forty is how that judgement gets
 * skipped — and under D15, with email the only channel, it is also the last
 * message that has to land.
 */
export function planBatch(input: {
  readonly items: readonly QueueItem[]
  readonly maxRound: number
}): BatchPlan {
  const proceed: QueueItem[] = []
  const held: BatchHold[] = []

  for (const item of input.items) {
    if (item.status !== PROOF_STATUSES.AWAITING_REVIEW) {
      held.push({
        proofId: item.proofId,
        code: BATCH_HOLD_CODES.NOT_ACTIONABLE,
        message:
          `This proof is \`${item.status}\`, not \`${PROOF_STATUSES.AWAITING_REVIEW}\`. A bulk send ` +
          'acts on proofs waiting for review; anything else has already been decided — very likely ' +
          'in the seconds between the list being rendered and the button being pressed.',
      })
      continue
    }

    if (hasBlockingFlag(item.flags)) {
      held.push({
        proofId: item.proofId,
        code: BATCH_HOLD_CODES.BLOCKING_FLAG,
        message:
          'This proof carries a blocking flag — an unscanned image, a lapsed font licence, ink that ' +
          'will not read. Open it individually; a bulk action must never send something a person ' +
          'would have stopped.',
      })
      continue
    }

    if (item.driftedFields !== undefined && item.driftedFields.length > 0) {
      held.push({
        proofId: item.proofId,
        code: BATCH_HOLD_CODES.TEMPLATE_DRIFT,
        message:
          `The template has changed since this snapshot was taken (${item.driftedFields.join(', ')}). ` +
          'The snapshot is authoritative and the proof is correct — but somebody should know the ' +
          'live template no longer matches it before forty of these go out.',
      })
      continue
    }

    if (item.round >= input.maxRound) {
      held.push({
        proofId: item.proofId,
        code: BATCH_HOLD_CODES.FINAL_ROUND,
        message:
          `This is round ${item.round} of ${input.maxRound} — the last proof this customer gets ` +
          'before §37.3 escalates to a call. That is a judgement about one customer, not a row in a grid.',
      })
      continue
    }

    proceed.push(item)
  }

  return { proceed: Object.freeze(proceed), held: Object.freeze(held) }
}

/**
 * Everything the screen has to be able to say after a bulk action.
 *
 * A count of holds by code, so "2 held" can become "1 blocked, 1 on its final
 * round" without the caller re-walking the array and inventing its own labels.
 */
export function summariseBatch(plan: BatchPlan): {
  readonly proceeding: number
  readonly heldTotal: number
  readonly heldByCode: Readonly<Record<BatchHoldCode, number>>
} {
  const heldByCode: Record<BatchHoldCode, number> = {
    [BATCH_HOLD_CODES.BLOCKING_FLAG]: 0,
    [BATCH_HOLD_CODES.TEMPLATE_DRIFT]: 0,
    [BATCH_HOLD_CODES.NOT_ACTIONABLE]: 0,
    [BATCH_HOLD_CODES.FINAL_ROUND]: 0,
  }

  for (const hold of plan.held) heldByCode[hold.code] += 1

  return {
    proceeding: plan.proceed.length,
    heldTotal: plan.held.length,
    heldByCode: Object.freeze(heldByCode),
  }
}
