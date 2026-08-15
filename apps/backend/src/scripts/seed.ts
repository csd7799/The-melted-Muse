/**
 * E0.9 — the seeded local environment
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS IS FOR
 *
 * `IMPLEMENTATION_ROADMAP.md` E0.9: *"Environments (§31.1): **local seeded**,
 * preview, staging with sandbox Razorpay + Shiprocket; production skeleton."*
 * This is the first of those four, and the only one that can be built without
 * the accounts E0.13 provisions.
 *
 * It was also an outstanding promise: `e0-10-sandbox-order.ts` already told the
 * reader to "seed the database first" and named a script that did not exist.
 *
 *   npx medusa exec ./src/scripts/seed.ts
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO PROPERTIES THAT MATTER MORE THAN THE DATA
 *
 * **1. It is idempotent.** Every step looks before it writes and reports
 * `created` or `reused`. A seed you are afraid to run twice is a seed nobody
 * runs, and the environment drifts until "works on my machine" is a real
 * sentence. Run it as often as you like.
 *
 * **2. The products it creates pass the §7.1 publish gate.** All five mandatory
 * shots, correct aspect ratios, above the resolution floor, alt text on every
 * one — checked here by calling `evaluatePublishGate` from `@tmm/catalogue`, the
 * same function the gate itself uses. Seeding a product that could not legally
 * be published would make the local environment a place where the gate is
 * invisible, which is where gates go to be forgotten.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * No payment provider, no fulfilment provider, no shipping option. Razorpay and
 * Shiprocket are E0.13 account work, and a fake provider seeded here would let
 * a checkout appear to work locally in a way it cannot work anywhere else —
 * which is the specific failure §31.1's "environments match" rule exists to
 * prevent. Checkout is E7; it is honest for it to be unavailable until then.
 *
 * @see IMPLEMENTATION_ROADMAP.md E0.9, E2
 * @see packages/catalogue — the publish gate and the §21.2 tag vocabulary
 */

import type { ExecArgs } from '@medusajs/framework/types'
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from '@medusajs/framework/utils'
import {
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from '@medusajs/medusa/core-flows'
import {
  MANDATORY_SHOTS,
  MIN_SHORT_EDGE_PX,
  SHOT_TYPES,
  TAG_DIMENSIONS,
  evaluatePublishGate,
  isKnownTag,
  type ProductShot as CatalogueShot,
  type Tag,
} from '@tmm/catalogue'

import { CATALOGUE_MODULE } from '../modules/catalogue'
import type CatalogueModuleService from '../modules/catalogue/service'
import { DELIVERY_MODULE } from '../modules/delivery'
import type DeliveryModuleService from '../modules/delivery/service'

/* ========================================================================== *
 * WHAT GETS SEEDED
 * ========================================================================== */

/**
 * India only, INR, and that is the whole region list.
 *
 * §1 scopes this business to India — GST invoicing (§30.4), COD (§18.2),
 * pincode serviceability (§21.4) and the Razorpay/Shiprocket pairing all assume
 * it. A second region seeded "for later" would be a currency the pricing tests
 * do not cover and a tax rule nobody wrote.
 */
const REGION = {
  name: 'India',
  currency_code: 'inr',
  countries: ['in'],
} as const

const SALES_CHANNEL_NAME = 'The Melted Muse Storefront'
const STOCK_LOCATION_NAME = 'Studio — Bengaluru'

/** §11's three product families. Categories, not collections: these are what a thing *is*. */
const CATEGORIES = [
  { name: 'Candles', handle: 'candles' },
  { name: 'Teddy Bears', handle: 'teddy-bears' },
  { name: 'Printed Goods', handle: 'printed-goods' },
] as const

type SeedProduct = {
  readonly title: string
  readonly handle: string
  readonly description: string
  readonly category: (typeof CATEGORIES)[number]['handle']
  /** Major units, because Medusa's product API takes decimals. §43.4's paise convention starts one layer up. */
  readonly price: number
  readonly tags: readonly Tag[]
  /**
   * Working days of production, once a proof is approved. **Read by E6's
   * delivery estimate**, from `product.metadata.lead_time_days`.
   *
   * It lives in metadata rather than in a column because it is a property of the
   * product in the engine's catalogue, and §26.2 is explicit that rebuilding
   * what the engine provides is the most common way a headless build wastes a
   * month. `GET /store/product-page/:handle` already reads the same key.
   */
  readonly leadTimeDays: number
  /**
   * Which daily pool the workshop draws on for it (§21.4) — read from
   * `product.metadata.production_capability`. One of `@tmm/delivery-promise`'s
   * three: pour, embroidery, print.
   *
   * A made-to-order product without one cannot be scheduled: the engine refuses
   * a positive lead time with no capability, because production that consumes no
   * pool cannot be capacity-gated. The route assumes `pour` and says so; the
   * seed states it properly, which is what the catalogue should do.
   */
  readonly capability: 'pour' | 'embroidery' | 'print'
  /**
   * §30.4's two tax facts, written onto the VARIANT's metadata rather than the
   * product's — `checkout-cart.ts` reads them per variant, because two variants
   * of one product can differ (a 200g candle and a gift set are not the same
   * HSN code).
   *
   * **Checkout refuses a variant without both**, by design: a defaulted rate
   * produces an invoice that is plausible and wrong — the customer pays the
   * right total, because prices are GST-inclusive, and the split filed against
   * that HSN code is wrong until somebody notices at a return. Seeding them is
   * therefore not decoration; nothing can be bought locally without them.
   *
   * ⚠️ THESE ARE SEED VALUES AND NEED AN ACCOUNTANT'S CONFIRMATION BEFORE THEY
   * DESCRIBE REAL SALES. `3406` (candles), `9503` (toys) and `4911` (printed
   * pictures and photographs) at 12% are the ordinary classifications for these
   * three goods, but classification is a judgement about the specific article,
   * not a lookup — and this is the same class of number as
   * `TMM_SELLER_GST_STATE_CODE`, where being wrong is silent.
   */
  readonly hsnCode: string
  /** Basis points, so 12% is 1200. Integer — `gstRateBpsOf` refuses a non-integer. */
  readonly gstRateBps: number
}

/**
 * Three products, one per family, and one of them personalisable.
 *
 * Small on purpose. A seed's job is to make every *kind* of thing reachable —
 * a personalisable product, a plain one, one of each family — not to look like a
 * populated shop. Fifty fixtures are fifty things to keep true when the schema
 * moves.
 */
const PRODUCTS: readonly SeedProduct[] = [
  {
    title: 'Amber & Oud Soy Candle',
    handle: 'amber-oud-soy-candle',
    description:
      'A 200g soy candle in a reusable amber glass, hand-poured in small batches. Burns for roughly 40 hours. Personalise the label with a name and a short message.',
    category: 'candles',
    price: 1499.0,
    tags: [
      { dimension: TAG_DIMENSIONS.OCCASION, value: 'anniversary' },
      { dimension: TAG_DIMENSIONS.RECIPIENT, value: 'partner' },
      { dimension: TAG_DIMENSIONS.MOOD, value: 'warm' },
      { dimension: TAG_DIMENSIONS.ATTRIBUTE, value: 'personalisable' },
    ],
    leadTimeDays: 2,
    capability: 'pour',
    hsnCode: '3406',
    gstRateBps: 1200,
  },
  {
    title: 'Classic Teddy — 14 inch',
    handle: 'classic-teddy-14-inch',
    description:
      'A 14-inch bear in soft plush with a weighted base so it sits upright. Embroidery personalisation on the paw is digitised by hand before production.',
    category: 'teddy-bears',
    price: 2199.0,
    tags: [
      { dimension: TAG_DIMENSIONS.OCCASION, value: 'birthday' },
      { dimension: TAG_DIMENSIONS.RECIPIENT, value: 'friend' },
      { dimension: TAG_DIMENSIONS.MOOD, value: 'sweet' },
      { dimension: TAG_DIMENSIONS.ATTRIBUTE, value: 'made-to-order' },
    ],
    // Four days, because §5.3's digitising step is manual and sits before the
    // stitching — E5.3 calls it "the manual step §14.3 assumed away".
    leadTimeDays: 4,
    capability: 'embroidery',
    hsnCode: '9503',
    gstRateBps: 1200,
  },
  {
    title: 'Linen-Bound Photo Print — A4',
    handle: 'linen-bound-photo-print-a4',
    description:
      'An A4 giclée print on cotton rag, mounted in a linen-bound folio. Ships flat in a rigid gift box.',
    category: 'printed-goods',
    price: 899.0,
    tags: [
      { dimension: TAG_DIMENSIONS.OCCASION, value: 'housewarming' },
      { dimension: TAG_DIMENSIONS.RECIPIENT, value: 'colleague' },
      { dimension: TAG_DIMENSIONS.MOOD, value: 'calming' },
      { dimension: TAG_DIMENSIONS.ATTRIBUTE, value: 'corporate-suitable' },
    ],
    leadTimeDays: 1,
    capability: 'print',
    hsnCode: '4911',
    gstRateBps: 1200,
  },
]

/* ========================================================================== *
 * DELIVERY (E6) — the promise's inputs
 *
 * `@tmm/delivery-promise` was built in Sprint 0 and had nowhere to read from.
 * These rows are that somewhere, locally. Every one of them is a number the
 * owner will change in a hurry during a festive week (§38.3), which is why they
 * are rows rather than constants.
 * ========================================================================== */

/** The courier the seed configures. One is enough to exercise the lookup. */
const COURIER_CODE = 'bluedart'

/**
 * Lanes, in the courier's own zone language.
 *
 * `days` is a figure we are willing to PROMISE on, not a median. A courier's
 * median transit is the wrong input for a date somebody plans a birthday
 * around — half of all orders would be late by construction (§16.1).
 *
 * These are plausible Indian surface figures from a Pune studio, and they are
 * **not measured**. E11's Shiprocket rate call replaces them, and OQ7 is the
 * open question about whether a day count is the right shape at all.
 */
const ZONES = [
  { zone: 'origin_local', days: 1, cod: true, note: 'Pune and its ring' },
  { zone: 'metro', days: 2, cod: true, note: 'Mumbai, Delhi, Bengaluru, Chennai, Hyderabad, Kolkata' },
  { zone: 'tier_2', days: 3, cod: true, note: 'Jaipur, Lucknow, Kochi, Ahmedabad' },
  { zone: 'north_east', days: 5, cod: false, note: 'Guwahati and beyond' },
  { zone: 'remote', days: 6, cod: false, note: 'Srinagar, Port Blair' },
] as const

/**
 * One air lane, on the metro zone only.
 *
 * It exists so the seed exercises `serviceabilityFor`'s "fastest lane wins"
 * branch rather than leaving it unreachable — a code path no environment can
 * reach is a code path nobody finds out is broken.
 */
const AIR_LANE = { zone: 'metro', days: 1 } as const

/**
 * A starting footprint, not the country.
 *
 * India has roughly nineteen thousand delivery pincodes. Seeding a handful of
 * real ones per zone makes every branch reachable locally; E11's Shiprocket sync
 * is what makes the table true. A pincode with no row is **not serviceable** —
 * see the note in `pincode-serviceability.ts` for why that is the right default
 * rather than a gap.
 */
const SEED_PINCODES: readonly { readonly pincode: string; readonly zone: string }[] = [
  { pincode: '411001', zone: 'origin_local' },
  { pincode: '411014', zone: 'origin_local' },
  { pincode: '411057', zone: 'origin_local' },
  { pincode: '400001', zone: 'metro' },
  { pincode: '400050', zone: 'metro' },
  { pincode: '110001', zone: 'metro' },
  { pincode: '110016', zone: 'metro' },
  { pincode: '560001', zone: 'metro' },
  { pincode: '560034', zone: 'metro' },
  { pincode: '600001', zone: 'metro' },
  { pincode: '500001', zone: 'metro' },
  { pincode: '700001', zone: 'metro' },
  { pincode: '302001', zone: 'tier_2' },
  { pincode: '226001', zone: 'tier_2' },
  { pincode: '682001', zone: 'tier_2' },
  { pincode: '380001', zone: 'tier_2' },
  { pincode: '781001', zone: 'north_east' },
  { pincode: '190001', zone: 'remote' },
]

/**
 * How far ahead the capacity calendar is planned.
 *
 * A hundred and twenty days, against the engine's ninety-day search horizon plus
 * its margin — so a local environment can promise a date for anything it is
 * asked about rather than reporting `no_capacity_within_horizon` for a reason
 * that is an artefact of the seed.
 */
const CAPACITY_HORIZON_DAYS = 120

/** Daily slots per pool. Small enough that a festive week actually constrains. */
const DAILY_SLOTS = { pour: 12, embroidery: 4, print: 8 } as const

/**
 * §38.2's festive dates — the days customers are buying FOR.
 *
 * **Deliberately short.** Only dates that are fixed on the Gregorian calendar,
 * plus Diwali 2026, which this repository already treats as 2026-11-08
 * (`packages/delivery-promise/README.md` and its tests). The rest of the Hindu
 * festive calendar moves year to year with the panchang, and a seed that guessed
 * them would put a wrong "that is after Raksha Bandhan" on a product page.
 *
 * The owner confirms the season's dates before each season. That is a merchandising
 * decision, not a default (§38.3).
 */
const FESTIVE_DATES: readonly { readonly date: string; readonly name: string }[] = [
  { date: '2026-11-08', name: 'Diwali' },
  { date: '2026-12-25', name: 'Christmas' },
]

/**
 * Closures and cut-off overrides.
 *
 * Diwali appears here AND in `FESTIVE_DATES`, on the same date, and that is the
 * whole reason `delivery_cutoff.kind` exists: the workshop is shut that day, and
 * it is also the day everybody is ordering for. Conflating the two would either
 * stop the storefront warning about a missed Diwali, or close the studio on a
 * day it is meant to be working.
 */
const CLOSURES: readonly { readonly date: string; readonly label: string }[] = [
  { date: '2026-11-08', label: 'Diwali — workshop closed' },
  { date: '2027-01-26', label: 'Republic Day' },
]

const CUTOFF_OVERRIDES: readonly {
  readonly date: string
  readonly minutes: number
  readonly label: string
}[] = [
  // The last dispatch before Diwali. The van leaves at 11:00, not 14:00, and an
  // order placed at 12:00 that day belongs to the next working day — which is
  // after the festival. §36.1's cut-off is exactly this mechanism.
  { date: '2026-11-06', minutes: 11 * 60, label: 'Pre-Diwali dispatch — early van' },
]

/** `YYYY-MM-DD` in the shop's timezone, for a `Date`. */
function shopDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

function addDaysTo(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days))
  return shifted.toISOString().slice(0, 10)
}

/** 0 = Sunday, matching `@tmm/delivery-promise`'s `weeklyOffDays`. */
function weekdayOf(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).getUTCDay()
}

/**
 * Write every delivery input, idempotently.
 *
 * Each table is checked before it is written and left alone if it holds
 * anything, so re-running the seed never doubles a lane or resets a capacity row
 * the developer had deliberately filled. That last case is the one that matters:
 * a seed that silently reset `slots_used` would make an over-booked day look
 * free, which is the exact state §38.3 warns about.
 */
/**
 * Each count is paired with whether THIS run wrote it.
 *
 * Every guard below is `if (existing.length === 0)`, so a second run writes
 * nothing — but the caller reported every step with `+` regardless, and a seed
 * that says `+ 360 capacity rows` when it wrote none is a seed that reads like
 * it just reset a `slots_used` somebody had deliberately set. It did not. The
 * rest of this script distinguishes `+` from `=` (regions, channels, products,
 * shots, tags); §6 was the one section that did not, which is why the E6
 * record's item 2 asks for `=` specifically.
 */
type SeedStep = { count: number; wrote: boolean }

async function seedDelivery(delivery: DeliveryModuleService): Promise<{
  settings: SeedStep
  lanes: SeedStep
  pincodes: SeedStep
  capacity: SeedStep
  calendar: SeedStep
  plannedTo: string
}> {
  /* Settings — §36.1's cut-off, §37.1's proof allowance, the weekly calendar. */
  const existingSettings = await delivery.listDeliverySettings({})
  if (existingSettings.length === 0) {
    await delivery.createDeliverySettings([
      // `value` is JSON TEXT — see `models/delivery-setting.ts` for why it is
      // not `jsonb`. `JSON.stringify` rather than a hand-typed `'[0]'` so the
      // seed cannot write a value the service will refuse to parse.
      {
        key: 'weekly_off_days',
        value: JSON.stringify([0]),
        // `[0]`, not `[0, 6]`. The studio works Saturdays, and assuming a
        // Western week would silently add a day to every promise in the shop.
        note: 'Sundays only — the studio works Saturdays.',
      },
      {
        key: 'default_dispatch_cutoff_minutes',
        value: JSON.stringify(14 * 60),
        note: '14:00 shop-local (§36.1). Orders after it belong to the next working day.',
      },
      {
        key: 'default_proof_turnaround_days',
        value: JSON.stringify(2),
        note: 'Calendar days, not working days — customers reply at weekends (§37.1).',
      },
      {
        key: 'max_search_days',
        value: JSON.stringify(90),
        note: 'How far the capacity search runs before it reports no capacity rather than guessing.',
      },
    ])
  }

  /* Courier lanes. */
  const existingLanes = await delivery.listCourierTransits({})
  if (existingLanes.length === 0) {
    await delivery.createCourierTransits([
      ...ZONES.map((zone) => ({
        courier_code: COURIER_CODE,
        zone: zone.zone,
        days: zone.days,
        service_level: 'surface' as const,
      })),
      {
        courier_code: COURIER_CODE,
        zone: AIR_LANE.zone,
        days: AIR_LANE.days,
        service_level: 'air' as const,
      },
    ])
  }

  /* Pincodes. */
  const existingPincodes = await delivery.listPincodeServiceabilities({})
  if (existingPincodes.length === 0) {
    // Annotated rather than inferred: `ZONES` is `as const`, so the inferred key
    // type is the union of the five zone names, and `SEED_PINCODES.zone` is a
    // plain string. Widening the key here rather than narrowing the pincode list
    // is the right way round — E11's sync writes whatever zone the courier
    // names, and that is not a closed set we control.
    const codByZone = new Map<string, boolean>(ZONES.map((zone) => [zone.zone, zone.cod]))
    await delivery.createPincodeServiceabilities(
      SEED_PINCODES.map((entry) => ({
        pincode: entry.pincode,
        zone: entry.zone,
        courier_code: COURIER_CODE,
        serviceable: true,
        cod_available: codByZone.get(entry.zone) ?? false,
        verified_at: null,
      })),
    )
  }

  /* The calendar: closures, cut-off overrides, festive dates. */
  const existingCalendar = await delivery.listDeliveryCutoffs({})
  if (existingCalendar.length === 0) {
    await delivery.createDeliveryCutoffs([
      ...CLOSURES.map((entry) => ({
        date: entry.date,
        kind: 'closure' as const,
        dispatch_cutoff_minutes: null,
        label: entry.label,
      })),
      ...CUTOFF_OVERRIDES.map((entry) => ({
        date: entry.date,
        kind: 'cutoff_override' as const,
        dispatch_cutoff_minutes: entry.minutes,
        label: entry.label,
      })),
      ...FESTIVE_DATES.map((entry) => ({
        date: entry.date,
        kind: 'festive' as const,
        dispatch_cutoff_minutes: null,
        label: entry.name,
      })),
    ])
  }

  /*
   * Capacity, one row per day per capability across the horizon.
   *
   * Sundays and closures get a row with ZERO slots rather than no row at all.
   * Both are treated as closed by the engine, so the behaviour is identical —
   * but a planned zero says "somebody decided this", and an absent row says
   * "nobody looked". During a festive week that distinction is the difference
   * between a calendar the owner trusts and one they have to re-derive.
   */
  const today = shopDate(new Date())
  const closedDates = new Set(CLOSURES.map((entry) => entry.date))
  const plannedTo = addDaysTo(today, CAPACITY_HORIZON_DAYS - 1)

  const existingCapacity = await delivery.listProductionCapacities({})
  let capacityRows = existingCapacity.length

  if (existingCapacity.length === 0) {
    const rows: {
      date: string
      capability: 'pour' | 'embroidery' | 'print'
      slots_total: number
      slots_used: number
      note: string | null
    }[] = []

    for (let offset = 0; offset < CAPACITY_HORIZON_DAYS; offset++) {
      const date = addDaysTo(today, offset)
      const closed = weekdayOf(date) === 0 || closedDates.has(date)

      for (const [capability, slots] of Object.entries(DAILY_SLOTS)) {
        rows.push({
          date,
          capability: capability as 'pour' | 'embroidery' | 'print',
          slots_total: closed ? 0 : slots,
          slots_used: 0,
          note: closed ? 'Closed — weekly off or holiday' : null,
        })
      }
    }

    await delivery.createProductionCapacities(rows)
    capacityRows = rows.length
  }

  return {
    settings: {
      count: (await delivery.listDeliverySettings({})).length,
      wrote: existingSettings.length === 0,
    },
    lanes: {
      count: (await delivery.listCourierTransits({})).length,
      wrote: existingLanes.length === 0,
    },
    pincodes: {
      count: (await delivery.listPincodeServiceabilities({})).length,
      wrote: existingPincodes.length === 0,
    },
    capacity: { count: capacityRows, wrote: existingCapacity.length === 0 },
    calendar: {
      count: (await delivery.listDeliveryCutoffs({})).length,
      wrote: existingCalendar.length === 0,
    },
    plannedTo,
  }
}

/* ========================================================================== *
 * SHOT GENERATION
 *
 * §7.1's five slots, sized from `MANDATORY_SHOTS` rather than typed out. Typing
 * them out would mean a seed that silently stops satisfying the gate the day the
 * spec's ratios change — the failure would appear as an unpublishable product
 * with no obvious cause.
 * ========================================================================== */

/**
 * A seeded shot: what the gate checks, plus what the row needs.
 *
 * `@tmm/catalogue`'s `ProductShot` is deliberately narrower than the table — it
 * carries only what a publish decision depends on, which is why `url` and
 * `position` are not on it. Composing rather than redefining keeps the gate
 * reading the same four fields it always has.
 */
type SeededShot = CatalogueShot & {
  readonly url: string
  readonly position: number
}

/** Pixel dimensions for a ratio, at the resolution floor on the short edge. */
function dimensionsFor(aspectRatio: string): { width_px: number; height_px: number } {
  const [rawW, rawH] = aspectRatio.split(':')
  const w = Number(rawW)
  const h = Number(rawH)

  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `MANDATORY_SHOTS carries an unparseable aspect ratio: \`${aspectRatio}\`.`)
  }

  // Scale from the short edge so the floor is met exactly, then round the long
  // edge. Rounding cannot break the ratio check for 4:5 or 1:1 at 2000px; if a
  // future ratio does not divide cleanly, the gate assertion below catches it
  // here rather than in production.
  return w <= h
    ? { width_px: MIN_SHORT_EDGE_PX, height_px: Math.round((MIN_SHORT_EDGE_PX * h) / w) }
    : { width_px: Math.round((MIN_SHORT_EDGE_PX * w) / h), height_px: MIN_SHORT_EDGE_PX }
}

function shotsFor(product: SeedProduct): readonly SeededShot[] {
  return MANDATORY_SHOTS.map((slot, index) => {
    const { width_px, height_px } = dimensionsFor(slot.aspect_ratio)
    return {
      shot_type: slot.shot_type,
      url: `https://placeholder.themeltedmuse.local/${product.handle}/${slot.shot_type}.jpg`,
      width_px,
      height_px,
      // §33.1 wants alt text that describes the image, not the file. A seed
      // cannot know what is in a photograph that does not exist, so it says what
      // the slot is *for* — which is at least true, and reads as placeholder
      // copy rather than as finished work.
      alt_text: `${product.title} — ${slot.purpose}`,
      position: index,
    }
  })
}

/* ========================================================================== *
 * OUTPUT
 * ========================================================================== */

const OUT = process.stdout

function heading(text: string): void {
  OUT.write(`\n${text}\n${'─'.repeat(text.length)}\n`)
}
function created(text: string): void {
  OUT.write(`  + ${text}\n`)
}
function reused(text: string): void {
  OUT.write(`  = ${text}\n`)
}
function note(text: string): void {
  OUT.write(`    ${text}\n`)
}

/* ========================================================================== *
 * THE SEED
 * ========================================================================== */

export default async function seed({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const regionService = container.resolve(Modules.REGION)
  const salesChannelService = container.resolve(Modules.SALES_CHANNEL)
  const stockLocationService = container.resolve(Modules.STOCK_LOCATION)
  const productService = container.resolve(Modules.PRODUCT)
  const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)
  const delivery: DeliveryModuleService = container.resolve(DELIVERY_MODULE)

  OUT.write('\nE0.9 — seeding the local environment\n')
  OUT.write('Idempotent: `+` was created, `=` already existed.\n')

  /* ---- 1. Region -------------------------------------------------------- */

  heading('1. Region (§1 — India, INR)')

  const [existingRegion] = await regionService.listRegions({ name: REGION.name }, { take: 1 })
  let regionId: string

  if (existingRegion === undefined) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: REGION.name,
            currency_code: REGION.currency_code,
            countries: [...REGION.countries],
            // No payment providers. Razorpay is E0.13 account work, and a fake
            // one here would make local checkout succeed in a way it cannot
            // anywhere else.
            payment_providers: [],
          },
        ],
      },
    })
    const region = result[0]
    if (region === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createRegionsWorkflow returned no region.')
    regionId = region.id
    created(`${REGION.name} (${REGION.currency_code.toUpperCase()}) — ${regionId}`)
  } else {
    regionId = existingRegion.id
    reused(`${REGION.name} (${existingRegion.currency_code.toUpperCase()}) — ${regionId}`)
  }
  note('no payment provider attached — E0.13 provisions Razorpay, E7 wires it')

  /* ---- 2. Sales channel ------------------------------------------------- */

  heading('2. Sales channel')

  const [existingChannel] = await salesChannelService.listSalesChannels(
    { name: SALES_CHANNEL_NAME },
    { take: 1 },
  )
  let salesChannelId: string

  if (existingChannel === undefined) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: { salesChannelsData: [{ name: SALES_CHANNEL_NAME }] },
    })
    const channel = result[0]
    if (channel === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createSalesChannelsWorkflow returned no channel.')
    salesChannelId = channel.id
    created(`${SALES_CHANNEL_NAME} — ${salesChannelId}`)
  } else {
    salesChannelId = existingChannel.id
    reused(`${SALES_CHANNEL_NAME} — ${salesChannelId}`)
  }

  /* ---- 3. Stock location ------------------------------------------------ */

  heading('3. Stock location')

  const [existingLocation] = await stockLocationService.listStockLocations(
    { name: STOCK_LOCATION_NAME },
    { take: 1 },
  )
  let stockLocationId: string

  if (existingLocation === undefined) {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [
          {
            name: STOCK_LOCATION_NAME,
            address: {
              address_1: 'Studio address, to be filled in',
              city: 'Bengaluru',
              country_code: 'IN',
              postal_code: '560001',
            },
          },
        ],
      },
    })
    const location = result[0]
    if (location === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createStockLocationsWorkflow returned no location.')
    stockLocationId = location.id
    created(`${STOCK_LOCATION_NAME} — ${stockLocationId}`)

    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: stockLocationId, add: [salesChannelId] },
    })
    created('linked to the sales channel')
  } else {
    stockLocationId = existingLocation.id
    reused(`${STOCK_LOCATION_NAME} — ${stockLocationId}`)
  }

  /* ---- 4. Categories ---------------------------------------------------- */

  heading('4. Categories (§11 — the three families)')

  const categoryIdByHandle = new Map<string, string>()

  for (const category of CATEGORIES) {
    const { data: found } = await query.graph({
      entity: 'product_category',
      fields: ['id', 'handle'],
      filters: { handle: category.handle },
    })

    const existing = found[0] as { id: string } | undefined
    if (existing !== undefined) {
      categoryIdByHandle.set(category.handle, existing.id)
      reused(`${category.name} (/${category.handle})`)
      continue
    }

    const { result } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: [
          { name: category.name, handle: category.handle, is_active: true, is_internal: false },
        ],
      },
    })
    const record = result[0]
    if (record === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, `No category returned for ${category.handle}.`)
    categoryIdByHandle.set(category.handle, record.id)
    created(`${category.name} (/${category.handle})`)
  }

  /* ---- 5. Products, and the §7.1 gate ----------------------------------- */

  heading('5. Products — each one publishable under the §7.1 gate')

  for (const seedProduct of PRODUCTS) {
    // Check the tags before writing anything. §21.2's vocabulary is closed, and
    // a seed carrying an unknown tag would put a value in the database that the
    // gift finder and the facets cannot interpret.
    for (const tag of seedProduct.tags) {
      if (!isKnownTag(tag)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, 
          `Seed product \`${seedProduct.handle}\` carries \`${tag.dimension}:${tag.value}\`, which is not in §21.2's vocabulary.`,
        )
      }
    }

    const shots = shotsFor(seedProduct)

    // The same function the publish gate runs. If a seeded product would be
    // refused publication, that is a bug in the seed and it stops here rather
    // than producing a local environment where the gate looks inapplicable.
    const gate = evaluatePublishGate({ shots })
    if (!gate.ok) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, 
        `Seed product \`${seedProduct.handle}\` fails the §7.1 publish gate: ${gate.blockers
          .map((blocker) => `${blocker.code} (${blocker.problem})`)
          .join('; ')}`,
      )
    }

    const [existingProduct] = await productService.listProducts(
      { handle: seedProduct.handle },
      { take: 1 },
    )

    let productId: string

    if (existingProduct === undefined) {
      const categoryId = categoryIdByHandle.get(seedProduct.category)
      if (categoryId === undefined) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Category \`${seedProduct.category}\` was not seeded.`)
      }

      const { result } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: seedProduct.title,
              handle: seedProduct.handle,
              description: seedProduct.description,
              status: ProductStatus.PUBLISHED,
              category_ids: [categoryId],
              sales_channels: [{ id: salesChannelId }],
              images: shots.map((shot) => ({ url: shot.url })),
              /*
               * E6 reads both of these. `lead_time_days` is what
               * `GET /store/product-page/:handle` already publishes;
               * `production_capability` is new with the delivery module and
               * names the daily pool this product draws on (§21.4).
               *
               * Without the second key a made-to-order line cannot be
               * scheduled — the engine refuses a positive lead time with no
               * capability, because production that consumes no pool cannot be
               * capacity-gated. The route falls back to `pour` and says so; a
               * seeded catalogue should not need the fallback.
               */
              metadata: {
                lead_time_days: seedProduct.leadTimeDays,
                production_capability: seedProduct.capability,
              },
              options: [{ title: 'Size', values: ['Standard'] }],
              variants: [
                {
                  title: 'Standard',
                  sku: `${seedProduct.handle}-standard`,
                  manage_inventory: true,
                  options: { Size: 'Standard' },
                  prices: [{ amount: seedProduct.price, currency_code: REGION.currency_code }],
                  /*
                   * §30.4, and the reason checkout can happen at all. Both keys
                   * are read from the VARIANT by `checkout-cart.ts`, which
                   * refuses the line outright if either is missing rather than
                   * defaulting — see `gstRateBpsOf` for the argument. Seeded
                   * here so the local environment is one where a cart can
                   * actually be paid for; before this, every seeded variant was
                   * unbuyable and the refusal looked like a bug in checkout.
                   */
                  metadata: {
                    hsn_code: seedProduct.hsnCode,
                    gst_rate_bps: seedProduct.gstRateBps,
                  },
                },
              ],
            },
          ],
        },
      })
      const record = result[0]
      if (record === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, `No product returned for ${seedProduct.handle}.`)
      productId = record.id
      created(`${seedProduct.title} — ₹${String(seedProduct.price)} — ${productId}`)
    } else {
      productId = existingProduct.id
      reused(`${seedProduct.title} — ${productId}`)
    }

    /* §7.1 shots, in our table rather than the engine's image list. */
    const existingShots = await catalogue.listProductShots({ product_id: productId })
    if (existingShots.length === 0) {
      await catalogue.createProductShots(
        shots.map((shot) => ({
          product_id: productId,
          shot_type: shot.shot_type,
          url: shot.url,
          width_px: shot.width_px,
          height_px: shot.height_px,
          alt_text: shot.alt_text,
          position: shot.position,
        })),
      )
      created(`  ${String(shots.length)} shots (${MANDATORY_SHOTS.length} mandatory slots filled)`)
    } else {
      reused(`  ${String(existingShots.length)} shots`)
    }

    /*
     * §30.4's two tax facts, written onto the variants a second time.
     *
     * `createProductsWorkflow` accepts `variants[].metadata` and DOES NOT
     * PERSIST IT. The product's own `metadata` survives — which is why E6's
     * `lead_time_days` and `production_capability` work — so the loss is silent
     * and asymmetric, and the block above looks like it did the job.
     *
     * The cost is not theoretical: `cartView` refuses any line whose variant has
     * no `hsn_code` (§30.4 — an order that could be paid for and then not
     * invoiceable), so with the metadata missing every seeded product 400s the
     * moment it is read in a cart. That is exactly the state this was found in.
     *
     * Written unconditionally rather than inside the created/reused branch: a
     * database seeded before this fix has the same hole, and re-running the seed
     * is how a developer would expect to close it.
     */
    const variants = await productService.listProductVariants(
      { product_id: productId },
      { select: ['id', 'metadata'] },
    )

    const needsTax = variants.filter(
      (variant) => (variant.metadata as Record<string, unknown> | null)?.['hsn_code'] === undefined,
    )

    if (needsTax.length > 0) {
      await productService.updateProductVariants(
        { id: needsTax.map((variant) => variant.id) },
        { metadata: { hsn_code: seedProduct.hsnCode, gst_rate_bps: seedProduct.gstRateBps } },
      )
      created(`  HSN ${seedProduct.hsnCode} @ ${String(seedProduct.gstRateBps / 100)}% on ${String(needsTax.length)} variant(s)`)
    } else {
      reused(`  HSN ${seedProduct.hsnCode} @ ${String(seedProduct.gstRateBps / 100)}%`)
    }

    /* §21.2 tags, across all four dimensions. */
    const existingTags = await catalogue.listProductTags({ product_id: productId })
    if (existingTags.length === 0) {
      await catalogue.createProductTags(
        seedProduct.tags.map((tag) => ({
          product_id: productId,
          dimension: tag.dimension,
          value: tag.value,
        })),
      )
      created(
        `  ${String(seedProduct.tags.length)} tags — ${seedProduct.tags
          .map((tag) => `${tag.dimension}:${tag.value}`)
          .join(', ')}`,
      )
    } else {
      reused(`  ${String(existingTags.length)} tags`)
    }
  }

  /* ---- 6. Delivery (E6) -------------------------------------------------- */

  heading('6. Delivery promise inputs (E6, §21.4, §36.1, §38.2)')

  const seededDelivery = await seedDelivery(delivery)

  const deliveryStep = (step: { count: number; wrote: boolean }, text: string): void => {
    ;(step.wrote ? created : reused)(`${String(step.count)} ${text}`)
  }

  deliveryStep(seededDelivery.settings, 'settings — weekly offs, cut-off, proof allowance, horizon')
  deliveryStep(seededDelivery.lanes, `courier lanes across ${String(ZONES.length)} zones`)
  deliveryStep(seededDelivery.pincodes, 'serviceable pincodes')
  deliveryStep(
    seededDelivery.capacity,
    `capacity rows — ${String(CAPACITY_HORIZON_DAYS)} days × 3 capabilities`,
  )
  deliveryStep(seededDelivery.calendar, 'calendar rows — closures, cut-off overrides, festive dates')
  note('')
  note('The pincode list is a starting footprint, not the country. E11 syncs it')
  note('from Shiprocket; until then a pincode with no row is NOT serviceable, and')
  note('that is deliberate — a national default would be a date we invented.')
  note('')
  note(`The capacity calendar is planned to ${seededDelivery.plannedTo}. After that,`)
  note('every day is closed rather than unlimited (§38.3), so the estimate stops')
  note('promising rather than over-promising. Extend it before a festive season.')

  /* ---- 7. What is still missing, stated ---------------------------------- */

  heading('7. What this environment still does not have')

  note('no payment provider  — Razorpay sandbox is E0.13, wiring is E7')
  note('no fulfilment provider — Shiprocket sandbox is E0.13')
  note('no shipping options   — they depend on the fulfilment provider')
  note('no inventory levels   — E2 owns stock, and stock_ledger is append-only (§21.4)')
  note('no cart or checkout   — E7; the delivery promise is ready for both (§21.4)')
  note('')
  note('So checkout cannot complete locally, and that is correct rather than')
  note('broken: a fake provider would make it appear to work in a way it cannot')
  note('work in staging, which is the failure §31.1 exists to prevent.')

  OUT.write('\nSeed complete.\n\n')
  logger.info('E0.9 seed complete.')
}
