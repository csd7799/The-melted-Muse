/**
 * Rate selection — and the one rule that makes it different from "pick the
 * cheapest".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PROMISED DATE OUTRANKS THE FREIGHT COST, ALWAYS
 *
 * §12.2 has the store show a customer **a date**, and §16.1 names deadline risk
 * as the number one conversion barrier on a gifting site. `@tmm/delivery-promise`
 * has already computed and displayed that date, and the customer has paid partly
 * because of it.
 *
 * So a courier that is ₹18 cheaper and one day slower is not a saving; it is a
 * broken promise costing ₹18. {@link chooseRate} filters on the promise first and
 * optimises cost only within what remains — and if nothing can hit the promise it
 * says so explicitly rather than silently booking the fastest available and
 * letting the customer find out from the tracking page.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * VOLUMETRIC WEIGHT IS NOT AN EDGE CASE HERE. Couriers bill the greater of actual
 * and volumetric weight, and a gift hamper is a large, light box — precisely the
 * shape where the two diverge. Quoting on actual weight means every hamper is
 * under-quoted, which shows up as a margin leak nobody can locate because each
 * individual order looks fine.
 */

import { ShippingInputError, type CourierRate, type Dimensions, type Grams } from './types.ts'

/**
 * The divisor Indian couriers use for surface and air volumetric weight.
 *
 * 5000 is the near-universal domestic figure: `L × B × H (cm) / 5000` kilograms.
 * It is a constant here rather than per-courier configuration because every
 * provider the port will front uses it; the day one does not, it becomes a field
 * on `CourierRate` and this constant becomes its default.
 */
export const VOLUMETRIC_DIVISOR = 5_000

/**
 * What the courier will actually bill for.
 *
 * Rounded **up** to the next 50 g slab, because that is how couriers bill: a
 * 505 g parcel is charged as 550 g. Rounding down or not at all produces a quote
 * that is always slightly too low, on every order.
 */
export const WEIGHT_SLAB_GRAMS = 50

export function volumetricWeightGrams(dimensions: Dimensions): Grams {
  for (const [name, value] of Object.entries(dimensions)) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new ShippingInputError(
        `\`${name}\` must be a positive number of centimetres; received ${String(value)}. ` +
          'A missing dimension silently becomes a zero-volume parcel and under-quotes every hamper.',
      )
    }
  }

  return (
    (dimensions.length_cm * dimensions.breadth_cm * dimensions.height_cm * 1_000) /
    VOLUMETRIC_DIVISOR
  )
}

export function billableWeightGrams(actual: Grams, dimensions: Dimensions): Grams {
  if (!Number.isFinite(actual) || actual <= 0) {
    throw new ShippingInputError(`Actual weight must be positive; received ${String(actual)}.`)
  }

  const greater = Math.max(actual, volumetricWeightGrams(dimensions))
  return Math.ceil(greater / WEIGHT_SLAB_GRAMS) * WEIGHT_SLAB_GRAMS
}

/* ── Selection ────────────────────────────────────────────────────────────── */

export type RateRequirement = {
  /**
   * Days available between pickup and the promised delivery date. Computed by
   * `@tmm/delivery-promise` and passed in — this package holds no calendar.
   */
  readonly days_available: number
  readonly requires_cod: boolean
  /**
   * Drop a courier whose performance score is below this. `null` disables the
   * filter. Rated couriers only — an unrated courier is new, not bad.
   */
  readonly min_rating: number | null
}

export type RateSelection =
  | { readonly chosen: CourierRate; readonly compromised: false }
  | {
      /**
       * Nothing could hit the promised date. The fastest option is returned so the
       * order can still ship, **and the flag says the promise is now at risk** —
       * §36.1's exception queue exists for exactly this, and a caller that ignores
       * the flag has chosen to.
       */
      readonly chosen: CourierRate
      readonly compromised: true
      readonly shortfall_days: number
    }
  | { readonly chosen: null; readonly compromised: false; readonly reason: string }

/**
 * Pick a courier.
 *
 * Deterministic: cheapest first, then higher rating, then name. Two runs of the
 * same quote list book the same courier, which matters when a booking is retried
 * after a provider timeout — an idempotent retry that picks a different courier
 * has produced two shipments.
 */
export function chooseRate(
  rates: readonly CourierRate[],
  requirement: RateRequirement,
): RateSelection {
  const eligible = rates
    .filter((rate) => !requirement.requires_cod || rate.supports_cod)
    .filter(
      (rate) =>
        requirement.min_rating === null ||
        rate.rating === null ||
        rate.rating >= requirement.min_rating,
    )

  if (eligible.length === 0) {
    return {
      chosen: null,
      compromised: false,
      reason: requirement.requires_cod
        ? 'No courier on this pincode supports COD. §20.1 makes COD an order property with rules; ' +
          'this is one of them, and it must be refused at checkout rather than at booking.'
        : 'No courier meets the minimum performance rating for this pincode.',
    }
  }

  const byPreference = [...eligible].sort(
    (a, b) =>
      a.freight_minor - b.freight_minor ||
      (b.rating ?? 0) - (a.rating ?? 0) ||
      a.courier_name.localeCompare(b.courier_name),
  )

  const onTime = byPreference.filter((rate) => rate.estimated_days <= requirement.days_available)
  const cheapestOnTime = onTime[0]
  if (cheapestOnTime !== undefined) {
    return { chosen: cheapestOnTime, compromised: false }
  }

  // Nothing makes it. Take the fastest — not the cheapest — and flag it.
  const fastest = [...eligible].sort(
    (a, b) =>
      a.estimated_days - b.estimated_days ||
      a.freight_minor - b.freight_minor ||
      a.courier_name.localeCompare(b.courier_name),
  )[0] as CourierRate

  return {
    chosen: fastest,
    compromised: true,
    shortfall_days: fastest.estimated_days - requirement.days_available,
  }
}
