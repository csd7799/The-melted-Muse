import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  ALL_ORDER_EVENTS,
  ORDER_EVENTS,
  legalEventsFrom,
  transition,
  type OrderEvent,
  type OrderLifecycleState,
} from '@tmm/order-lifecycle'
import { CAPABILITIES, can, isPermitted } from '@tmm/rbac'

import {
  PRODUCTION_RELEVANT_STATES,
  isProductionScoped,
  requireCapability,
} from '../../../../../lib/admin-guard'
import { loadOrderSnapshotsByIds } from '../../../../../lib/admin-orders'
import { COMPLIANCE_MODULE } from '../../../../../modules/compliance'
import type ComplianceModuleService from '../../../../../modules/compliance/service'

/**
 * `GET /admin/orders/:id/lifecycle` — one order's operational screen.
 *
 * The sibling of `transition/route.ts`: that one *moves* the order, this one
 * describes it. They read the same row, ask the same pure machine, and are
 * deliberately next to each other in the tree so that a change to one is
 * reviewed alongside the other.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE REFUSED ACTIONS ARE RETURNED TOO
 *
 * `available_events` is what the screen may offer. `refused_events` is every
 * other event the machine knows, each with the reason it would be refused —
 * and that is not decoration.
 *
 * §33.2 asks that an error state name the problem *and* the remedy. Without
 * this, an order in `awaiting_proof` simply has no "start production" button,
 * and the person looking at it has no way to learn whether that is a permission
 * they lack, a guard that has not been satisfied, or a state that must come
 * first. §43.3's guard — "the single most valuable line of code in the system" —
 * is exactly the one people need explained, because it is the one that stops
 * them doing what they came to do.
 *
 * The reasons come from the machine rather than from a lookup table in the UI:
 * a refusal message written twice is a refusal message that disagrees with
 * itself the first time a guard changes.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/api/admin/orders/[id]/transition/route.ts — the only writer
 * @see packages/order-lifecycle — the machine
 */

/** `checkout_submitted` creates an order; it is not something a screen may offer. */
const REQUESTABLE_EVENTS: readonly OrderEvent[] = ALL_ORDER_EVENTS.filter(
  (event) => event !== ORDER_EVENTS.CHECKOUT_SUBMITTED,
)

/** How many audit rows the screen shows. Enough to tell the story, not the whole log. */
const HISTORY_LIMIT = 50

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const orderId = req.params['id']
  if (orderId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Order id is required.')
  }

  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const [order] = await loadOrderSnapshotsByIds(req, [orderId])

  if (order === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order \`${orderId}\` has no lifecycle record. Orders acquire one at checkout; one that lacks it was not created through the checkout path.`,
    )
  }

  /* ── §8's production scope, applied to a single order ────────────────────── *
   *
   * 404 rather than 403, and deliberately the same response an absent order
   * gets. A 403 here would confirm that an order with this id exists and is in a
   * state the production floor may not see — which is a small leak, but it is
   * the leak that turns an id guess into an inventory of the order book.       */

  if (isProductionScoped(actor) && !PRODUCTION_RELEVANT_STATES.includes(order.state)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order \`${orderId}\` was not found.`,
    )
  }

  const context = {
    orderId: order.orderId,
    hasPersonalisedLine: order.hasPersonalisedLine,
    proofRoundsUsed: order.proofRoundsUsed,
    chaseAttemptsMade: order.chaseAttemptsMade,
    // See the transition route: an admin request carries no payment signature,
    // so `payment_confirmed` is refused here and arrives from Razorpay instead.
    paymentSignatureVerified: false,
  }

  const occurredAt = new Date().toISOString()
  const state = order.state as OrderLifecycleState
  const actorRef = { role: actor.role, id: actor.id }

  const available = legalEventsFrom(state, context, actorRef, occurredAt)

  const refused = REQUESTABLE_EVENTS.filter((event) => !available.includes(event)).map((event) => {
    const outcome = transition({ state, event, context, actor: actorRef, occurredAt })

    return {
      event,
      // `outcome.ok` is unreachable here — the event was excluded from
      // `available` precisely because it would not apply — but narrowing rather
      // than casting means a future change to `legalEventsFrom` cannot make this
      // silently print an empty reason.
      code: outcome.ok ? 'unexpectedly_legal' : outcome.code,
      reason: outcome.ok
        ? 'This event became legal between two calls to the same machine; re-read the order.'
        : outcome.message,
    }
  })

  /* ── History, for the roles that may read it ─────────────────────────────── *
   *
   * `can()` rather than `requireCapability()`, on purpose.
   *
   * §8 says every capability check writes a denial to the audit log "because
   * repeated denials are a signal". That is a rule about *refused requests*. A
   * staff member opening an order screen has not been refused anything — the
   * screen simply has one fewer section — and auditing it would write a denial
   * row on every order view by every staff member, which drowns the signal the
   * rule exists to produce. The request itself was authorised; only an optional
   * section was withheld.                                                      */

  const historyDecision = can(actor.role, CAPABILITIES.VIEW_AUDIT_LOG)
  const mayReadHistory = isPermitted(historyDecision)

  const history = mayReadHistory ? await readHistory(req, orderId) : []

  res.json({
    order_id: order.orderId,
    display_id: order.displayId,
    lifecycle_state: order.state,
    has_personalised_line: order.hasPersonalisedLine,
    proof_rounds_used: order.proofRoundsUsed,
    chase_attempts_made: order.chaseAttemptsMade,
    state_entered_at: order.stateEnteredAt,
    created_at: order.createdAt,
    promised_dispatch_date: order.promisedDispatchDate ?? null,

    available_events: available,
    refused_events: refused,

    /**
     * `null` means "you may not read this", `[]` means "there is nothing".
     *
     * Two different facts, and a screen that renders both as an empty history
     * panel tells a manager the order has no recorded changes — which for an
     * append-only log that records every transition would be alarming, and
     * wrong.
     */
    history: mayReadHistory ? history : null,
    history_readable: mayReadHistory,

    /** What the transition endpoint requires, said once, where the screen can read it. */
    transition_endpoint: {
      method: 'POST',
      path: `/admin/orders/${orderId}/transition`,
      idempotency_key_required: true,
      note: 'The body carries an event and a reason code, never a target state (D4, §43.3).',
    },
  })
}

/** The order's own slice of the append-only log (§27.2, I10). */
async function readHistory(
  req: AuthenticatedMedusaRequest,
  orderId: string,
): Promise<unknown[]> {
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const rows = (await compliance.listAuditLogs(
    { entity_type: 'order', entity_id: orderId },
    { take: HISTORY_LIMIT, order: { occurred_at: 'DESC' } },
  )) as unknown as {
    id: string
    actor_id: string | null
    actor_role: string
    action: string
    before: Record<string, unknown> | null
    after: Record<string, unknown> | null
    occurred_at: Date | string
  }[]

  return rows.map((row) => ({
    id: row.id,
    actor_id: row.actor_id,
    actor_role: row.actor_role,
    action: row.action,
    before: row.before,
    after: row.after,
    occurred_at: row.occurred_at instanceof Date ? row.occurred_at.toISOString() : row.occurred_at,
  }))
}
