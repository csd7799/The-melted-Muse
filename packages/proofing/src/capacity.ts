/**
 * E5.10 — `production_capacity` per capability per day, **enforced in the
 * delivery promise** (§21.4).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SENTENCE THAT MAKES THIS TABLE WORTH HAVING
 *
 * §21.4: *the date shown on the product page is the date enforced at checkout.*
 *
 * A capacity table that only the delivery promise reads is a forecast. A
 * capacity table that only production writes is a diary. It becomes a promise
 * exactly when the same rows do both — the promise engine reads them to pick a
 * date, and the transition into `in_production` decrements them
 * (`EFFECTS.CONSUME_PRODUCTION_CAPACITY` in `@tmm/order-lifecycle`). This file
 * is the arithmetic in between.
 *
 * `@tmm/delivery-promise` already encodes the read side's most important rule
 * and it is worth repeating here, because the write side has to preserve it:
 *
 *   **A date with no capacity row has no capacity, not infinite capacity.**
 *   Capacity is planned for the days somebody thought about; the days nobody
 *   thought about are exactly the ones that must not accept work (§38.3).
 *
 * So nothing here creates a row implicitly. `consumeSlot` on an unplanned day
 * refuses, and the refusal is the correct behaviour rather than an inconvenience
 * to route around.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §21.4, §38.3, packages/delivery-promise
 */

import {
  ALL_CAPABILITIES,
  CAPABILITY_OF_ARTEFACT,
  ProofingDataError,
  type ArtefactType,
  type Capability,
  type IsoDate,
} from './types.ts'

export { ALL_CAPABILITIES, CAPABILITIES, CAPABILITY_OF_ARTEFACT } from './types.ts'
export type { Capability } from './types.ts'

/** One row of `production_capacity`. Unique on (date, capability). */
export interface CapacityRow {
  readonly date: IsoDate
  readonly capability: Capability
  readonly slotsTotal: number
  readonly slotsUsed: number
}

/**
 * Every pool a line consumes, not just the one its artefact implies.
 *
 * The candle is the case that makes this necessary. Its label is a
 * `print_vector` artefact, so `CAPABILITY_OF_ARTEFACT` says `print` — but the
 * candle itself is **poured**, and the pour is the scarce thing: the print
 * capability can run a hundred labels in the time it takes to pour and cure
 * twenty candles. A line booked only against `print` would promise dates the
 * workshop cannot keep, which is §21.4's failure in its purest form.
 *
 * `requiresPour` is a property of the product, so it is an input. This function
 * exists to make sure both pools are considered together rather than one being
 * remembered at the call site.
 */
export function capabilitiesForLine(input: {
  readonly artefactType: ArtefactType | null
  readonly requiresPour: boolean
}): readonly Capability[] {
  const pools = new Set<Capability>()

  if (input.artefactType !== null) pools.add(CAPABILITY_OF_ARTEFACT[input.artefactType])
  if (input.requiresPour) pools.add('pour')

  return Object.freeze([...pools].sort())
}

/* ========================================================================== *
 * READING
 * ========================================================================== */

export function assertCapacityRow(row: CapacityRow): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) {
    throw new ProofingDataError(`\`${row.date}\` is not a YYYY-MM-DD date.`)
  }

  if (!ALL_CAPABILITIES.includes(row.capability)) {
    throw new ProofingDataError(
      `\`${row.capability}\` is not a capability. Permitted: ${ALL_CAPABILITIES.join(', ')}.`,
    )
  }

  for (const [label, value] of [
    ['slotsTotal', row.slotsTotal],
    ['slotsUsed', row.slotsUsed],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new ProofingDataError(`${label} must be a non-negative integer, got ${value}.`)
    }
  }

  if (row.slotsUsed > row.slotsTotal) {
    throw new ProofingDataError(
      `${row.date}/${row.capability} has ${row.slotsUsed} slots used against ${row.slotsTotal} ` +
        'total. Over-consumption is not a state to tolerate and report — it means two transitions ' +
        'decremented the same row without serialising, and every date promised from it afterwards ' +
        'is wrong.',
    )
  }
}

export function keyOf(date: IsoDate, capability: Capability): string {
  return `${date}|${capability}`
}

export function indexCapacity(rows: readonly CapacityRow[]): ReadonlyMap<string, CapacityRow> {
  const index = new Map<string, CapacityRow>()

  for (const row of rows) {
    assertCapacityRow(row)
    const key = keyOf(row.date, row.capability)

    if (index.has(key)) {
      throw new ProofingDataError(
        `Two capacity rows for ${key}. The table is unique on (date, capability); two rows means ` +
          'two answers to "how many can we make on Thursday", and the promise engine would use ' +
          'whichever it read first.',
      )
    }

    index.set(key, row)
  }

  return index
}

export function remainingSlots(
  index: ReadonlyMap<string, CapacityRow>,
  date: IsoDate,
  capability: Capability,
): number {
  const row = index.get(keyOf(date, capability))
  // Absent means zero, never unlimited. See the header.
  if (row === undefined) return 0
  return row.slotsTotal - row.slotsUsed
}

/* ========================================================================== *
 * WRITING
 * ========================================================================== */

export const CAPACITY_REFUSAL_CODES = {
  /** No row for that (date, capability). Nobody planned that day. */
  UNPLANNED_DAY: 'capacity_day_not_planned',
  /** The day is planned and full. */
  EXHAUSTED: 'capacity_exhausted',
} as const

export type CapacityRefusalCode =
  (typeof CAPACITY_REFUSAL_CODES)[keyof typeof CAPACITY_REFUSAL_CODES]

export type CapacityDecision =
  | { readonly ok: true; readonly rows: readonly CapacityRow[] }
  | {
      readonly ok: false
      readonly code: CapacityRefusalCode
      readonly capability: Capability
      readonly message: string
    }

/**
 * Book `units` against every pool this line needs, on one date.
 *
 * **All or nothing.** A line that consumes `pour` and `print` and finds pour full
 * must book neither: a half-booked line has consumed print capacity another
 * order could have used, for work that is not going to happen that day. The
 * returned rows are the complete new state of the ones that changed, so a caller
 * that persists a refusal's absence of rows persists nothing.
 *
 * Pure. The database still has to serialise the write — this arithmetic is
 * correct and races anyway if two transitions read the same row and both compute
 * `used + 1`. The migration puts a CHECK constraint on `slots_used <=
 * slots_total` and the service updates conditionally, so the loser of the race
 * fails rather than over-books. This function is what says *what* the update
 * should be.
 */
export function consumeCapacity(input: {
  readonly rows: readonly CapacityRow[]
  readonly date: IsoDate
  readonly capabilities: readonly Capability[]
  readonly units: number
}): CapacityDecision {
  if (!Number.isInteger(input.units) || input.units < 1) {
    throw new ProofingDataError(`units must be a positive integer, got ${input.units}.`)
  }

  const index = indexCapacity(input.rows)
  const updated: CapacityRow[] = []

  for (const capability of input.capabilities) {
    const row = index.get(keyOf(input.date, capability))

    if (row === undefined) {
      return {
        ok: false,
        code: CAPACITY_REFUSAL_CODES.UNPLANNED_DAY,
        capability,
        message:
          `No ${capability} capacity is planned for ${input.date}. An unplanned day has no capacity ` +
          'rather than unlimited capacity (§38.3) — plan the day before booking work into it.',
      }
    }

    if (row.slotsTotal - row.slotsUsed < input.units) {
      return {
        ok: false,
        code: CAPACITY_REFUSAL_CODES.EXHAUSTED,
        capability,
        message:
          `${input.date} has ${row.slotsTotal - row.slotsUsed} of ${row.slotsTotal} ${capability} ` +
          `slots left and this needs ${input.units}. The delivery promise is computed from these ` +
          'rows, so over-booking here is a date already given to a customer that the workshop ' +
          'cannot keep.',
      }
    }

    updated.push({ ...row, slotsUsed: row.slotsUsed + input.units })
  }

  return { ok: true, rows: Object.freeze(updated) }
}

/**
 * Give slots back.
 *
 * Needed by the cancellation paths — C7's late cancellation and C1's
 * non-response cut-off both undo work that was booked. Never goes below zero:
 * a release that would make `slots_used` negative means the same cancellation
 * was processed twice, and the honest response is to refuse rather than to
 * quietly invent capacity that does not exist.
 */
export function releaseCapacity(input: {
  readonly rows: readonly CapacityRow[]
  readonly date: IsoDate
  readonly capabilities: readonly Capability[]
  readonly units: number
}): CapacityDecision {
  if (!Number.isInteger(input.units) || input.units < 1) {
    throw new ProofingDataError(`units must be a positive integer, got ${input.units}.`)
  }

  const index = indexCapacity(input.rows)
  const updated: CapacityRow[] = []

  for (const capability of input.capabilities) {
    const row = index.get(keyOf(input.date, capability))

    if (row === undefined) {
      return {
        ok: false,
        code: CAPACITY_REFUSAL_CODES.UNPLANNED_DAY,
        capability,
        message:
          `No ${capability} capacity row exists for ${input.date}, so there is nothing to release ` +
          'against. Something booked a slot on a day that has since been deleted.',
      }
    }

    if (row.slotsUsed < input.units) {
      return {
        ok: false,
        code: CAPACITY_REFUSAL_CODES.EXHAUSTED,
        capability,
        message:
          `Releasing ${input.units} ${capability} slot(s) on ${input.date} would take usage below ` +
          `zero (currently ${row.slotsUsed}). That is the same release applied twice, and inventing ` +
          'the capacity would put a date in front of a customer that nothing backs.',
      }
    }

    updated.push({ ...row, slotsUsed: row.slotsUsed - input.units })
  }

  return { ok: true, rows: Object.freeze(updated) }
}

/**
 * The first date on or after `from` with room in every pool.
 *
 * Not a substitute for `computeDeliveryPromise` — that one also knows about
 * working days, dispatch cut-offs, transit and festive dates, and it is the only
 * thing that may produce a date shown to a customer. This answers the narrower
 * operational question the production board asks: *"when could we actually start
 * this?"*, which is the number a person needs when they are deciding what to
 * pull forward.
 */
export function firstDateWithCapacity(input: {
  readonly rows: readonly CapacityRow[]
  readonly from: IsoDate
  readonly capabilities: readonly Capability[]
  readonly units: number
  readonly maxDays?: number
}): IsoDate | null {
  const index = indexCapacity(input.rows)
  const horizon = input.maxDays ?? 90
  const start = Date.parse(`${input.from}T00:00:00Z`)

  if (Number.isNaN(start)) {
    throw new ProofingDataError(`\`${input.from}\` is not a YYYY-MM-DD date.`)
  }

  for (let offset = 0; offset <= horizon; offset += 1) {
    const date = new Date(start + offset * 86_400_000).toISOString().slice(0, 10)
    const fits = input.capabilities.every(
      (capability) => remainingSlots(index, date, capability) >= input.units,
    )
    if (fits) return date
  }

  return null
}

/**
 * The rows in the shape `@tmm/delivery-promise` reads.
 *
 * A one-line adapter, and it earns its place by being the *only* one. §21.4's
 * requirement is that the PDP date and the checkout date are the same date;
 * two shapes converted at two call sites is how they stop being. The field names
 * differ because the two packages were written to their own documents — this is
 * where that difference is paid for, once.
 */
export function toDeliveryPromiseSlots(
  rows: readonly CapacityRow[],
): readonly {
  readonly date: IsoDate
  readonly capability: Capability
  readonly slotsTotal: number
  readonly slotsUsed: number
}[] {
  for (const row of rows) assertCapacityRow(row)
  return Object.freeze(rows.map((row) => ({ ...row })))
}
