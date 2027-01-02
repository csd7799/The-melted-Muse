/**
 * The Melted Muse — The Delivery Promise engine (roadmap E6, gap G3, improvement I8)
 *
 * Pincode serviceability × stock state × personalisation lead time × proof
 * turnaround × daily production capacity × courier transit × dispatch cut-off ×
 * festive calendar → **a date** (§12.2).
 *
 * The same function serves the PDP, the cart and checkout. §21.4 requires the
 * date shown on the product page to be the date enforced at checkout; two
 * implementations would drift within a sprint, and the first anyone would hear
 * of it is a customer whose gift arrived after the birthday.
 *
 * Pure: no I/O, no clock, no cache. Caching is the caller's business — §27.4
 * keys it by pincode + lead-time class, and `deliveryCacheKey` below builds that
 * key so two callers cannot key it differently.
 *
 * @see §12.2 A date, not a duration
 * @see §21.4 Capacity gating
 * @see §36.1 Dispatch cut-off
 * @see §38.2 Festive cut-offs
 */

import {
  addDays,
  assertIsoDate,
  isAfter,
  isWorkingDay,
  nextWorkingDay,
} from './calendar.ts'
import {
  DeliveryDataError,
  type Capability,
  type CapacitySlot,
  type DeliveryPromise,
  type DeliveryPromiseInput,
  type FestiveDate,
  type IsoDate,
  type PromiseBasis,
} from './types.ts'

const DEFAULT_MAX_SEARCH_DAYS = 90

function capacityIndex(
  slots: readonly CapacitySlot[],
): Map<string, CapacitySlot> {
  const index = new Map<string, CapacitySlot>()
  for (const slot of slots) index.set(`${slot.date}|${slot.capability}`, slot)
  return index
}

/**
 * Whether a capability can take on one more unit that day.
 *
 * **A date with no capacity row is treated as having no capacity, not infinite
 * capacity.** The opposite default is how a festive week quietly over-promises:
 * capacity is planned for the days someone thought about, and the days nobody
 * thought about are exactly the ones that must not accept work (§38.3).
 */
function hasCapacity(
  index: Map<string, CapacitySlot>,
  date: IsoDate,
  capability: Capability,
): boolean {
  const slot = index.get(`${date}|${capability}`)
  if (slot === undefined) return false
  return slot.slotsUsed < slot.slotsTotal
}

function validate(input: DeliveryPromiseInput): void {
  assertIsoDate(input.placedOn, 'placedOn')
  for (const holiday of input.calendar.holidays) assertIsoDate(holiday, 'holiday')
  for (const slot of input.capacity) assertIsoDate(slot.date, 'capacity date')
  for (const festive of input.festiveDates ?? []) assertIsoDate(festive.date, 'festive date')

  const numbers: readonly [string, number][] = [
    ['placedAtMinutes', input.placedAtMinutes],
    ['dispatchCutoffMinutes', input.dispatchCutoffMinutes],
    ['productionLeadDays', input.productionLeadDays],
    ['proofTurnaroundDays', input.proofTurnaroundDays],
    ['transitDays', input.serviceability.transitDays],
  ]
  for (const [label, value] of numbers) {
    if (!Number.isInteger(value) || value < 0) {
      throw new DeliveryDataError(`${label} must be a non-negative integer, got ${value}.`)
    }
  }
  if (input.productionLeadDays > 0 && input.capability === null) {
    throw new DeliveryDataError(
      'productionLeadDays > 0 requires a capability — production that consumes no capacity pool cannot be scheduled or capacity-gated (§21.4).',
    )
  }
}

export function computeDeliveryPromise(input: DeliveryPromiseInput): DeliveryPromise {
  validate(input)

  if (!input.serviceability.serviceable) {
    return { serviceable: false, reason: 'pincode_not_serviceable' }
  }

  const maxSearchDays = input.maxSearchDays ?? DEFAULT_MAX_SEARCH_DAYS
  const index = capacityIndex(input.capacity)

  /* 1. The dispatch cut-off (§36.1). An order placed after it belongs to
   *    tomorrow — this is the single most common cause of a promise the
   *    workshop cannot keep. */
  let cursor =
    input.placedAtMinutes >= input.dispatchCutoffMinutes
      ? addDays(input.placedOn, 1)
      : input.placedOn

  /* 2. The proof loop, for a personalised line. Calendar days: the customer is
   *    not on our working calendar, and §37.1's clock does not pause at the
   *    weekend. */
  cursor = addDays(cursor, input.proofTurnaroundDays)

  /* 3. Production. Every day must be a working day AND have a free slot in this
   *    capability's pool. */
  let capacityConstrained = false
  let productionEnd = cursor

  if (input.productionLeadDays > 0 && input.capability !== null) {
    const capability = input.capability
    let scheduled = 0
    let day = cursor
    let searched = 0

    while (scheduled < input.productionLeadDays) {
      if (searched > maxSearchDays) {
        return { serviceable: false, reason: 'no_capacity_within_horizon' }
      }
      if (isWorkingDay(day, input.calendar) && hasCapacity(index, day, capability)) {
        scheduled++
        productionEnd = day
      } else if (isWorkingDay(day, input.calendar)) {
        // A working day we could not use is a capacity constraint, not a closure.
        capacityConstrained = true
      }
      day = addDays(day, 1)
      searched++
    }
  } else {
    productionEnd = nextWorkingDay(cursor, input.calendar, maxSearchDays)
  }

  /* 4. Dispatch happens on a working day, on or after the day production ends. */
  const dispatchDate = nextWorkingDay(productionEnd, input.calendar, maxSearchDays)

  /* 5. Transit is in calendar days. This is the OQ7 default and it is still
   *    UNVERIFIED against a live courier: Blue Dart does not work Sundays or
   *    public holidays, so a calendar-day count over-promises on any transit
   *    that spans one. The fix is not to switch to working days — it is to feed
   *    `transitDays` from the courier's own `etd` date, which already carries
   *    that courier's calendar. See docs/archive/OPEN_QUESTIONS.md OQ7. */
  const promisedDate = addDays(dispatchDate, input.serviceability.transitDays)

  /* 6. Does it miss a festive date the customer may be buying for? §38.2 wants
   *    this said plainly, not hidden behind a date that happens to be late. */
  const missed = (input.festiveDates ?? []).find((festive: FestiveDate) =>
    isAfter(promisedDate, festive.date),
  )

  const basis: PromiseBasis = {
    dispatchDate,
    transitDays: input.serviceability.transitDays,
    productionLeadDays: input.productionLeadDays,
    proofTurnaroundDays: input.proofTurnaroundDays,
    capacityConstrained,
    ...(missed === undefined ? {} : { missesFestiveDate: missed }),
  }

  return {
    serviceable: true,
    promisedDate,
    codAvailable: input.serviceability.codAvailable,
    basis,
  }
}

/**
 * §27.4's cache key: pincode + lead-time class, never pincode + product.
 *
 * Keying by product would give a cache entry per product per pincode and a hit
 * rate near zero on the day it matters most. Every product with the same
 * lead-time class and capability produces the same answer, so they share one
 * entry.
 */
export function deliveryCacheKey(input: {
  readonly pincode: string
  readonly leadTimeClass: string
  readonly capability: Capability | null
  readonly personalised: boolean
}): string {
  return [
    input.pincode,
    input.leadTimeClass,
    input.capability ?? 'none',
    input.personalised ? 'p' : 's',
  ].join('|')
}
