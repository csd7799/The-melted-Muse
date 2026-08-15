import type { Context } from '@medusajs/framework/types'
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from '@medusajs/framework/utils'
import {
  CAPABILITIES,
  DeliveryDataError,
  addDays,
  computeDeliveryPromise,
  type Capability,
  type CapacitySlot,
  type DeliveryPromise,
  type FestiveDate,
  type IsoDate,
  type Serviceability,
  type WorkingCalendar,
} from '@tmm/delivery-promise'

import { CourierTransit } from './models/courier-transit'
import { DeliveryCutoff } from './models/delivery-cutoff'
import { DeliverySetting } from './models/delivery-setting'
import { PincodeServiceability } from './models/pincode-serviceability'
import { ProductionCapacity } from './models/production-capacity'

/**
 * The delivery module's persistence, and the one place the promise's inputs are
 * assembled. **It holds no delivery rules.**
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE IS AND IS NOT
 *
 * Whether an order placed at 14:01 belongs to tomorrow, how a proof allowance
 * interacts with a Sunday, what happens when a capability's pool is full — every
 * one of those is decided by `@tmm/delivery-promise`, which is pure and
 * exhaustively tested (I8 puts it in the same coverage class as pricing). This
 * service reads rows, shapes them into that package's input type, and calls it.
 *
 * That is the same arrangement `CatalogueModuleService` has with `@tmm/catalogue`
 * and for the same reason: §21.4 requires the date on the product page to be the
 * date enforced at checkout, and the only structural guarantee of that is that
 * there is one implementation. A second one added here — "just a small
 * adjustment for festive weeks" — drifts within a sprint, and the first anyone
 * hears of it is a customer whose gift arrived after the birthday.
 *
 * THE ONLY DECISION MADE HERE IS HOW WIDE A WINDOW TO READ
 *
 * The engine wants every capacity row and calendar fact it might need. Reading
 * the whole table would work and would get slower every month; reading too
 * narrow a window would make the engine give up inside a horizon that is
 * actually planned. So the window is `maxSearchDays` plus a margin, taken from
 * the same setting the engine is handed.
 *
 * TIME IS AN INPUT HERE TOO
 *
 * `promiseFor` takes `placedOn` and `placedAtMinutes` rather than reading a
 * clock, exactly as the package does. The caller — the store route — stamps the
 * shop-local time. A service that read the clock could not be tested against a
 * Diwali cut-off, and §38.3 says the festive window is where this breaks.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2, §21.4, §27.4, §36.1, §38.2
 * @see IMPLEMENTATION_ROADMAP.md E6
 */

/** The four rows `delivery_setting` may hold, mirroring the migration's `CHECK`. */
const SETTING_KEYS = {
  WEEKLY_OFF_DAYS: 'weekly_off_days',
  DEFAULT_DISPATCH_CUTOFF_MINUTES: 'default_dispatch_cutoff_minutes',
  DEFAULT_PROOF_TURNAROUND_DAYS: 'default_proof_turnaround_days',
  MAX_SEARCH_DAYS: 'max_search_days',
} as const

/**
 * Used only when the settings table is empty — a fresh database before the seed
 * has run.
 *
 * These are NOT a fallback for a malformed row. A row that exists and cannot be
 * parsed throws, because a cut-off that silently reverts to 14:00 because
 * somebody typed `"1400"` into the wrong field is wrong for a week before anyone
 * notices, and every promise made in that week is wrong with it.
 */
const SETTING_DEFAULTS = {
  /** `[0]`, not `[0, 6]`: the studio works Saturdays. A Western week adds a day to every promise. */
  weeklyOffDays: [0] as readonly number[],
  /** §36.1, 14:00 shop-local. */
  dispatchCutoffMinutes: 14 * 60,
  /** §37.1's allowance, in CALENDAR days — customers reply at weekends. */
  proofTurnaroundDays: 2,
  maxSearchDays: 90,
} as const

/**
 * How much further than the search horizon to read.
 *
 * The engine walks forward from the dispatch date, which is itself after the
 * proof allowance and any weekend — so the last capacity row it may ask about
 * sits beyond `placedOn + maxSearchDays`. Reading short would make the engine
 * report `no_capacity_within_horizon` for a day that is planned and free, which
 * is the one wrong answer that looks like a correct one.
 */
const WINDOW_MARGIN_DAYS = 30

export interface PromiseRequest {
  readonly pincode: string
  /** Shop-local (Asia/Kolkata) date the request is made on. Stamped by the caller. */
  readonly placedOn: IsoDate
  /** Minutes past shop-local midnight. */
  readonly placedAtMinutes: number
  /** Working days of production. `0` for a stocked line that only needs packing. */
  readonly productionLeadDays: number
  /** Which daily pool this consumes. `null` for a stocked line. */
  readonly capability: Capability | null
  /**
   * Whether the line carries a design. `true` adds the proof-turnaround
   * allowance — the customer has to approve something before the workshop can
   * start (§14.5), and §37.1's clock for that does not pause at the weekend.
   */
  readonly personalised: boolean
}

/** What `promiseFor` resolved, alongside the promise itself. Useful in logs and in the admin. */
export interface PromiseResolution {
  readonly promise: DeliveryPromise
  readonly proofTurnaroundDays: number
  /** The last date the capacity calendar is planned to, or `null` if it is empty. */
  readonly capacityPlannedTo: IsoDate | null
}

type SettingRow = { key: string; value: string }

class DeliveryModuleService extends MedusaService({
  PincodeServiceability,
  CourierTransit,
  ProductionCapacity,
  DeliveryCutoff,
  DeliverySetting,
}) {
  /**
   * Resolve a pincode to the engine's first input.
   *
   * Returns an explicit `serviceable: false` for both "we know we cannot reach
   * it" and "no row" — the customer sees the same message, and inventing a
   * transit time for an unknown pincode would be a date a customer plans a
   * birthday around, produced by a fallback.
   *
   * A pincode we *can* reach but have no transit row for is a data error, not an
   * unserviceable pincode. It throws, because reporting it as unserviceable
   * would hide a broken courier table behind a message that reads like a
   * courier limitation, and nobody would ever look.
   */
  async serviceabilityFor(pincode: string): Promise<Serviceability> {
    const [row] = await this.listPincodeServiceabilities({ pincode })

    if (row === undefined || !row.serviceable) {
      return { serviceable: false, transitDays: 0, codAvailable: false }
    }

    const lanes = await this.listCourierTransits({
      courier_code: row.courier_code,
      zone: row.zone,
    })

    if (lanes.length === 0) {
      throw new DeliveryDataError(
        `No courier_transit row for courier "${row.courier_code}" zone "${row.zone}", but pincode ${pincode} is marked serviceable. Our data, not the customer's — fix the transit table rather than un-marking the pincode.`,
      )
    }

    // The fastest service level available for the lane. `air` beats `surface`
    // where both are configured, and the promise is made from the one the parcel
    // will actually travel on.
    const fastest = lanes.reduce((best, lane) => (lane.days < best.days ? lane : best))

    return {
      serviceable: true,
      transitDays: fastest.days,
      codAvailable: row.cod_available,
    }
  }

  /**
   * The one call the store route makes. Reads every input, then delegates.
   *
   * Four reads, all of them indexed and all of them narrow: one pincode, one
   * lane, one capacity window, one calendar window. They are issued together
   * because none depends on another's result — the alternative is four
   * round-trips on the highest-traffic interaction on the PDP.
   */
  async promiseFor(request: PromiseRequest): Promise<PromiseResolution> {
    const settings = await this.settings()

    const proofTurnaroundDays = request.personalised ? settings.proofTurnaroundDays : 0
    const windowEnd = addDays(request.placedOn, settings.maxSearchDays + WINDOW_MARGIN_DAYS)

    const [serviceability, capacity, calendarRows] = await Promise.all([
      this.serviceabilityFor(request.pincode),
      this.capacityBetween(request.placedOn, windowEnd, request.capability),
      this.calendarBetween(request.placedOn, windowEnd),
    ])

    const holidays = calendarRows
      .filter((row) => row.kind === 'closure')
      .map((row) => row.date)

    const festiveDates: FestiveDate[] = calendarRows
      .filter((row) => row.kind === 'festive')
      .map((row) => ({ date: row.date, name: row.label }))

    const calendar: WorkingCalendar = {
      weeklyOffDays: settings.weeklyOffDays,
      holidays,
    }

    /*
     * §36.1's cut-off, with the day's override if there is one.
     *
     * The override is looked up on `placedOn` rather than on the dispatch date,
     * and that is the right day: the cut-off decides whether TODAY's van still
     * takes this order. A cut-off attached to a future dispatch date would be
     * answering a question nobody asked.
     */
    const override = calendarRows.find(
      (row) => row.kind === 'cutoff_override' && row.date === request.placedOn,
    )
    const dispatchCutoffMinutes =
      override?.dispatch_cutoff_minutes ?? settings.dispatchCutoffMinutes

    const promise = computeDeliveryPromise({
      placedOn: request.placedOn,
      placedAtMinutes: request.placedAtMinutes,
      dispatchCutoffMinutes,
      serviceability,
      calendar,
      productionLeadDays: request.productionLeadDays,
      proofTurnaroundDays,
      capability: request.capability,
      capacity,
      festiveDates,
      maxSearchDays: settings.maxSearchDays,
    })

    return {
      promise,
      proofTurnaroundDays,
      capacityPlannedTo: capacity.reduce<IsoDate | null>(
        (latest, slot) => (latest === null || slot.date > latest ? slot.date : latest),
        null,
      ),
    }
  }

  /**
   * The capacity rows the engine may consult, as its own `CapacitySlot` type.
   *
   * A `null` capability returns nothing rather than everything: a stocked line
   * consumes no pool, so handing it rows would be handing it data it must
   * ignore, and the day that changes it would silently start gating packing on
   * the embroidery calendar.
   */
  async capacityBetween(
    from: IsoDate,
    to: IsoDate,
    capability: Capability | null,
  ): Promise<readonly CapacitySlot[]> {
    if (capability === null) return []

    const rows = await this.listProductionCapacities({
      capability,
      date: { $gte: from, $lte: to },
    })

    return rows.map((row) => ({
      date: row.date,
      // The column's `CHECK` and `CAPABILITIES` are the same three values; the
      // cast is the one place that correspondence is asserted rather than
      // inferred, and the migration is what makes it true.
      capability: row.capability as Capability,
      slotsTotal: row.slots_total,
      slotsUsed: row.slots_used,
    }))
  }

  /** Every calendar fact in the window: closures, cut-off overrides, festive dates. */
  async calendarBetween(
    from: IsoDate,
    to: IsoDate,
  ): Promise<
    readonly {
      date: IsoDate
      kind: string
      label: string
      dispatch_cutoff_minutes: number | null
    }[]
  > {
    const rows = await this.listDeliveryCutoffs({ date: { $gte: from, $lte: to } })

    return rows.map((row) => ({
      date: row.date,
      kind: row.kind,
      label: row.label,
      dispatch_cutoff_minutes: row.dispatch_cutoff_minutes,
    }))
  }

  /**
   * The four settings, parsed and validated.
   *
   * An absent row takes the default above; a present row that will not parse
   * **throws**. The asymmetry is the whole point — see `SETTING_DEFAULTS`.
   */
  async settings(): Promise<{
    readonly weeklyOffDays: readonly number[]
    readonly dispatchCutoffMinutes: number
    readonly proofTurnaroundDays: number
    readonly maxSearchDays: number
  }> {
    const rows = (await this.listDeliverySettings({})) as SettingRow[]
    const byKey = new Map(rows.map((row) => [row.key, row.value]))

    return {
      weeklyOffDays: readDayList(
        byKey.get(SETTING_KEYS.WEEKLY_OFF_DAYS),
        SETTING_KEYS.WEEKLY_OFF_DAYS,
        SETTING_DEFAULTS.weeklyOffDays,
      ),
      dispatchCutoffMinutes: readInteger(
        byKey.get(SETTING_KEYS.DEFAULT_DISPATCH_CUTOFF_MINUTES),
        SETTING_KEYS.DEFAULT_DISPATCH_CUTOFF_MINUTES,
        SETTING_DEFAULTS.dispatchCutoffMinutes,
        { min: 0, max: 1439 },
      ),
      proofTurnaroundDays: readInteger(
        byKey.get(SETTING_KEYS.DEFAULT_PROOF_TURNAROUND_DAYS),
        SETTING_KEYS.DEFAULT_PROOF_TURNAROUND_DAYS,
        SETTING_DEFAULTS.proofTurnaroundDays,
        { min: 0, max: 30 },
      ),
      maxSearchDays: readInteger(
        byKey.get(SETTING_KEYS.MAX_SEARCH_DAYS),
        SETTING_KEYS.MAX_SEARCH_DAYS,
        SETTING_DEFAULTS.maxSearchDays,
        { min: 1, max: 365 },
      ),
    }
  }

  /* ====================================================================== *
   * THE WRITE SIDE OF §21.4 — roadmap E5.10
   *
   * This module's `index.ts` promised exactly this: "the rows live here and E5's
   * pipeline will decrement them through this module's service when the
   * transition to `in_production` lands (§21.4)". These two methods are that
   * crossing — a service call, not a foreign key, so §4.2's boundary holds.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * WHY THIS IS RAW SQL AND NOT `consumeCapacity` FROM `@tmm/proofing`
   *
   * It is *both*. `consumeCapacity` decides what the new numbers should be and is
   * exhaustively tested — all-or-nothing across pools, an unplanned day refused
   * rather than created, a release that would go below zero refused because that
   * is one cancellation processed twice.
   *
   * What a pure function cannot do is make the update atomic. Its arithmetic is
   * correct and races anyway: two transitions into `in_production` both read
   * `slots_used = 19` against a total of 20 and both write 20, and the workshop
   * has twenty-one candles to pour. So the statement below re-checks the
   * condition **in the WHERE clause**, and the row count is the answer. The
   * `CHECK` on the table is the third layer, and the one that holds even against
   * a script.
   *
   * The package is therefore still the rule and this is still the mechanism —
   * `capabilitiesForLine` in particular is what a caller must use to work out
   * that a candle consumes `pour` as well as `print`, which is the mistake this
   * whole table exists to prevent.
   * ─────────────────────────────────────────────────────────────────────────── */

  /**
   * Book one unit against every named pool on a date, atomically.
   *
   * All or nothing across the pools: a line that needs `pour` and `print` and
   * finds pour full must book neither, or it has consumed print capacity another
   * order could have used for work that is not happening that day. The statement
   * updates every row in one go and asserts it touched them all — a partial
   * result raises, and the caller's transaction unwinds.
   *
   * Returns the pool that refused, so the caller can say *which* one is full.
   * §38.3's festive week is exactly when "no capacity" without a pool name sends
   * somebody looking at the wrong calendar.
   */
  @InjectTransactionManager()
  async consumeCapacity(
    input: {
      date: IsoDate
      capabilities: readonly Capability[]
      units: number
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<
    | { readonly ok: true }
    | {
        readonly ok: false
        readonly code: 'capacity_exhausted' | 'capacity_day_not_planned'
        readonly capability: Capability
      }
  > {
    if (input.capabilities.length === 0) return { ok: true }

    if (!Number.isInteger(input.units) || input.units < 1) {
      throw new DeliveryDataError(
        `Capacity is booked in whole units and at least one; got ${input.units}.`,
      )
    }

    const manager = rawManager(sharedContext)

    const updated = await manager.execute(
      `
      UPDATE "production_capacity" SET
        "slots_used" = "slots_used" + ?,
        "updated_at" = now()
      WHERE "date" = ?
        AND "capability" = ANY(?)
        AND "deleted_at" IS NULL
        AND "slots_total" - "slots_used" >= ?
      RETURNING "capability";
      `,
      [input.units, input.date, [...input.capabilities], input.units],
    )

    if (updated.length === input.capabilities.length) return { ok: true }

    /* Some pool did not take it. Which one, and why, are different answers —
     * "nobody planned that day" and "that day is full" send a person to
     * different screens — so the refused pool is looked up rather than guessed. */
    const booked = new Set(updated.map((row) => String(row['capability'])))
    const refused = input.capabilities.find((capability) => !booked.has(capability))

    // Unreachable: the row count differed, so at least one is missing. Narrowed
    // for `noUncheckedIndexedAccess` rather than asserted with `!`.
    if (refused === undefined) return { ok: true }

    const [existing] = await manager.execute(
      `SELECT 1 FROM "production_capacity"
       WHERE "date" = ? AND "capability" = ? AND "deleted_at" IS NULL;`,
      [input.date, refused],
    )

    /* Nothing was committed by the partial UPDATE above — this method is always
     * called inside the transition's transaction, and returning a refusal makes
     * the caller roll it back. That ordering is load-bearing: a half-booked line
     * is worse than a refused one. */
    return {
      ok: false,
      code: existing === undefined ? 'capacity_day_not_planned' : 'capacity_exhausted',
      capability: refused,
    }
  }

  /**
   * Give slots back — a cancellation (C7), or C1's non-response cut-off.
   *
   * Refuses to take usage below zero rather than clamping. A release that would
   * do so is the same cancellation processed twice, and inventing the capacity
   * would put a date in front of a customer that nothing backs. `@tmm/proofing`'s
   * `releaseCapacity` says the same thing about the same case.
   */
  @InjectTransactionManager()
  async releaseCapacity(
    input: {
      date: IsoDate
      capabilities: readonly Capability[]
      units: number
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{ readonly ok: boolean; readonly released: number }> {
    if (input.capabilities.length === 0) return { ok: true, released: 0 }

    if (!Number.isInteger(input.units) || input.units < 1) {
      throw new DeliveryDataError(
        `Capacity is released in whole units and at least one; got ${input.units}.`,
      )
    }

    const updated = await rawManager(sharedContext).execute(
      `
      UPDATE "production_capacity" SET
        "slots_used" = "slots_used" - ?,
        "updated_at" = now()
      WHERE "date" = ?
        AND "capability" = ANY(?)
        AND "deleted_at" IS NULL
        AND "slots_used" >= ?
      RETURNING "capability";
      `,
      [input.units, input.date, [...input.capabilities], input.units],
    )

    return { ok: updated.length === input.capabilities.length, released: updated.length }
  }

}

/**
 * The transaction manager threaded through `sharedContext`, for the two
 * statements that must be conditional updates rather than read-then-write.
 *
 * `@InjectTransactionManager` **joins** an existing transaction when the caller
 * has already opened one and starts a fresh one otherwise — which is what these
 * two need. Both are called from the transition path, where the capacity change
 * has to commit or roll back with the state change; a manager that always opened
 * its own would commit the booking independently, and a failed transition would
 * leave a slot consumed for work that never started.
 *
 * The cast is the same one `ComplianceModuleService` documents: Medusa types
 * `sharedContext.transactionManager` loosely, and raw SQL is the only way to get
 * the condition into the WHERE clause.
 */
function rawManager(sharedContext: Context): {
  execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
} {
  return sharedContext.transactionManager as unknown as {
    execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
  }
}

/**
 * A JSON number that must be a whole number in range.
 *
 * Bounds are stated rather than assumed: minutes past midnight cannot be 1500,
 * and a `maxSearchDays` of 100000 turns one estimate into a walk over three
 * hundred years of dates.
 */
function readInteger(
  raw: string | undefined,
  key: string,
  fallback: number,
  bounds: { min: number; max: number },
): number {
  if (raw === undefined) return fallback

  const value = Number(raw)
  if (!Number.isInteger(value) || value < bounds.min || value > bounds.max) {
    throw new DeliveryDataError(
      `delivery_setting "${key}" must be an integer between ${String(bounds.min)} and ${String(bounds.max)}; found ${JSON.stringify(raw)}. Refusing rather than falling back — a setting that silently reverts is wrong for a week before anyone notices.`,
    )
  }
  return value
}

/** `weekly_off_days`: an array of `getUTCDay()` numbers, 0 (Sunday) to 6. */
function readDayList(
  raw: string | undefined,
  key: string,
  fallback: readonly number[],
): readonly number[] {
  if (raw === undefined) return fallback

  const value: unknown = safeParse(raw, key)

  if (
    !Array.isArray(value) ||
    !value.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
  ) {
    throw new DeliveryDataError(
      `delivery_setting "${key}" must be an array of weekday numbers 0–6 (0 = Sunday); found ${JSON.stringify(raw)}.`,
    )
  }

  // Seven off days is a studio that never works, and the engine would spend
  // `maxSearchDays` discovering that before reporting "no capacity" — an answer
  // that points at the capacity table rather than at the calendar that caused it.
  if (value.length >= 7) {
    throw new DeliveryDataError(
      `delivery_setting "${key}" marks every weekday as an off day. Nothing could ever be dispatched.`,
    )
  }

  return value as readonly number[]
}

function safeParse(raw: string, key: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    throw new DeliveryDataError(`delivery_setting "${key}" is not valid JSON: ${raw}`)
  }
}

export default DeliveryModuleService
export { CAPABILITIES, SETTING_KEYS }
