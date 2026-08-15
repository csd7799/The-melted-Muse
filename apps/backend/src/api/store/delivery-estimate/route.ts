import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import {
  CAPABILITIES,
  DeliveryDataError,
  deliveryCacheKey,
  leadTimeClass,
  type Capability,
} from '@tmm/delivery-promise'

import {
  deliveryRedisKey,
  readCached,
  writeCached,
} from '../../../lib/delivery-cache'
import { DELIVERY_MODULE } from '../../../modules/delivery'
import type DeliveryModuleService from '../../../modules/delivery/service'

/**
 * `GET /store/delivery-estimate` — roadmap **E6**, gap **G3**.
 *
 * The contract (§43.4, `packages/contracts/openapi.yaml`) has published this
 * endpoint since Sprint 0 and `RATE_LIMITS` has reserved a bucket for it. Until
 * now nothing served it: `@tmm/delivery-promise` was built, pure and covered,
 * and its inputs existed only as `PROVISIONAL` constants inside a storefront
 * file — a six-entry pincode table, an empty capacity array, a hard-coded 14:00.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE STOCK STATE IS WHAT DECIDES WHICH PROMISE THIS IS
 *
 * E6's inputs include "stock state", and it is not a display detail — it selects
 * between two completely different calculations:
 *
 *   **In stock** → `productionLeadDays: 0`, `capability: null`. Nothing is made;
 *   the parcel is packed and dispatched. No capacity pool is consumed, and
 *   handing the engine a capability here would gate packing on the embroidery
 *   calendar.
 *
 *   **Made to order** (or backordered) → the product's lead time and its
 *   capability. Production is scheduled day by day against `production_capacity`,
 *   and a day with no row is closed rather than unlimited (§38.3).
 *
 * Getting this backwards in either direction is a wrong date that looks right.
 *
 * TIME IS STAMPED HERE, SERVER-SIDE
 *
 * The engine takes no clock; it is handed the shop-local date, and the shop's
 * clock is not the customer's. A browser in London computing an Asia/Kolkata
 * cut-off gets yesterday, and §36.1's cut-off is the whole mechanism. `Intl`
 * rather than a +5:30 constant — India does not observe daylight saving, so a
 * constant would work today, and it is the kind of assumption that is invisible
 * until it is wrong.
 *
 * WHY OUR DATA ERRORS ARE 503 AND NOT 422
 *
 * `DeliveryDataError` means a courier table is missing a lane or a setting will
 * not parse. That is our failure, not the caller's, and a 422 would tell the
 * storefront the customer's pincode was invalid — which sends them to correct
 * something that was never wrong, and buries the real fault.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2 A date, not a duration
 * @see §21.4 One implementation for PDP, cart and checkout
 * @see §27.4 Cached by pincode + lead-time class
 */

/** Six digits, first non-zero — the actual shape of an Indian PIN. */
const PINCODE = /^[1-9][0-9]{5}$/u

const SHOP_TIME_ZONE = 'Asia/Kolkata'

/** The response body, exactly `DeliveryEstimate` in the published contract. */
type EstimateBody = {
  serviceable: boolean
  promised_date?: string
  reason?: 'pincode_not_serviceable' | 'no_capacity_within_horizon'
  cod_available?: boolean
  basis?: {
    dispatch_date: string
    transit_days: number
    production_lead_days: number
    proof_turnaround_days: number
    capacity_constrained: boolean
    misses_festive_date?: { date: string; name: string }
  }
}

function shopClock(now: Date): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)

  const part = (type: string): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '00'

  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  }
}

/** The engine's three pools, as a product's metadata may name one. */
function capabilityFrom(raw: unknown): Capability | null {
  const values = Object.values(CAPABILITIES) as string[]
  return typeof raw === 'string' && values.includes(raw) ? (raw as Capability) : null
}

/** The slice of the remote-query result this route reads. Declared, not inferred. */
type QueriedVariant = {
  id: string
  manage_inventory: boolean
  allow_backorder: boolean
  product: { metadata: Record<string, unknown> | null } | null
  inventory_items:
    | {
        required_quantity: number
        inventory: {
          location_levels: { stocked_quantity: number; reserved_quantity: number }[] | null
        } | null
      }[]
    | null
}

/** Available-to-promise across every location, in the engine's own terms. */
function stockedFor(variant: QueriedVariant): number {
  let lowest = Number.POSITIVE_INFINITY

  for (const link of variant.inventory_items ?? []) {
    const levels = link.inventory?.location_levels ?? []
    const available = levels.reduce(
      (sum, level) => sum + (level.stocked_quantity - level.reserved_quantity),
      0,
    )
    lowest = Math.min(lowest, Math.floor(available / Math.max(1, link.required_quantity)))
  }

  return lowest === Number.POSITIVE_INFINITY ? 0 : Math.max(0, lowest)
}

/**
 * What this line costs the workshop.
 *
 * A variant that does not manage inventory is made to order by definition
 * (§21.4 tracks those by daily capacity rather than by unit stock). A variant
 * that manages inventory and has none left is made to order too, if it allows
 * backorder — and if it does not, it cannot be bought at all, which the PDP has
 * already said; the estimate still answers, because "when could it arrive"
 * remains a fair question about a restock and the honest answer is the
 * made-to-order one.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A PERSONALISED LINE IS MADE TO ORDER WHATEVER ITS STOCK SAYS (§21.3)
 *
 * This is the case that looks stocked and is not. The engine's inventory for
 * `amber-oud-candle` counts *blank* candles, and there are forty of them — but
 * nobody can ship one with a name on the label without pouring, curing and
 * labelling it first. Reading the stock level and concluding "packing only"
 * promises a date that skips the entire workshop, and it does so on precisely
 * the lines where the workshop is the constraint.
 *
 * `toAvailability` in the storefront already treats a personalisable product as
 * `madeToOrder` "whatever its stock says", for the same reason and citing the
 * same section. This is that rule applied to the date rather than to the badge.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function productionFor(
  variant: QueriedVariant,
  personalised: boolean,
): {
  productionLeadDays: number
  capability: Capability | null
} {
  const metadata = variant.product?.metadata ?? {}
  const declaredLead = Number(metadata['lead_time_days'] ?? 0)
  const leadDays = Number.isFinite(declaredLead) ? Math.max(0, Math.trunc(declaredLead)) : 0
  const capability = capabilityFrom(metadata['production_capability'])

  const inStock = !personalised && variant.manage_inventory && stockedFor(variant) > 0

  if (inStock) {
    // Packed, not made. No pool consumed.
    return { productionLeadDays: 0, capability: null }
  }

  /*
   * A made-to-order line with a lead time but no declared capability cannot be
   * scheduled: the engine refuses `productionLeadDays > 0` with a null
   * capability, because production that consumes no pool cannot be
   * capacity-gated (§21.4). Rather than let that surface as a 503 on the PDP,
   * the pour pool is assumed and the reason is stated here — every made-to-order
   * line in the catalogue is poured, printed or stitched, and pour is the
   * default trade. A product that is one of the other two and does not say so is
   * a catalogue data gap, and it is one the admin should close rather than one
   * this route should hide.
   */
  if (leadDays > 0 && capability === null) {
    return { productionLeadDays: leadDays, capability: CAPABILITIES.POUR }
  }

  return { productionLeadDays: leadDays, capability }
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const pincode = String(req.query['pincode'] ?? '').trim()
  const variantId = String(req.query['variant_id'] ?? '').trim()

  // §27.2 — the browser validates this too, and that is a convenience. This is
  // where it counts.
  if (!PINCODE.test(pincode)) {
    res.status(422).json({
      code: 'invalid_pincode',
      message: 'Enter a 6-digit pincode, for example 411001.',
    })
    return
  }

  if (variantId.length === 0) {
    res.status(422).json({
      code: 'invalid_variant',
      message: 'A variant_id is required — the date depends on what is being bought.',
    })
    return
  }

  /*
   * Absent, "", "0" and "false" all mean not personalised; anything else means
   * it is. A query parameter's spelling is not something a storefront should
   * have to know, and the contract's `type: boolean` is a description of intent
   * rather than of the wire — every value in `req.query` arrives as a string.
   */
  const raw = req.query['personalised']
  const personalised =
    typeof raw === 'string' && raw !== '' && raw !== '0' && raw !== 'false'

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const delivery: DeliveryModuleService = req.scope.resolve(DELIVERY_MODULE)

  const { data } = await query.graph({
    entity: 'variant',
    fields: [
      'id',
      'manage_inventory',
      'allow_backorder',
      'product.metadata',
      'inventory_items.required_quantity',
      'inventory_items.inventory.location_levels.stocked_quantity',
      'inventory_items.inventory.location_levels.reserved_quantity',
    ],
    filters: { id: variantId },
  })

  const variant = (data as unknown as QueriedVariant[])[0]

  if (variant === undefined) {
    res.status(404).json({
      code: 'variant_not_found',
      message: `No variant with id \`${variantId}\`.`,
    })
    return
  }

  const { productionLeadDays, capability } = productionFor(variant, personalised)
  const clock = shopClock(new Date())

  let cacheKey: string

  try {
    /*
     * The proof allowance is a setting (§37.1), so the key is built from what the
     * calendar currently says rather than from a constant. One read of at most
     * four indexed rows, against a `query.graph` on the variant that has already
     * happened — the cost is noise, and it keeps the key honest: `p3t2` is a
     * class that means what it says, and one that can be reasoned about when
     * somebody is staring at Redis during a festive week.
     */
    const settings = await delivery.settings()
    const proofAllowanceDays = personalised ? settings.proofTurnaroundDays : 0

    /*
     * §27.4's key: pincode + lead-time class + capability, plus the shop-local
     * date. NEVER the variant id — two products with the same lead time and pool
     * produce the same date for the same pincode, and keying by product gives a
     * hit rate near zero on the day it matters most (§38.3).
     */
    cacheKey = deliveryRedisKey(
      deliveryCacheKey({
        pincode,
        leadTimeClass: leadTimeClass({
          productionLeadDays,
          proofTurnaroundDays: proofAllowanceDays,
        }),
        capability,
        personalised,
      }),
      clock.date,
    )
  } catch (error) {
    if (error instanceof DeliveryDataError) {
      console.error(`[delivery-estimate] settings unusable: ${error.message}`)
      res.status(503).json({
        code: 'delivery_data_unavailable',
        message: 'We could not work out a date for this order. Message us and we will confirm one.',
      })
      return
    }
    throw error
  }

  const cached = await readCached<EstimateBody>(cacheKey)
  if (cached !== undefined) {
    res.setHeader('x-tmm-delivery-cache', 'hit')
    res.status(200).json(cached)
    return
  }

  let body: EstimateBody

  try {
    const { promise, proofTurnaroundDays } = await delivery.promiseFor({
      pincode,
      placedOn: clock.date,
      placedAtMinutes: clock.minutes,
      productionLeadDays,
      capability,
      personalised,
    })

    body = promise.serviceable
      ? {
          serviceable: true,
          promised_date: promise.promisedDate,
          cod_available: promise.codAvailable,
          basis: {
            dispatch_date: promise.basis.dispatchDate,
            transit_days: promise.basis.transitDays,
            production_lead_days: promise.basis.productionLeadDays,
            proof_turnaround_days: proofTurnaroundDays,
            capacity_constrained: promise.basis.capacityConstrained,
            ...(promise.basis.missesFestiveDate === undefined
              ? {}
              : {
                  misses_festive_date: {
                    date: promise.basis.missesFestiveDate.date,
                    name: promise.basis.missesFestiveDate.name,
                  },
                }),
          },
        }
      : { serviceable: false, reason: promise.reason }
  } catch (error) {
    if (error instanceof DeliveryDataError) {
      // Ours, not the caller's. See the header note on why this is not a 422.
      console.error(`[delivery-estimate] data error for ${pincode}/${variantId}: ${error.message}`)
      res.status(503).json({
        code: 'delivery_data_unavailable',
        message: 'We could not work out a date for this order. Message us and we will confirm one.',
      })
      return
    }
    throw error
  }

  // Written after the answer is formed and awaited only for its errors — the
  // response does not depend on the cache succeeding.
  await writeCached(cacheKey, body)

  res.setHeader('x-tmm-delivery-cache', 'miss')
  res.status(200).json(body)
}
