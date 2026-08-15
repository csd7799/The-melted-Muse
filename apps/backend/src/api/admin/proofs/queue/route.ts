import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ORDER_LIFECYCLE_STATES } from '@tmm/order-lifecycle'
import { buildProofQueue, selectReviewBatch } from '@tmm/operations'
import { CAPABILITIES } from '@tmm/rbac'

import { requireCapability } from '../../../../lib/admin-guard'
import { loadOrderSnapshots } from '../../../../lib/admin-orders'

/**
 * `GET /admin/proofs/queue` — the proofing queue (§38.3, roadmap E8).
 *
 * TECHNICAL_ARCHITECTURE.md §6.3 lists `/admin/proofs` as "the proofing queue;
 * batch review is Phase 1, because §38.3 says one-at-a-time does not survive
 * Diwali", minimum role `staff`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE QUEUE IS RANKED WHOLE, THEN PAGED — NOT PAGED, THEN RANKED
 *
 * The ordering rule in `@tmm/operations` is "work the order whose promise is
 * closest to breaking". That is a rule about the *whole* queue: rank a page of
 * fifty first and the most urgent order in the shop can sit on page two,
 * permanently, because it happened to be entered late.
 *
 * So this route reads up to `MAX_QUEUE` rows, ranks all of them, and slices
 * afterwards. The cap is real and therefore **published** — `truncated` says so
 * out loud rather than letting a screen imply it is showing everything. A silent
 * cap on an operations queue reads as "that is all the work there is".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS ROUTE DOES NOT DO: it does not approve, correct or reject anything.
 * Those are `/admin/proofs/:id/approve` · `/correct` · `/reject` and they arrive
 * with E5.5–E5.7. Reading the queue is a `VIEW`-shaped operation that happens to
 * need `REVIEW_PROOF`, because §8 grants proof access as one capability and the
 * queue is the first thing behind it — `production` is denied here, which is
 * §8's ruling that the floor makes the thing and does not decide whether the
 * artwork is right.
 *
 * @see packages/operations/src/proof-queue.ts — the ordering rule and why
 */

/**
 * The most rows this route will rank in one pass.
 *
 * Sized for the week §38.3 warns about rather than for a normal Tuesday: five
 * hundred open proofs is far beyond a festive peak for a shop this size, so in
 * practice the cap never binds — and `truncated` is what makes the day it does
 * bind visible rather than silent.
 */
const MAX_QUEUE = 500

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

const PROOFING_STATES: readonly string[] = [
  ORDER_LIFECYCLE_STATES.AWAITING_PROOF,
  ORDER_LIFECYCLE_STATES.PROOF_SENT,
]

function intParam(raw: unknown, fallback: number, max: number): number {
  const value = Number(raw)
  return raw === undefined || !Number.isInteger(value) || value < 0
    ? fallback
    : Math.min(value, max)
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.REVIEW_PROOF)
  if (actor === null) return

  const limit = intParam(req.query['limit'], DEFAULT_LIMIT, MAX_LIMIT)
  const offset = intParam(req.query['offset'], 0, Number.MAX_SAFE_INTEGER)
  const batchSize = intParam(req.query['batch_size'], 0, MAX_LIMIT)

  const page = await loadOrderSnapshots(req, {
    states: PROOFING_STATES,
    limit: MAX_QUEUE,
    offset: 0,
  })

  const now = new Date().toISOString()
  const queue = buildProofQueue(page.snapshots, now)

  res.json({
    rows: queue.rows.slice(offset, offset + limit).map((row) => ({
      order_id: row.orderId,
      display_id: row.displayId,
      lifecycle_state: row.state,
      waiting_on: row.waitingOn,
      hours_waiting: row.hoursWaiting,
      sla: row.sla,
      promised_dispatch_date: row.promisedDispatchDate ?? null,
      /** True when this row was ranked by age because no promise was available. */
      ranked_on_age_only: row.rankedOnAgeOnly,
      proof_rounds_used: row.proofRoundsUsed,
      chase_attempts_made: row.chaseAttemptsMade,
      chases_due: row.chasesDue,
    })),

    summary: {
      awaiting_us: queue.summary.awaitingUs,
      awaiting_customer: queue.summary.awaitingCustomer,
      breached: queue.summary.breached,
      due_soon: queue.summary.dueSoon,
      chases_overdue: queue.summary.chasesOverdue,
      ranked_on_age_only: queue.summary.rankedOnAgeOnly,
    },

    /**
     * The batch a reviewer should work as one unit, when one was asked for.
     *
     * Ids only. The caller re-reads each proof before acting on it — a batch
     * approval built from a list rendered ninety seconds ago is a batch approval
     * of whatever those orders looked like ninety seconds ago.
     */
    batch: batchSize > 0 ? selectReviewBatch(queue, batchSize) : [],

    count: queue.rows.length,
    limit,
    offset,
    generated_at: now,

    /** The cap, said out loud. See the header. */
    truncated: page.total > MAX_QUEUE,
    total_in_proofing_states: page.total,
  })
}
