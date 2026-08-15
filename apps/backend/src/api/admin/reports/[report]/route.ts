import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, MedusaError } from '@medusajs/framework/utils'
import {
  abandonedCarts,
  bestsellers,
  personalisationAttachRate,
  repeatRate,
  revenueByCategory,
  type CartFact,
  type OrderFact,
  type SoldLine,
} from '@tmm/operations'
import { CAPABILITIES } from '@tmm/rbac'

import { maySeeRevenue, requireCapability } from '../../../../lib/admin-guard'

/**
 * `GET /admin/reports/:report` — §34.3's reports (roadmap E8).
 *
 * Five of them, named by the roadmap: `bestsellers`, `revenue-by-category`,
 * `repeat-rate`, `abandoned-carts`, `personalisation-attach-rate`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ARITHMETIC IS NOT HERE
 *
 * Every number below is computed by `@tmm/operations`, which is pure and tested
 * without a database. This route's entire job is to turn rows into the
 * projections that package accepts and to hand back what it returns.
 *
 * That split is worth more here than anywhere else in the epic, because a report
 * is the one thing nobody can eyeball for correctness. A revenue-by-category
 * column that sums past 100% because a product sat in two categories looks
 * exactly like one that does not; a repeat rate computed over the identified
 * minority while presenting itself as the whole book looks like a number. The
 * assertions that catch both live in `packages/operations/src/reports.test.ts`
 * and run in CI with no services attached.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §8 AND MONEY. `manager` and `owner` hold the money capabilities; `staff` and
 * `production` do not. Rather than refusing the whole surface, the two reports
 * that are *entirely* money are refused and the ones that are partly money have
 * their money fields withheld — the same posture the dashboard takes, and for
 * the same reason: a person allowed to see what sold should not be blocked
 * because the same table also has a revenue column.
 *
 * @see packages/operations/src/reports.ts
 */

/**
 * How far back a report looks when the caller does not say.
 *
 * Thirty days rather than "all time": every rate in `@tmm/operations` is defined
 * *within its window* — a customer who bought in March and again in September is
 * a repeat only if both orders are in the set — so an unbounded default would
 * quietly make the window "since launch" and the number would drift upward
 * forever with no input changing.
 */
const DEFAULT_WINDOW_DAYS = 30
const MAX_WINDOW_DAYS = 365
const MS_PER_DAY = 86_400_000
const MINOR_UNITS_PER_MAJOR = 100

const REPORTS = [
  'bestsellers',
  'revenue-by-category',
  'repeat-rate',
  'abandoned-carts',
  'personalisation-attach-rate',
] as const

type ReportName = (typeof REPORTS)[number]

/** Reports whose entire content is money. Withholding a field would leave nothing. */
const MONEY_ONLY_REPORTS: readonly ReportName[] = ['revenue-by-category']

type QueriedOrder = {
  id: string
  created_at: string | Date | null
  customer_id: string | null
  total: number | null
  items:
    | {
        id: string
        title: string | null
        quantity: number | null
        total: number | null
        variant_id: string | null
        product_id: string | null
        metadata: Record<string, unknown> | null
        product: {
          id: string | null
          title: string | null
          categories: { id: string; name: string }[] | null
        } | null
      }[]
    | null
}

type QueriedCart = {
  id: string
  created_at: string | Date | null
  updated_at: string | Date | null
  completed_at: string | Date | null
  total: number | null
  items: { id: string; metadata: Record<string, unknown> | null }[] | null
}

/**
 * The key a cart or order line carries when it is personalised.
 *
 * E4.7 attaches a design to a line; until that lands, this reads the metadata
 * key the studio writes. A line with no design is not personalised, which is the
 * correct answer both before and after — so the attach rate is honest today and
 * stays honest when the column arrives.
 */
const DESIGN_METADATA_KEY = 'design_id'

function isPersonalised(metadata: Record<string, unknown> | null | undefined): boolean {
  const value = metadata?.[DESIGN_METADATA_KEY]
  return typeof value === 'string' && value.length > 0
}

function asIso(value: string | Date | null | undefined): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return new Date(0).toISOString()
}

function toMinor(major: number | null | undefined): number {
  // Medusa v2 stores decimal MAJOR units. See the S1 defect note in
  // src/api/store/product-page/[handle]/route.ts — this is the same conversion.
  return Math.round((major ?? 0) * MINOR_UNITS_PER_MAJOR)
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const name = req.params['report']

  if (name === undefined || !REPORTS.includes(name as ReportName)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Unknown report \`${String(name)}\`. Available: ${REPORTS.join(', ')}.`,
    )
  }

  const report = name as ReportName

  const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
  if (actor === null) return

  const showMoney = maySeeRevenue(actor.role)

  if (!showMoney && MONEY_ONLY_REPORTS.includes(report)) {
    // §8: `staff` and `production` hold no money capability. Refused rather than
    // returned empty — an empty revenue table reads as "we sold nothing".
    res.status(403).json({
      code: 'capability_not_granted',
      message: `\`${report}\` is entirely revenue, and §8 grants revenue to \`owner\` and \`manager\` only.`,
      request_id: req.requestId,
    })
    return
  }

  const days = windowDays(req.query['days'])
  const since = new Date(Date.now() - days * MS_PER_DAY)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const body =
    report === 'abandoned-carts'
      ? await abandonedCartsReport(query, since, showMoney)
      : await orderReport(query, since, report, showMoney, req.query['limit'])

  res.json({
    report,
    window_days: days,
    since: since.toISOString(),
    generated_at: new Date().toISOString(),
    /** Whether money was withheld from this response, said out loud (§8). */
    money_withheld: !showMoney,
    ...body,
  })
}

function windowDays(raw: unknown): number {
  if (raw === undefined) return DEFAULT_WINDOW_DAYS

  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`days` must be a positive integer.')
  }

  return Math.min(value, MAX_WINDOW_DAYS)
}

/* ========================================================================== *
 * THE FOUR ORDER-BASED REPORTS
 * ========================================================================== */

type Query = { graph: (input: Record<string, unknown>) => Promise<{ data: unknown[] }> }

async function orderReport(
  query: Query,
  since: Date,
  report: ReportName,
  showMoney: boolean,
  limitParam: unknown,
): Promise<Record<string, unknown>> {
  const { data } = await query.graph({
    entity: 'order',
    filters: { created_at: { $gte: since } },
    fields: [
      'id',
      'created_at',
      'customer_id',
      'total',
      'items.id',
      'items.title',
      'items.quantity',
      'items.total',
      'items.variant_id',
      'items.product_id',
      'items.metadata',
      'items.product.id',
      'items.product.title',
      'items.product.categories.id',
      'items.product.categories.name',
    ],
  })

  const orders = data as QueriedOrder[]

  const facts: OrderFact[] = orders.map((order) => ({
    orderId: order.id,
    customerId: order.customer_id,
    placedAt: asIso(order.created_at),
    netRevenueMinor: toMinor(order.total),
    hasPersonalisedLine: (order.items ?? []).some((item) => isPersonalised(item.metadata)),
  }))

  const lines: SoldLine[] = orders.flatMap((order) =>
    (order.items ?? []).map((item) => {
      /* ONE category per line, and the first one wins.
       *
       * A product can sit in several categories, and summing revenue over a
       * many-to-many join double-counts every one of them — a column that adds
       * to more than the period's revenue, which is undetectable by looking at
       * it. `@tmm/operations` accepts exactly one attribution for that reason;
       * this is where the choice is made, and it is made visibly rather than by
       * a join fanning out. */
      const category = item.product?.categories?.[0]

      return {
        orderId: order.id,
        productId: item.product_id ?? item.product?.id ?? item.id,
        productTitle: item.product?.title ?? item.title ?? 'Untitled',
        variantId: item.variant_id ?? item.id,
        categoryId: category?.id ?? 'uncategorised',
        categoryTitle: category?.name ?? 'Uncategorised',
        quantity: item.quantity ?? 0,
        netRevenueMinor: toMinor(item.total),
        isPersonalised: isPersonalised(item.metadata),
      }
    }),
  )

  switch (report) {
    case 'bestsellers': {
      const limit = Number(limitParam)
      const rows = bestsellers(lines, Number.isInteger(limit) && limit > 0 ? limit : 20)

      return {
        rows: rows.map((row) => ({
          product_id: row.productId,
          product_title: row.productTitle,
          units_sold: row.unitsSold,
          personalised_units: row.personalisedUnits,
          // §8 again: what sold is operational, what it earned is money.
          ...(showMoney ? { net_revenue_minor: row.netRevenueMinor } : {}),
        })),
      }
    }

    case 'revenue-by-category': {
      const result = revenueByCategory(lines)

      return {
        total_net_revenue_minor: result.totalNetRevenueMinor,
        rows: result.rows.map((row) => ({
          category_id: row.categoryId,
          category_title: row.categoryTitle,
          net_revenue_minor: row.netRevenueMinor,
          units_sold: row.unitsSold,
          order_count: row.orderCount,
          share_basis_points: row.share.basisPoints,
        })),
      }
    }

    case 'repeat-rate': {
      const result = repeatRate(facts)

      return {
        repeat_customers: result.repeatCustomers,
        identified_customers: result.identifiedCustomers,
        repeat_rate_basis_points: result.repeatRate.basisPoints,
        /* Published, not dropped. §18.2 keeps guest checkout first-class, so a
         * large guest share is expected — and a rate over the identified
         * minority presented as the whole book is the most misleading number
         * this endpoint can return. The screen is obliged to show it. */
        guest_orders: result.guestOrders,
        total_orders: result.totalOrders,
        coverage_basis_points: result.coverage.basisPoints,
      }
    }

    case 'personalisation-attach-rate': {
      const result = personalisationAttachRate(facts, lines)

      return {
        orders_with_personalisation: result.ordersWithPersonalisation,
        total_orders: result.totalOrders,
        order_attach_rate_basis_points: result.orderAttachRate.basisPoints,
        personalised_units: result.personalisedUnits,
        total_units: result.totalUnits,
        unit_attach_rate_basis_points: result.unitAttachRate.basisPoints,
        ...(showMoney
          ? {
              personalised_revenue_minor: result.personalisedRevenueMinor,
              total_revenue_minor: result.totalRevenueMinor,
              revenue_attach_rate_basis_points: result.revenueAttachRate.basisPoints,
            }
          : {}),
      }
    }

    default:
      // `abandoned-carts` is handled by its own function; every other member of
      // the union is covered above. Reachable only if a report is added to the
      // list and not to this switch.
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Report \`${report}\` is listed but not implemented.`,
      )
  }
}

/* ========================================================================== *
 * ABANDONED CARTS
 * ========================================================================== */

async function abandonedCartsReport(
  query: Query,
  since: Date,
  showMoney: boolean,
): Promise<Record<string, unknown>> {
  const { data } = await query.graph({
    entity: 'cart',
    filters: { created_at: { $gte: since } },
    fields: ['id', 'created_at', 'updated_at', 'completed_at', 'total', 'items.id', 'items.metadata'],
  })

  const carts: CartFact[] = (data as QueriedCart[]).map((cart) => ({
    cartId: cart.id,
    createdAt: asIso(cart.created_at),
    /* Abandonment is measured from the last touch, not from creation — a cart
     * built this morning and paid for at lunchtime is not abandoned. `updated_at`
     * is the closest thing the engine records to "last touched". */
    lastActivityAt: asIso(cart.updated_at ?? cart.created_at),
    ...(cart.completed_at === null || cart.completed_at === undefined
      ? {}
      : { convertedOrderId: cart.id }),
    valueMinor: toMinor(cart.total),
    hasPersonalisedLine: (cart.items ?? []).some((item) => isPersonalised(item.metadata)),
    lineCount: (cart.items ?? []).length,
  }))

  const result = abandonedCarts(carts, new Date().toISOString())

  return {
    abandoned_carts: result.abandonedCarts,
    carts_with_lines: result.cartsWithLines,
    abandonment_rate_basis_points: result.abandonmentRate.basisPoints,
    abandoned_with_personalisation: result.abandonedWithPersonalisation,
    idle_hours: result.idleHours,
    ...(showMoney ? { abandoned_value_minor: result.abandonedValueMinor } : {}),
  }
}
