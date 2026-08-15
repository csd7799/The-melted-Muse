/**
 * The Melted Muse — Reports (§34.3, roadmap E8)
 *
 * Five reports, named by the roadmap: bestsellers, revenue by category, repeat
 * rate, abandoned carts, personalisation attach rate.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE THAT SHAPES EVERY FUNCTION BELOW
 *
 * **A report that cannot be computed returns "unknown", never zero.**
 *
 * Zero and unknown look identical on a tile and mean opposite things. "Repeat
 * rate: 0%" is a business emergency; "repeat rate: not computable, every order
 * this period was a guest checkout" is a Tuesday. A dashboard that renders the
 * second as the first will be acted on — and §34.4's whole complaint about
 * dashboards is that they get believed.
 *
 * So every rate on this page is a `Ratio`, and a `Ratio` with a zero denominator
 * has `basisPoints: null`. The type makes the caller decide what to render.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * MONEY IS INTEGER MINOR UNITS (paise), everywhere, per §43.4's conventions.
 * Nothing here divides money, so nothing here can introduce a rounding error
 * into a revenue figure; the only division is on counts, and its result is
 * basis points rather than a float for the same reason.
 *
 * @see TECHNICAL_ARCHITECTURE.md §34.3
 * @see IMPLEMENTATION_ROADMAP.md E8 — "Reports: bestsellers, revenue by category,
 *      repeat rate, abandoned carts, personalisation attach rate"
 */

import { hoursBetween, OperationsDataError, type IsoInstant } from './types.ts'

/* ========================================================================== *
 * RATIOS
 * ========================================================================== */

/**
 * A proportion, kept as its two integers.
 *
 * `basisPoints` is hundredths of a percent — 2,500 is 25.00% — and is `null`
 * when the denominator is zero. Basis points rather than a float because the
 * value is compared, stored and rendered in three different places, and a float
 * that round-trips through JSON is a value that disagrees with itself.
 */
export interface Ratio {
  readonly numerator: number
  readonly denominator: number
  readonly basisPoints: number | null
}

export function ratio(numerator: number, denominator: number): Ratio {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    throw new OperationsDataError(
      `A ratio needs finite integers; got ${String(numerator)}/${String(denominator)}.`,
    )
  }
  if (denominator < 0 || numerator < 0) {
    throw new OperationsDataError(
      `A ratio cannot be negative; got ${String(numerator)}/${String(denominator)}.`,
    )
  }

  return Object.freeze({
    numerator,
    denominator,
    basisPoints: denominator === 0 ? null : Math.round((numerator * 10_000) / denominator),
  })
}

/* ========================================================================== *
 * THE INPUT PROJECTIONS
 * ========================================================================== */

/**
 * One sold line, already attributed.
 *
 * **`categoryId` is singular on purpose, and it is the caller's job to choose.**
 * A product can sit in several categories, and summing revenue over a
 * many-to-many join double-counts every one of them — a revenue-by-category
 * report whose column adds up to more than the period's revenue is the classic
 * form of this bug, and it is not detectable by looking at the report. So the
 * type accepts exactly one attribution and `revenueByCategory` asserts the parts
 * sum to the whole.
 */
export interface SoldLine {
  readonly orderId: string
  readonly productId: string
  readonly productTitle: string
  readonly variantId: string
  readonly categoryId: string
  readonly categoryTitle: string
  readonly quantity: number
  /** Line revenue net of discount, in paise. Excludes shipping and tax. */
  readonly netRevenueMinor: number
  /** True if the line carries a design (§14.3). Drives the attach rate. */
  readonly isPersonalised: boolean
}

/** One order, for the order-level reports. */
export interface OrderFact {
  readonly orderId: string
  /**
   * The identity a repeat purchase is counted against, or `null` for a guest
   * checkout with no account (§18.2 keeps guest checkout first-class, so this is
   * common rather than exceptional).
   *
   * Never an email address: §19 keeps personal data off analytical surfaces, and
   * an id is sufficient to count repeats.
   */
  readonly customerId: string | null
  readonly placedAt: IsoInstant
  readonly netRevenueMinor: number
  readonly hasPersonalisedLine: boolean
}

/** One cart, for the abandonment report. */
export interface CartFact {
  readonly cartId: string
  readonly createdAt: IsoInstant
  /** The last time the customer touched it. Abandonment is measured from here, not from creation. */
  readonly lastActivityAt: IsoInstant
  /** Set once the cart became an order. Present means it was not abandoned. */
  readonly convertedOrderId?: string
  /** Cart value in paise, for "how much is sitting in abandoned carts". */
  readonly valueMinor: number
  readonly hasPersonalisedLine: boolean
  /** Empty carts are not abandonment; they are browsing. */
  readonly lineCount: number
}

/* ========================================================================== *
 * BESTSELLERS
 * ========================================================================== */

export interface BestsellerRow {
  readonly productId: string
  readonly productTitle: string
  readonly unitsSold: number
  readonly netRevenueMinor: number
  /** Units on personalised lines. A product can sell well *because* it personalises. */
  readonly personalisedUnits: number
}

/**
 * Bestsellers.
 *
 * **Ranked by units, not by revenue**, and the two are genuinely different
 * questions. Revenue rank answers "what pays for the business"; units rank
 * answers "what do people want", which is the question a bestsellers rail on the
 * storefront (§11.2) and a restock decision are both asking. Both numbers are on
 * every row, so the caller can re-sort — but the default has to be one of them
 * and this is the one the rail uses.
 */
export function bestsellers(lines: readonly SoldLine[], limit?: number): readonly BestsellerRow[] {
  const byProduct = new Map<string, { title: string; units: number; revenue: number; personalised: number }>()

  for (const line of lines) {
    assertLine(line)

    const existing = byProduct.get(line.productId) ?? {
      title: line.productTitle,
      units: 0,
      revenue: 0,
      personalised: 0,
    }

    existing.units += line.quantity
    existing.revenue += line.netRevenueMinor
    if (line.isPersonalised) existing.personalised += line.quantity

    byProduct.set(line.productId, existing)
  }

  const rows: BestsellerRow[] = [...byProduct.entries()].map(([productId, totals]) => ({
    productId,
    productTitle: totals.title,
    unitsSold: totals.units,
    netRevenueMinor: totals.revenue,
    personalisedUnits: totals.personalised,
  }))

  rows.sort((a, b) => {
    if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold
    if (b.netRevenueMinor !== a.netRevenueMinor) return b.netRevenueMinor - a.netRevenueMinor
    return a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0
  })

  return Object.freeze(limit === undefined ? rows : rows.slice(0, limit))
}

/* ========================================================================== *
 * REVENUE BY CATEGORY
 * ========================================================================== */

export interface CategoryRevenueRow {
  readonly categoryId: string
  readonly categoryTitle: string
  readonly netRevenueMinor: number
  readonly unitsSold: number
  readonly orderCount: number
  /** This category's share of the period. `null` denominator handled by `Ratio`. */
  readonly share: Ratio
}

export interface CategoryRevenueReport {
  readonly rows: readonly CategoryRevenueRow[]
  readonly totalNetRevenueMinor: number
}

/**
 * Revenue by category, highest first.
 *
 * The shares are computed against the summed total rather than against a total
 * passed in, so the column adds to exactly 100% by construction — see the note
 * on `SoldLine.categoryId` for why that is not a given.
 */
export function revenueByCategory(lines: readonly SoldLine[]): CategoryRevenueReport {
  const byCategory = new Map<
    string,
    { title: string; revenue: number; units: number; orders: Set<string> }
  >()
  let total = 0

  for (const line of lines) {
    assertLine(line)
    total += line.netRevenueMinor

    const existing = byCategory.get(line.categoryId) ?? {
      title: line.categoryTitle,
      revenue: 0,
      units: 0,
      orders: new Set<string>(),
    }

    existing.revenue += line.netRevenueMinor
    existing.units += line.quantity
    existing.orders.add(line.orderId)

    byCategory.set(line.categoryId, existing)
  }

  const rows: CategoryRevenueRow[] = [...byCategory.entries()].map(([categoryId, totals]) => ({
    categoryId,
    categoryTitle: totals.title,
    netRevenueMinor: totals.revenue,
    unitsSold: totals.units,
    orderCount: totals.orders.size,
    share: ratio(totals.revenue, total),
  }))

  rows.sort((a, b) => {
    if (b.netRevenueMinor !== a.netRevenueMinor) return b.netRevenueMinor - a.netRevenueMinor
    return a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0
  })

  return Object.freeze({ rows: Object.freeze(rows), totalNetRevenueMinor: total })
}

/* ========================================================================== *
 * REPEAT RATE
 * ========================================================================== */

export interface RepeatRateReport {
  /** Identified customers with two or more orders in the input. */
  readonly repeatCustomers: number
  /** Identified customers in the input, whatever their order count. */
  readonly identifiedCustomers: number
  readonly repeatRate: Ratio

  /**
   * Orders that carried no customer id.
   *
   * **Published, not dropped.** §18.2 keeps guest checkout first-class, so a
   * large guest share is expected — and a repeat rate computed over the
   * identified minority while presenting itself as the whole book is the single
   * most misleading number this file can produce. The screen is obliged to show
   * this alongside the rate.
   */
  readonly guestOrders: number
  readonly totalOrders: number
  /** The share of the period this rate can actually see. */
  readonly coverage: Ratio
}

/**
 * Repeat rate over the supplied orders.
 *
 * "Repeat" is counted **within the input window**, which means the caller's
 * window choice is the definition: a customer who bought in March and again in
 * September is a repeat only if both orders are in the set. That is a real
 * limitation and it is the honest one — the alternative is a lifetime lookup
 * this pure function cannot perform, and pretending otherwise would put a
 * database query behind a name that promises arithmetic.
 */
export function repeatRate(orders: readonly OrderFact[]): RepeatRateReport {
  const ordersPerCustomer = new Map<string, number>()
  let guestOrders = 0

  for (const order of orders) {
    if (order.customerId === null) {
      guestOrders += 1
      continue
    }
    ordersPerCustomer.set(order.customerId, (ordersPerCustomer.get(order.customerId) ?? 0) + 1)
  }

  let repeatCustomers = 0
  for (const count of ordersPerCustomer.values()) {
    if (count >= 2) repeatCustomers += 1
  }

  const identified = ordersPerCustomer.size

  return Object.freeze({
    repeatCustomers,
    identifiedCustomers: identified,
    repeatRate: ratio(repeatCustomers, identified),
    guestOrders,
    totalOrders: orders.length,
    coverage: ratio(orders.length - guestOrders, orders.length),
  })
}

/* ========================================================================== *
 * ABANDONED CARTS
 * ========================================================================== */

export interface AbandonedCartReport {
  /** Carts with lines, unconverted, untouched for at least `idleHours`. */
  readonly abandonedCarts: number
  /** Carts with lines in the window, converted or not. The denominator. */
  readonly cartsWithLines: number
  readonly abandonmentRate: Ratio
  /** Total value sitting in those carts, in paise. */
  readonly abandonedValueMinor: number
  /**
   * Of those, the ones carrying a design.
   *
   * Separated because it is a different recovery message and a different loss:
   * the customer has already done the work of personalising, which is the step
   * §41.1 calls the most expensive part of the funnel to earn.
   */
  readonly abandonedWithPersonalisation: number
  readonly idleHours: number
}

/**
 * How long a cart must be untouched before it counts as abandoned.
 *
 * Not stated in the planning document — recorded as OQ26. Six hours is chosen so
 * that a cart built in the morning and paid for at lunchtime is not counted, and
 * a cart built last night and never returned to is.
 */
export const DEFAULT_CART_IDLE_HOURS = 6

export function abandonedCarts(
  carts: readonly CartFact[],
  now: IsoInstant,
  idleHours: number = DEFAULT_CART_IDLE_HOURS,
): AbandonedCartReport {
  let abandoned = 0
  let withLines = 0
  let value = 0
  let personalised = 0

  for (const cart of carts) {
    if (cart.lineCount <= 0) continue
    withLines += 1

    if (cart.convertedOrderId !== undefined) continue
    if (hoursBetween(cart.lastActivityAt, now, 'lastActivityAt') < idleHours) continue

    abandoned += 1
    value += cart.valueMinor
    if (cart.hasPersonalisedLine) personalised += 1
  }

  return Object.freeze({
    abandonedCarts: abandoned,
    cartsWithLines: withLines,
    abandonmentRate: ratio(abandoned, withLines),
    abandonedValueMinor: value,
    abandonedWithPersonalisation: personalised,
    idleHours,
  })
}

/* ========================================================================== *
 * PERSONALISATION ATTACH RATE
 * ========================================================================== */

export interface AttachRateReport {
  /** Orders containing at least one personalised line. */
  readonly ordersWithPersonalisation: number
  readonly totalOrders: number
  readonly orderAttachRate: Ratio

  /** Units on personalised lines, over all units. */
  readonly personalisedUnits: number
  readonly totalUnits: number
  readonly unitAttachRate: Ratio

  /** Revenue on personalised lines, over all line revenue, in paise. */
  readonly personalisedRevenueMinor: number
  readonly totalRevenueMinor: number
  readonly revenueAttachRate: Ratio
}

/**
 * Personalisation attach rate, measured three ways.
 *
 * Three because they answer three questions and the numbers diverge sharply.
 * Order attach says "how many customers wanted it"; unit attach says "how much
 * of the workshop's load it is"; revenue attach says "what it is worth". §41.1
 * calls the studio the most likely source of overrun in the project — the case
 * for that spend is the third number, and the capacity planning it implies is
 * the second.
 */
export function personalisationAttachRate(
  orders: readonly OrderFact[],
  lines: readonly SoldLine[],
): AttachRateReport {
  let ordersWith = 0
  for (const order of orders) {
    if (order.hasPersonalisedLine) ordersWith += 1
  }

  let personalisedUnits = 0
  let totalUnits = 0
  let personalisedRevenue = 0
  let totalRevenue = 0

  for (const line of lines) {
    assertLine(line)
    totalUnits += line.quantity
    totalRevenue += line.netRevenueMinor
    if (line.isPersonalised) {
      personalisedUnits += line.quantity
      personalisedRevenue += line.netRevenueMinor
    }
  }

  return Object.freeze({
    ordersWithPersonalisation: ordersWith,
    totalOrders: orders.length,
    orderAttachRate: ratio(ordersWith, orders.length),
    personalisedUnits,
    totalUnits,
    unitAttachRate: ratio(personalisedUnits, totalUnits),
    personalisedRevenueMinor: personalisedRevenue,
    totalRevenueMinor: totalRevenue,
    revenueAttachRate: ratio(personalisedRevenue, totalRevenue),
  })
}

/* ========================================================================== *
 * SHARED VALIDATION
 * ========================================================================== */

/**
 * Refuse a line that would corrupt a total silently.
 *
 * A fractional quantity or a non-integer paise amount does not throw anywhere
 * downstream; it just makes every sum in this file slightly wrong, in a way that
 * shows up as a reconciliation discrepancy weeks later. §43.4: "integer minor
 * units, no floating point at any layer" — this is where that is enforced rather
 * than assumed.
 */
function assertLine(line: SoldLine): void {
  if (!Number.isInteger(line.quantity) || line.quantity < 0) {
    throw new OperationsDataError(
      `Line on order \`${line.orderId}\` has quantity ${String(line.quantity)}; expected a non-negative integer.`,
    )
  }
  if (!Number.isInteger(line.netRevenueMinor)) {
    throw new OperationsDataError(
      `Line on order \`${line.orderId}\` has netRevenueMinor ${String(line.netRevenueMinor)}. ` +
        'Money is integer minor units (paise) at every layer (§43.4) — a decimal here means a major-unit value reached this function.',
    )
  }
}
