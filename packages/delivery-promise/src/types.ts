/**
 * The Melted Muse — Delivery Promise types (roadmap E6, gap G3)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A MODULE AND NOT A HELPER FUNCTION
 *
 * §27.1 lists nine components and this is not one of them — yet §12.2, §18.2,
 * §21.4, §36.1 and §38.2 all depend on it. Roadmap gap G3 names it "a real
 * service with real caching. Unowned." Improvement I8 gives it the same coverage
 * class as pricing, because it is the mechanism behind the document's #1
 * conversion barrier (§16.1, "deadline risk") and its #1 seasonal failure mode
 * (§38.3).
 *
 * It answers one question: **on what date will this arrive?**
 *
 * §12.2 is explicit that the customer sees a date, not a duration. "Ships in
 * 3–5 days" is not a promise anyone can plan a birthday around.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * TIME IS AN INPUT, NEVER READ.
 * No `Date.now()`, no `new Date()` without arguments, no timezone library. The
 * caller passes the shop-local date and time (Asia/Kolkata) it wants the promise
 * computed against. A function that reads the clock cannot be tested against a
 * Diwali cut-off, and §38.3 says the festive window is exactly where this
 * breaks.
 *
 * @see §12.2, §21.4, §27.4, §36.1, §38.2
 */

/** `YYYY-MM-DD`, shop-local (Asia/Kolkata). Sorts lexicographically, which is half of why it is a string. */
export type IsoDate = string

/** Production capabilities that consume daily capacity (§21.4). */
export const CAPABILITIES = {
  POUR: 'pour',
  EMBROIDERY: 'embroidery',
  PRINT: 'print',
} as const

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES]

/** The delivery promise's first input: can the courier even reach this pincode? */
export interface Serviceability {
  readonly serviceable: boolean
  /** Courier transit days from dispatch to doorstep. */
  readonly transitDays: number
  readonly codAvailable: boolean
}

/**
 * Working days and closures.
 *
 * `weeklyOffDays` uses `Date.prototype.getUTCDay()` numbering — 0 is Sunday.
 * The studio's own closures and public holidays go in `holidays`.
 */
export interface WorkingCalendar {
  readonly weeklyOffDays: readonly number[]
  readonly holidays: readonly IsoDate[]
}

/** One row of `production_capacity` (§21.4). */
export interface CapacitySlot {
  readonly date: IsoDate
  readonly capability: Capability
  readonly slotsTotal: number
  readonly slotsUsed: number
}

/**
 * A festive date the promise is measured against (§38.2).
 *
 * This is **not** a closure — it is the date a customer is buying *for*. If the
 * promise lands after it, the storefront must say so plainly rather than show a
 * date that quietly misses Diwali.
 */
export interface FestiveDate {
  readonly date: IsoDate
  readonly name: string
}

export interface DeliveryPromiseInput {
  /** Shop-local date the request is being made on. */
  readonly placedOn: IsoDate
  /** Minutes past shop-local midnight. 14:30 is 870. */
  readonly placedAtMinutes: number
  /** Daily dispatch cut-off, minutes past midnight (§36.1). Orders after it start tomorrow. */
  readonly dispatchCutoffMinutes: number

  readonly serviceability: Serviceability
  readonly calendar: WorkingCalendar

  /** Working days of production. `0` for a stocked item that only needs packing. */
  readonly productionLeadDays: number
  /**
   * Calendar days allowed for the customer to respond to a proof, for a
   * personalised line. Calendar, not working, days — customers reply at
   * weekends, and §37.1's SLA clock does not stop on a Sunday.
   */
  readonly proofTurnaroundDays: number

  /** Which daily capacity pool this consumes. `null` for a stocked item. */
  readonly capability: Capability | null
  readonly capacity: readonly CapacitySlot[]

  readonly festiveDates?: readonly FestiveDate[]
  /** How far forward to search before giving up. Default 90. */
  readonly maxSearchDays?: number
}

/** Why the date is the date. Shown to staff, and invaluable when a customer disputes it. */
export interface PromiseBasis {
  readonly dispatchDate: IsoDate
  readonly transitDays: number
  readonly productionLeadDays: number
  readonly proofTurnaroundDays: number
  /** True if production had to wait for a free capacity slot — the §38.3 festive signal. */
  readonly capacityConstrained: boolean
  /** Set when the promise lands after a festive date the customer may be buying for. */
  readonly missesFestiveDate?: FestiveDate
}

export type DeliveryPromise =
  | {
      readonly serviceable: true
      /** A date, not a duration (§12.2). */
      readonly promisedDate: IsoDate
      readonly codAvailable: boolean
      readonly basis: PromiseBasis
    }
  | {
      readonly serviceable: false
      readonly reason: 'pincode_not_serviceable' | 'no_capacity_within_horizon'
    }

/** Thrown on malformed input — a bad date, a negative lead time. Our data, our bug. */
export class DeliveryDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeliveryDataError'
  }
}
