/**
 * The Melted Muse — The founder dashboard (§34.4, roadmap E8)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §34.4: "NOBODY WATCHES A DASHBOARD AT 11PM"
 *
 * TECHNICAL_ARCHITECTURE.md §13 repeats it as a rule about notifications:
 * operational signals are "alerting, not display". That sentence decides the
 * shape of this file, and it is worth being explicit about what it rules out.
 *
 * It rules out a dashboard that is the *only* place a problem appears. If the
 * single copy of "four proofs are breached" lives on a screen, then the system's
 * failure detection is a person remembering to open a tab — which works until
 * the week it matters, because that is the week they are packing boxes.
 *
 * So every tile below carries `alsoAlerts`, and the ones that do are the ones a
 * worker is expected to push to a phone (§31.3). The dashboard's job is then the
 * honest one: **the morning briefing**. It says what today looks like and what
 * is already wrong. It is not the safety net, and it does not pretend to be.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * This file computes no facts of its own. It takes the summaries the other
 * modules produce and decides what a person should see first — which is a
 * presentation rule, and therefore exactly the kind of thing that ends up
 * duplicated across three components if it is not written down once.
 *
 * @see TECHNICAL_ARCHITECTURE.md §13, §34.3–§34.4
 * @see Website Planning Document v6.0 §31.3 (operational alerts), §21.4 (low stock)
 */

import type { Severity } from './exceptions.ts'
import type { ProofQueueSummary } from './proof-queue.ts'
import type { Ratio } from './reports.ts'
import { type IsoInstant } from './types.ts'

/* ========================================================================== *
 * TILES
 * ========================================================================== */

/**
 * How a tile should read.
 *
 * `urgent` is reserved for "a customer has been let down or will be today".
 * Everything that is merely large is `attention`. The distinction only survives
 * if it is applied sparingly — a dashboard where four tiles are red is a
 * dashboard with no red tiles.
 */
export const TILE_TONES = {
  OK: 'ok',
  ATTENTION: 'attention',
  URGENT: 'urgent',
} as const

export type TileTone = (typeof TILE_TONES)[keyof typeof TILE_TONES]

export interface DashboardTile {
  readonly id: string
  readonly label: string

  /**
   * `null` when the number could not be computed at all.
   *
   * The same rule `reports.ts` states about rates, applied to counts: zero and
   * unknown look identical on a tile and mean opposite things. "Low stock: 0" is
   * a well-stocked shop; "low stock: we could not reach the inventory service"
   * is a shop about to oversell. A tile that renders the second as the first
   * will be believed, and §34.4's whole complaint about dashboards is that they
   * get believed.
   */
  readonly value: number | null

  readonly tone: TileTone

  /** One line under the number. Empty when the number speaks for itself. */
  readonly detail: string

  /**
   * True when this signal also has an alerting path (§31.3) and is therefore not
   * relying on somebody looking at this screen.
   *
   * Rendered as a small mark on the tile. A tile that is `false` here is one the
   * owner has to check by hand, and knowing which those are is the point.
   */
  readonly alsoAlerts: boolean

  /** Where the tile goes when clicked. A count nobody can drill into is trivia. */
  readonly href: string
}

/* ========================================================================== *
 * INPUT
 * ========================================================================== */

export interface DashboardInput {
  /** The instant the briefing describes. Supplied, never read. */
  readonly now: IsoInstant

  readonly proofQueue: ProofQueueSummary

  /** From `summariseExceptions`. */
  readonly exceptions: { readonly [K in Severity]: number } & { readonly total: number }

  /** Orders in `ready_to_pack` or `packed` — today's despatch work. */
  readonly toDespatch: number

  /**
   * Variants at or below their reorder point (§21.4), or `null` when the count
   * could not be obtained.
   *
   * Nullable rather than defaulted to zero for the reason given on
   * `DashboardTile.value`: a stock figure that silently reads "all fine" when
   * the inventory read failed is the one that lets a festive week oversell.
   */
  readonly lowStockVariants: number | null

  /** Orders placed today, and their net revenue in paise. */
  readonly today: { readonly orders: number; readonly netRevenueMinor: number }

  /** Personalisation attach rate for the trailing period, for context rather than for action. */
  readonly attachRate: Ratio

  /**
   * Outbox rows still pending, by topic (I4 / OQ11).
   *
   * On the dashboard because a queued effect that nothing drains is the one
   * failure that is invisible from every other screen: the order looks correct,
   * the audit log says the refund was owed, and no money moved.
   */
  readonly pendingEffects: Readonly<Record<string, number>>
}

export interface Dashboard {
  readonly generatedAt: IsoInstant
  readonly tiles: readonly DashboardTile[]
  /** True if any tile is `urgent`. What the navigation badge reads. */
  readonly needsAttention: boolean
}

/* ========================================================================== *
 * COMPOSITION
 * ========================================================================== */

function sumValues(counts: Readonly<Record<string, number>>): number {
  let total = 0
  for (const value of Object.values(counts)) total += value
  return total
}

/**
 * Build the morning briefing.
 *
 * Tile order is fixed and is itself the decision: **work we owe, then work that
 * is late, then work leaving today, then stock, then money.** Money is last on
 * purpose. It is the number everyone looks at first and the one that requires no
 * action — putting it at the top costs the top-left cell of the screen, which is
 * the most valuable space on it, on a figure that will be the same in an hour.
 */
export function buildDashboard(input: DashboardInput): Dashboard {
  const pendingEffects = sumValues(input.pendingEffects)

  const tiles: DashboardTile[] = [
    {
      id: 'proofs_owed',
      label: 'Proofs to send',
      value: input.proofQueue.awaitingUs,
      tone:
        input.proofQueue.breached > 0
          ? TILE_TONES.URGENT
          : input.proofQueue.awaitingUs > 0
            ? TILE_TONES.ATTENTION
            : TILE_TONES.OK,
      detail:
        input.proofQueue.breached > 0
          ? `${String(input.proofQueue.breached)} past the response SLA`
          : input.proofQueue.dueSoon > 0
            ? `${String(input.proofQueue.dueSoon)} due soon`
            : '',
      alsoAlerts: true,
      href: '/proofing',
    },
    {
      id: 'proofs_awaiting_customer',
      label: 'Awaiting customer',
      value: input.proofQueue.awaitingCustomer,
      tone: input.proofQueue.chasesOverdue > 0 ? TILE_TONES.ATTENTION : TILE_TONES.OK,
      detail:
        input.proofQueue.chasesOverdue > 0
          ? `${String(input.proofQueue.chasesOverdue)} with a chase overdue`
          : '',
      // Chases are sent by the outbox on a schedule, not by a person seeing this.
      alsoAlerts: true,
      href: '/proofing',
    },
    {
      id: 'exceptions',
      label: 'Exceptions',
      value: input.exceptions.total,
      tone:
        input.exceptions.critical > 0
          ? TILE_TONES.URGENT
          : input.exceptions.high > 0
            ? TILE_TONES.ATTENTION
            : TILE_TONES.OK,
      detail:
        input.exceptions.critical > 0
          ? `${String(input.exceptions.critical)} critical`
          : input.exceptions.high > 0
            ? `${String(input.exceptions.high)} high`
            : '',
      alsoAlerts: true,
      href: '/exceptions',
    },
    {
      id: 'to_despatch',
      label: 'To despatch',
      value: input.toDespatch,
      tone: input.toDespatch > 0 ? TILE_TONES.ATTENTION : TILE_TONES.OK,
      detail: 'Ready to pack or packed',
      // Missing a despatch cut-off is caught by the exception queue's stall
      // rules, which do alert; the raw count is a work list, not a signal.
      alsoAlerts: false,
      href: '/order-lifecycle?state=ready_to_pack',
    },
    {
      id: 'pending_effects',
      label: 'Queued effects',
      value: pendingEffects,
      // Any non-zero backlog here is worth a look, but it is only *urgent* when
      // it is large: the dispatcher runs on a tick, so a handful of rows between
      // ticks is the system working, not failing.
      tone:
        pendingEffects >= PENDING_EFFECTS_URGENT_AT
          ? TILE_TONES.URGENT
          : pendingEffects > 0
            ? TILE_TONES.ATTENTION
            : TILE_TONES.OK,
      detail: describePendingEffects(input.pendingEffects),
      alsoAlerts: false,
      href: '/exceptions',
    },
    {
      id: 'low_stock',
      label: 'Low stock',
      value: input.lowStockVariants,
      tone:
        input.lowStockVariants === null
          ? TILE_TONES.ATTENTION
          : input.lowStockVariants > 0
            ? TILE_TONES.ATTENTION
            : TILE_TONES.OK,
      detail:
        input.lowStockVariants === null
          ? 'Not available — the inventory read failed'
          : 'Variants at or below reorder point',
      // Amber rather than quiet when unknown: a stock number that could not be
      // read is not the same as a stock number that is fine, and the tile must
      // not let the two look alike.
      alsoAlerts: true,
      href: '/order-lifecycle',
    },
    {
      id: 'orders_today',
      label: 'Orders today',
      value: input.today.orders,
      tone: TILE_TONES.OK,
      detail:
        input.attachRate.basisPoints === null
          ? 'No attach rate yet'
          : `${formatBasisPoints(input.attachRate.basisPoints)} personalised`,
      alsoAlerts: false,
      href: '/order-lifecycle',
    },
    {
      id: 'revenue_today',
      label: 'Net revenue today',
      value: input.today.netRevenueMinor,
      tone: TILE_TONES.OK,
      detail: 'Paise, net of discount',
      alsoAlerts: false,
      href: '/reports',
    },
  ]

  return Object.freeze({
    generatedAt: input.now,
    tiles: Object.freeze(tiles),
    needsAttention: tiles.some((tile) => tile.tone === TILE_TONES.URGENT),
  })
}

/**
 * Where a pending-effect backlog stops being a tick and starts being a stall.
 *
 * Not in the planning document — OQ26. Twenty is well above the handful a normal
 * dispatcher interval leaves behind and well below the volume a festive day
 * produces, so it fires on a stuck dispatcher rather than on a busy one.
 */
export const PENDING_EFFECTS_URGENT_AT = 20

function describePendingEffects(counts: Readonly<Record<string, number>>): string {
  const busiest = [...Object.entries(counts)].sort((a, b) => b[1] - a[1])[0]
  return busiest === undefined ? '' : `Mostly ${busiest[0]}`
}

/**
 * Basis points as a percentage string, for a tile subtitle.
 *
 * Integer arithmetic on the way in, formatting on the way out — the value is
 * never stored or compared as the float this produces.
 */
export function formatBasisPoints(basisPoints: number): string {
  const whole = Math.round(basisPoints / 100)
  return `${String(whole)}%`
}
