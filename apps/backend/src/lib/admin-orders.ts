import type { AuthenticatedMedusaRequest } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import type { OrderSnapshot } from '@tmm/operations'

import { ORDER_LIFECYCLE_MODULE } from '../modules/order-lifecycle'
import type OrderLifecycleModuleService from '../modules/order-lifecycle/service'

/**
 * Assembling the projection every E8 screen reads — roadmap **E8**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE PLACE THAT KNOWS HOW TO BUILD AN `OrderSnapshot`
 *
 * `@tmm/operations` is pure: it decides what is overdue, what is worked first
 * and what is an exception, and it takes a projection to do it. Somebody has to
 * build that projection out of two modules — `order_lifecycle` (ours) and the
 * engine's `order` — and if each route does it, each route gets to be subtly
 * wrong about `stateEnteredAt` in its own way.
 *
 * The one that matters is exactly that field. It is `order_lifecycle.updated_at`,
 * and reading it as "when the order entered this state" is sound **only because
 * `applyTransition` is the sole writer of that row** (D4). Writing it down here,
 * once, is what makes that assumption reviewable instead of implicit in five
 * handlers.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §19 APPLIES TO STAFF SCREENS. The projection carries no email address, no
 * telephone number and no address. Three of §8's four roles have no business
 * seeing any of it, and the two screens that legitimately need a name — the
 * packing slip and the order detail — fetch it themselves, for one order, under
 * their own capability check.
 *
 * @see packages/operations — the rules this feeds
 * @see DECISIONS.md D4
 */

/** The `order_lifecycle` row, as this file reads it. */
type LifecycleRow = {
  id: string
  order_id: string
  lifecycle_state: string
  has_personalised_line: boolean
  proof_rounds_used: number
  chase_attempts_made: number
  created_at: Date | string
  updated_at: Date | string
}

/**
 * The slice of the engine's order this file asks for.
 *
 * Declared rather than inferred: `query.graph` returns `any[]` for entries it has
 * no generated type for, and an `any` flowing into a response body is how a field
 * silently becomes `undefined` in production. One cast, at one boundary, against
 * a type that says what was asked for — the same posture
 * `src/api/store/product-page/[handle]/route.ts` takes.
 */
type QueriedOrder = {
  id: string
  display_id: number | null
  created_at: string | Date | null
  metadata: Record<string, unknown> | null
}

export interface OrderSnapshotPage {
  readonly snapshots: readonly OrderSnapshot[]
  /** Total matching rows, before `limit`. What the pager needs. */
  readonly total: number
}

export interface LoadOrderSnapshotsInput {
  /** Restrict to these lifecycle states. Omitted means every state. */
  readonly states?: readonly string[]
  readonly limit: number
  readonly offset: number
}

/**
 * Where the promised dispatch date is read from.
 *
 * E6 computes the Delivery Promise and §12.2 requires the customer be shown a
 * date; **nothing persists it against the order yet**, so this reads an order
 * metadata key and every screen degrades honestly when it is absent — the
 * proofing queue reports `rankedOnAgeOnly` rather than inventing a deadline.
 *
 * When E7's checkout starts writing the promise onto the order, this constant is
 * the one thing that has to change. Tracked as OQ26.
 */
export const PROMISED_DISPATCH_METADATA_KEY = 'promised_dispatch_date'

function asIso(value: Date | string | null | undefined): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  // Never silently substituted with `now` — a snapshot with a fabricated
  // timestamp would read as a brand-new order and sort to the bottom of every
  // queue in this epic. The epoch sorts to the top, where somebody sees it.
  return new Date(0).toISOString()
}

function promisedDateOf(order: QueriedOrder | undefined): string | undefined {
  const value = order?.metadata?.[PROMISED_DISPATCH_METADATA_KEY]
  return typeof value === 'string' ? value : undefined
}

/**
 * Read lifecycle rows and pair them with the engine's order.
 *
 * The lifecycle table is the driving side of the join, not the engine's order
 * table, and that is deliberate: §43.3's state is what every screen here filters
 * and sorts on, and it lives in our module. Driving from the engine's side would
 * mean fetching a page of orders and then discovering that only three of them
 * are in the state being asked for.
 */
export async function loadOrderSnapshots(
  req: AuthenticatedMedusaRequest,
  input: LoadOrderSnapshotsInput,
): Promise<OrderSnapshotPage> {
  const lifecycleService: OrderLifecycleModuleService = req.scope.resolve(ORDER_LIFECYCLE_MODULE)

  const filters =
    input.states === undefined || input.states.length === 0
      ? {}
      : { lifecycle_state: [...input.states] }

  const [rows, total] = (await lifecycleService.listAndCountOrderLifecycles(filters, {
    take: input.limit,
    skip: input.offset,
    // Oldest first. Every screen in E8 works the tail of a queue, and a list
    // sorted newest-first is a list whose tail never gets worked.
    order: { updated_at: 'ASC' },
  })) as unknown as [LifecycleRow[], number]

  return {
    snapshots: await toSnapshots(req, rows),
    total,
  }
}

/** The same pairing, for a set of order ids the caller already has. */
export async function loadOrderSnapshotsByIds(
  req: AuthenticatedMedusaRequest,
  orderIds: readonly string[],
): Promise<readonly OrderSnapshot[]> {
  if (orderIds.length === 0) return []

  const lifecycleService: OrderLifecycleModuleService = req.scope.resolve(ORDER_LIFECYCLE_MODULE)

  const rows = (await lifecycleService.listOrderLifecycles({
    order_id: [...orderIds],
  })) as unknown as LifecycleRow[]

  return toSnapshots(req, rows)
}

async function toSnapshots(
  req: AuthenticatedMedusaRequest,
  rows: readonly LifecycleRow[],
): Promise<readonly OrderSnapshot[]> {
  if (rows.length === 0) return []

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: 'order',
    filters: { id: rows.map((row) => row.order_id) },
    fields: ['id', 'display_id', 'created_at', 'metadata'],
  })

  const orders = new Map((data as QueriedOrder[]).map((order) => [order.id, order]))

  return rows.map((row) => {
    const order = orders.get(row.order_id)

    return {
      orderId: row.order_id,
      // The engine's own human-facing number where there is one. Falling back to
      // the id rather than to an empty string: a row a person cannot name is a
      // row they cannot ask about on the phone, and a blank cell reads as a
      // rendering bug rather than as missing data.
      displayId: order?.display_id === null || order?.display_id === undefined
        ? row.order_id
        : `#${String(order.display_id)}`,
      state: row.lifecycle_state,
      hasPersonalisedLine: row.has_personalised_line,
      proofRoundsUsed: row.proof_rounds_used,
      chaseAttemptsMade: row.chase_attempts_made,
      stateEnteredAt: asIso(row.updated_at),
      createdAt: asIso(order?.created_at ?? row.created_at),
      ...(promisedDateOf(order) === undefined
        ? {}
        : { promisedDispatchDate: promisedDateOf(order) as string }),
    }
  })
}
