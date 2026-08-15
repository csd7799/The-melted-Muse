import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { ORDER_LIFECYCLE_STATES } from '@tmm/order-lifecycle'
import {
  buildDashboard,
  buildExceptionQueue,
  buildProofQueue,
  ratio,
  summariseExceptions,
} from '@tmm/operations'
import { CAPABILITIES } from '@tmm/rbac'

import { maySeeRevenue, requireCapability } from '../../../lib/admin-guard'
import { loadOrderSnapshots } from '../../../lib/admin-orders'
import { COMPLIANCE_MODULE } from '../../../modules/compliance'
import type ComplianceModuleService from '../../../modules/compliance/service'

/**
 * `GET /admin/dashboard` — §34.4's founder dashboard (roadmap E8).
 *
 * TECHNICAL_ARCHITECTURE.md §6.3 gives this a minimum role of `manager`; §8's
 * grid is what actually decides, and the two money tiles are additionally gated
 * on `maySeeRevenue` so a production lead can read the despatch count without
 * being met with a 403 for a page that happens to also carry revenue.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §34.4: "NOBODY WATCHES A DASHBOARD AT 11PM"
 *
 * Which is why `@tmm/operations` marks each tile with `also_alerts`, and why
 * this route computes rather than stores. There is no dashboard table, no
 * nightly rollup and no cache: the numbers are derived on read from the same
 * rows every other screen reads, so they cannot be stale and they cannot
 * disagree with the queue you get by clicking the tile.
 *
 * The cost is a handful of bounded queries per load, on a screen one person
 * opens a few times a day. That is the right trade — a rollup job would buy
 * milliseconds and cost the guarantee that the tile and the list agree.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/operations/src/dashboard.ts — tile order, tone rules, and why
 */

/** Bounded reads. Published as `truncated` rather than silently applied. */
const MAX_SCAN = 1000

/** Paise per rupee. Named so the multiplication below is not a bare `100`. */
const MINOR_UNITS_PER_MAJOR = 100

/**
 * What counts as "low" until §21.4's per-variant reorder point is modelled.
 *
 * A single number across the whole catalogue is a placeholder and is documented
 * as one — a candle that sells thirty a week and a hamper that sells two do not
 * share a reorder point. Tracked as **OQ26**.
 */
const LOW_STOCK_THRESHOLD = 5

type QueriedOrderTotal = { id: string; total: number | null }

type QueriedInventoryItem = {
  id: string
  location_levels: { stocked_quantity: number | null; reserved_quantity: number | null }[] | null
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)
  const now = new Date()
  const nowIso = now.toISOString()

  /* ── One bounded read, four derived views ───────────────────────────────── *
   *
   * The proofing queue, the exception queue and the despatch count are all
   * functions of the same lifecycle rows, so they are read once. Three separate
   * queries would be three chances for the tiles to describe three slightly
   * different moments.                                                         */

  const page = await loadOrderSnapshots(req, { limit: MAX_SCAN, offset: 0 })

  const proofQueue = buildProofQueue(page.snapshots, nowIso)
  const exceptions = summariseExceptions(buildExceptionQueue(page.snapshots, nowIso))

  const toDespatch = page.snapshots.filter(
    (order) =>
      order.state === ORDER_LIFECYCLE_STATES.READY_TO_PACK ||
      order.state === ORDER_LIFECYCLE_STATES.PACKED,
  ).length

  /* ── Today ──────────────────────────────────────────────────────────────── */

  const startOfToday = new Date(now)
  startOfToday.setUTCHours(0, 0, 0, 0)

  const placedToday = page.snapshots.filter(
    (order) => Date.parse(order.createdAt) >= startOfToday.getTime(),
  )

  const personalisedToday = placedToday.filter((order) => order.hasPersonalisedLine).length

  const showRevenue = maySeeRevenue(actor.role)
  const netRevenueMinor = showRevenue ? await revenueOf(req, placedToday.map((o) => o.orderId)) : 0

  /* ── The two reads that can legitimately be unavailable ──────────────────── */

  const lowStockVariants = await countLowStock(req)
  const pendingEffects = await compliance.countPendingOutboxByTopic()

  const dashboard = buildDashboard({
    now: nowIso,
    proofQueue: proofQueue.summary,
    exceptions,
    toDespatch,
    lowStockVariants,
    today: { orders: placedToday.length, netRevenueMinor },
    attachRate: ratio(personalisedToday, placedToday.length),
    pendingEffects,
  })

  res.json({
    generated_at: dashboard.generatedAt,
    needs_attention: dashboard.needsAttention,
    tiles: dashboard.tiles
      // §8: production and staff hold no money capability, so the revenue tile
      // is removed rather than zeroed — a tile reading "₹0 today" is a worse
      // answer than no tile at all.
      .filter((tile) => showRevenue || tile.id !== 'revenue_today')
      .map((tile) => ({
        id: tile.id,
        label: tile.label,
        value: tile.value,
        tone: tile.tone,
        detail: tile.detail,
        also_alerts: tile.alsoAlerts,
        href: tile.href,
      })),

    /** The scan cap, published. See the exception queue's header. */
    truncated: page.total > MAX_SCAN,
    orders_scanned: page.snapshots.length,
  })
}

/**
 * Today's net revenue in paise.
 *
 * **Medusa v2 stores decimal MAJOR units.** Converting here rather than
 * assuming: S1 shipped a defect where a route forwarded that decimal as
 * `price_minor` and every price in the shop rendered as a hundredth of itself —
 * a plausible-looking number, not a crash. `Math.round` after the multiply, so a
 * discount that produced paise is not lost.
 */
async function revenueOf(
  req: AuthenticatedMedusaRequest,
  orderIds: readonly string[],
): Promise<number> {
  if (orderIds.length === 0) return 0

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: 'order',
    filters: { id: [...orderIds] },
    fields: ['id', 'total'],
  })

  return (data as QueriedOrderTotal[]).reduce(
    (sum, order) => sum + Math.round((order.total ?? 0) * MINOR_UNITS_PER_MAJOR),
    0,
  )
}

/**
 * Variants at or below `LOW_STOCK_THRESHOLD`, or `null` if the count could not
 * be obtained.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE PLACE IN THIS EPIC THAT SWALLOWS AN ERROR, AND WHY IT IS ALLOWED TO
 *
 * A failed inventory read must not take the whole dashboard down — the proofing
 * and exception tiles are the ones that matter at 9am and they do not depend on
 * it. But it must not become a `0` either: "low stock: 0" is a well-stocked shop
 * and "we could not reach inventory" is a shop about to oversell, and a tile
 * that renders the second as the first will be believed.
 *
 * So the failure is converted to `null`, which `@tmm/operations` renders as an
 * amber "not available" tile, and the reason is logged. The swallow is safe
 * precisely because the unknown is carried through to the screen rather than
 * flattened on the way.
 * ─────────────────────────────────────────────────────────────────────────────
 */
async function countLowStock(req: AuthenticatedMedusaRequest): Promise<number | null> {
  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: 'inventory_item',
      fields: ['id', 'location_levels.stocked_quantity', 'location_levels.reserved_quantity'],
    })

    return (data as QueriedInventoryItem[]).filter((item) => {
      const available = (item.location_levels ?? []).reduce(
        (sum, level) => sum + (level.stocked_quantity ?? 0) - (level.reserved_quantity ?? 0),
        0,
      )
      return available <= LOW_STOCK_THRESHOLD
    }).length
  } catch (error) {
    console.error(
      `[dashboard] low-stock count unavailable: ${error instanceof Error ? error.message : String(error)}`,
    )
    return null
  }
}
