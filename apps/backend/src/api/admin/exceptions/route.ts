import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { legalEventsFrom, type OrderLifecycleState } from '@tmm/order-lifecycle'
import { buildExceptionQueue, summariseExceptions, SEVERITIES } from '@tmm/operations'
import { CAPABILITIES } from '@tmm/rbac'

import {
  PRODUCTION_RELEVANT_STATES,
  isProductionScoped,
  requireCapability,
} from '../../../lib/admin-guard'
import { loadOrderSnapshots } from '../../../lib/admin-orders'

/**
 * `GET /admin/exceptions` — the §36.1 exception queue (roadmap E8).
 *
 * Everything that will not progress without a person: proofs owed past their
 * SLA, customers who have stopped answering, orders that failed QC, payments
 * that never confirmed, and anything sitting in a working state longer than that
 * state's allowance.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ROUTE OFFERS NO WAY TO "CLEAR" AN EXCEPTION, AND THAT IS THE POINT
 *
 * §43.3: "No administrative override that skips a state. If an exception is
 * genuinely needed, it is a transition with a reason code, so it appears in the
 * data. A button that silently jumps an order to shipped destroys the
 * reliability of every operational metric in §34."
 *
 * So an exception is **derived**, never stored, and there is nothing to dismiss.
 * The row disappears when the underlying fact changes — which happens through
 * `POST /admin/orders/:id/transition` like every other movement. Each row
 * therefore carries `available_events`: the actions that would actually resolve
 * it, computed by the same machine that will be asked again when the button is
 * pressed.
 *
 * A "mark as handled" flag would be the obvious alternative and it is the wrong
 * one twice over: it needs a job to clear it, and an order fixed by somebody
 * else still shows as handled while a fresh problem on the same order does not
 * show at all.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/operations/src/exceptions.ts — the rules and their thresholds
 */

/** See the proofing queue's header: the queue is classified whole, then paged. */
const MAX_SCAN = 1000

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

const SEVERITY_VALUES: readonly string[] = Object.values(SEVERITIES)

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
  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const limit = intParam(req.query['limit'], DEFAULT_LIMIT, MAX_LIMIT)
  const offset = intParam(req.query['offset'], 0, Number.MAX_SAFE_INTEGER)

  const requestedSeverity = req.query['severity']
  const severity =
    typeof requestedSeverity === 'string' && SEVERITY_VALUES.includes(requestedSeverity)
      ? requestedSeverity
      : undefined

  const scoped = isProductionScoped(actor)

  const page = await loadOrderSnapshots(req, {
    // §8's production scope narrows the query, not the response — the same rule
    // the order queue applies, for the same reason.
    ...(scoped ? { states: PRODUCTION_RELEVANT_STATES } : {}),
    limit: MAX_SCAN,
    offset: 0,
  })

  const now = new Date().toISOString()
  const queue = buildExceptionQueue(page.snapshots, now)
  const filtered = severity === undefined
    ? queue
    : queue.filter((entry) => entry.severity === severity)

  res.json({
    entries: filtered.slice(offset, offset + limit).map((entry) => ({
      order_id: entry.order.orderId,
      display_id: entry.order.displayId,
      lifecycle_state: entry.order.state,
      severity: entry.severity,
      state_entered_at: entry.order.stateEnteredAt,
      promised_dispatch_date: entry.order.promisedDispatchDate ?? null,

      exceptions: entry.exceptions.map((exception) => ({
        code: exception.code,
        severity: exception.severity,
        hours_in_state: exception.hoursInState,
        allowed_hours: exception.allowedHours ?? null,
        summary: exception.summary,
      })),

      /* What would actually resolve it. There is nothing else to press. */
      available_events: legalEventsFrom(
        entry.order.state as OrderLifecycleState,
        {
          orderId: entry.order.orderId,
          hasPersonalisedLine: entry.order.hasPersonalisedLine,
          proofRoundsUsed: entry.order.proofRoundsUsed,
          chaseAttemptsMade: entry.order.chaseAttemptsMade,
          paymentSignatureVerified: false,
        },
        { role: actor.role, id: actor.id },
        now,
      ),
    })),

    /** Counts over the whole queue, not over the page. A tile that counts a page is a lie. */
    summary: summariseExceptions(queue),

    count: filtered.length,
    limit,
    offset,
    generated_at: now,
    production_scoped: scoped,

    /** The scan cap, published rather than implied. */
    truncated: page.total > MAX_SCAN,
    orders_scanned: page.snapshots.length,
  })
}
