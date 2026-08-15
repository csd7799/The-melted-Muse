import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  ALL_ORDER_LIFECYCLE_STATES,
  legalEventsFrom,
  type OrderLifecycleState,
} from '@tmm/order-lifecycle'
import { CAPABILITIES } from '@tmm/rbac'

import {
  PRODUCTION_RELEVANT_STATES,
  isProductionScoped,
  requireCapability,
} from '../../../lib/admin-guard'
import { loadOrderSnapshots } from '../../../lib/admin-orders'

/**
 * `GET /admin/order-lifecycle` — the order queue.
 *
 * Roadmap **E8**: "Order lifecycle screens driven **only** by state-machine
 * transitions (D4) — no status dropdown that writes the column."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EVERY ROW CARRIES THE ACTIONS THAT ARE LEGAL *FOR THIS USER*, AND NOTHING ELSE
 *
 * `available_events` is computed by `legalEventsFrom` in `@tmm/order-lifecycle`
 * — the same pure function, over the same table, that `POST
 * /admin/orders/:id/transition` will consult when the button is actually
 * pressed. The screen therefore cannot offer an action the server will refuse,
 * and it cannot hide one the server would allow.
 *
 * That is the whole of D4's "no status dropdown" rule expressed as an API
 * shape. A dropdown listing all fourteen states would be a list of *values*, and
 * a list of values invites a `PATCH` that sets one. A list of legal *events*
 * cannot be used that way: there is nowhere to put a target state, so there is
 * no request a screen can build that skips one.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §8's PRODUCTION SCOPE IS APPLIED HERE, NOT IN THE UI. The grid grants
 * `production` view access "(production-relevant only)", and this route narrows
 * the query rather than filtering the response — a filtered response is one
 * `curl` away from being unfiltered.
 *
 * @see packages/rbac — the capability grid
 * @see packages/order-lifecycle — `legalEventsFrom`
 * @see apps/backend/src/api/admin/orders/[id]/transition/route.ts — the only writer
 */

/**
 * Page size.
 *
 * Capped rather than unbounded because this endpoint drives the screen §21.5
 * says the owner spends most of their time in, and an accidental
 * `?limit=100000` there is a table scan on the busiest week of the year.
 */
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

function parsePositiveInt(raw: unknown, fallback: number, max: number, name: string): number {
  if (raw === undefined) return fallback

  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `\`${name}\` must be a non-negative integer.`)
  }

  return Math.min(value, max)
}

/** `?state=paid&state=packed` or `?state=paid,packed`. Both shapes, one answer. */
function parseStates(raw: unknown): readonly string[] | undefined {
  if (raw === undefined) return undefined

  const values = (Array.isArray(raw) ? raw : [raw])
    .flatMap((entry) => String(entry).split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)

  if (values.length === 0) return undefined

  const unknown = values.filter(
    (state) => !ALL_ORDER_LIFECYCLE_STATES.includes(state as OrderLifecycleState),
  )

  if (unknown.length > 0) {
    // Refused rather than ignored. Silently dropping an unrecognised filter
    // returns *more* orders than were asked for, which on an operations screen
    // reads as "the filter does not work" — and on a screen that is used to
    // decide what to make today, that is worse than an error.
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unknown lifecycle state(s): ${unknown.join(', ')}. Valid states are: ${ALL_ORDER_LIFECYCLE_STATES.join(', ')}.`,
    )
  }

  return values
}

/**
 * Narrow a requested filter to what §8 permits this actor to see.
 *
 * Intersection, not replacement: a production account asking for `shipped`
 * receives an empty list rather than the production queue it did not ask for.
 * Quietly substituting a different filter is how a screen ends up showing one
 * thing and claiming another.
 */
function scopeStates(
  requested: readonly string[] | undefined,
  scoped: boolean,
): readonly string[] | undefined {
  if (!scoped) return requested
  if (requested === undefined) return PRODUCTION_RELEVANT_STATES

  return requested.filter((state) => PRODUCTION_RELEVANT_STATES.includes(state))
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const scoped = isProductionScoped(actor)
  const states = scopeStates(parseStates(req.query['state']), scoped)

  const limit = parsePositiveInt(req.query['limit'], DEFAULT_LIMIT, MAX_LIMIT, 'limit')
  const offset = parsePositiveInt(req.query['offset'], 0, Number.MAX_SAFE_INTEGER, 'offset')

  // A production account whose requested filter intersected to nothing gets an
  // honest empty page, not the whole book.
  if (states !== undefined && states.length === 0) {
    res.json({ orders: [], count: 0, limit, offset, production_scoped: scoped })
    return
  }

  const page = await loadOrderSnapshots(req, {
    ...(states === undefined ? {} : { states }),
    limit,
    offset,
  })

  const occurredAt = new Date().toISOString()

  res.json({
    orders: page.snapshots.map((order) => ({
      order_id: order.orderId,
      display_id: order.displayId,
      lifecycle_state: order.state,
      has_personalised_line: order.hasPersonalisedLine,
      proof_rounds_used: order.proofRoundsUsed,
      chase_attempts_made: order.chaseAttemptsMade,
      state_entered_at: order.stateEnteredAt,
      created_at: order.createdAt,
      promised_dispatch_date: order.promisedDispatchDate ?? null,

      /* The action list, and the reason there is no status dropdown. */
      available_events: legalEventsFrom(
        order.state as OrderLifecycleState,
        {
          orderId: order.orderId,
          hasPersonalisedLine: order.hasPersonalisedLine,
          proofRoundsUsed: order.proofRoundsUsed,
          chaseAttemptsMade: order.chaseAttemptsMade,
          // An admin request is not a payment webhook and carries no signature,
          // so the guard on `payment_confirmed` refuses it — correctly. Money
          // confirmations arrive from Razorpay (§43.4), never from a button.
          paymentSignatureVerified: false,
        },
        { role: actor.role, id: actor.id },
        occurredAt,
      ),
    })),
    count: page.total,
    limit,
    offset,

    /**
     * Published rather than implied.
     *
     * §8 narrows what `production` may see, and a screen that silently shows a
     * subset while looking like the whole book is how somebody concludes there
     * are four orders today. The flag is what lets the UI say "showing
     * production-relevant orders".
     */
    production_scoped: scoped,
  })
}
