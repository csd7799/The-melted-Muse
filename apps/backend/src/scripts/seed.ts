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
 * No Razorpay and no Shiprocket. Both are E0.13 account work, and a *fake*
 * provider seeded here would let a checkout appear to work locally in a way it
 * cannot work anywhere else — the specific failure §31.1's "environments match"
 * rule exists to prevent.
 *
 * What it does seed, since E7, is Medusa's built-in manual payment and manual
 * fulfilment providers. That is not the same compromise: neither pretends. A
 * manual payment session is cash on delivery (§18.2, §20.1) and a manual
 * fulfilment provider is a person packing a box, and both are true descriptions
 * of how this business starts. See `PAYMENT_PROVIDERS` below for the full
 * argument.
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
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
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

/**
 * The title is the idempotency key — there is no natural unique column on an API
 * key, so the script finds its own previous run by this string. Changing it mints
 * a second key rather than renaming the first.
 */
const PUBLISHABLE_KEY_TITLE = 'Storefront'

const SALES_CHANNEL_NAME = 'The Melted Muse Storefront'
const STOCK_LOCATION_NAME = 'Studio — Bengaluru'

/**
 * Medusa's built-in providers, and why using them is not the thing this file
 * previously refused to do.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * The header note above says a fake provider "would let a checkout appear to
 * work locally in a way it cannot work anywhere else". That objection is about
 * *pretending*, and these two do not pretend:
 *
 *   - `pp_system_default` is Medusa's manual payment provider. It records that
 *     payment is expected and takes none — which is exactly cash on delivery
 *     (§18.2, §20.1), the payment method this business actually starts with.
 *     Nothing about it claims a card was charged, and §43.3 still forbids
 *     anything but a verified webhook from moving an order out of
 *     `pending_payment`.
 *
 *   - `manual_manual` is the manual fulfilment provider: someone packs the
 *     order and enters the tracking number by hand. That is a true description
 *     of a studio pouring candles in small batches, and it stays true after
 *     Shiprocket lands (§36.1's exception queue is this path).
 *
 * Razorpay and Shiprocket are still E0.13 account work and still absent. What
 * has changed is that E7's checkout exists, and a checkout with no provider at
 * all cannot complete an order — so the local environment could not exercise
 * the one flow the sprint is for.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const PAYMENT_PROVIDERS = ['pp_system_default'] as const
const FULFILMENT_PROVIDER = 'manual_manual'

const FULFILMENT_SET_NAME = 'India delivery'
const SHIPPING_PROFILE_NAME = 'Default'

/**
 * §18.1's delivery options, in rupees.
 *
 * Two, because one is not a choice and three is a decision the owner has not
 * made. The figures are placeholders and are labelled as such in the output —
 * real rates come from the Shiprocket account (E0.13), and a seeded rate that
 * looked authoritative would end up quoted to a customer.
 */
const SHIPPING_OPTIONS = [
  { name: 'Standard delivery', price: 79 },
  { name: 'Express delivery', price: 199 },
] as const

/**
 * Opening stock, per variant.
 *
 * The products are seeded with `manage_inventory: true` and, until now, no
 * inventory level at all — which Medusa reads as zero. That is why every seeded
 * product was unbuyable: the PDP showed it, the publish gate passed it, and the
 * cart refused it with "does not have the required inventory".
 *
 * Twenty is deliberately small. §21.4's ledger and §12.1's "low stock" badge
 * only mean something against a number a demo can actually exhaust.
 */
const OPENING_STOCK = 20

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
  },
]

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
  const apiKeyService = container.resolve(Modules.API_KEY)
  const stockLocationService = container.resolve(Modules.STOCK_LOCATION)
  const productService = container.resolve(Modules.PRODUCT)
  const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)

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
            payment_providers: [...PAYMENT_PROVIDERS],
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
  /*
   * The payment provider, on an existing region as well as a new one.
   *
   * Idempotency is the whole reason this is not left to the creation branch: by
   * the time E7 needed a provider, every developer already had a region seeded
   * without one, and a step that only runs for a fresh database is a step that
   * never runs. `updateRegionsWorkflow` sets the list rather than appending to
   * it, which is what makes re-running safe.
   */
  await updateRegionsWorkflow(container).run({
    input: { selector: { id: regionId }, update: { payment_providers: [...PAYMENT_PROVIDERS] } },
  })
  created(`payment provider — ${PAYMENT_PROVIDERS.join(', ')}`)
  note('Medusa’s built-in manual provider. Razorpay is E0.13 account work (§18.2)')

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
              options: [{ title: 'Size', values: ['Standard'] }],
              variants: [
                {
                  title: 'Standard',
                  sku: `${seedProduct.handle}-standard`,
                  manage_inventory: true,
                  options: { Size: 'Standard' },
                  prices: [{ amount: seedProduct.price, currency_code: REGION.currency_code }],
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

  /* ---- 6. Opening stock -------------------------------------------------- */

  heading('6. Inventory levels (§21.4 — stock the cart can actually reserve)')

  /*
   * Every variant is created with `manage_inventory: true`, and a managed
   * variant with no inventory level is a variant with zero stock. Before E7 that
   * was invisible: the PDP rendered it, the publish gate passed it, and nothing
   * ever asked whether the thing could be bought. The cart asks, and answers
   * "does not have the required inventory" — which reads as a broken cart rather
   * than an empty shelf.
   */
  const { data: inventoryItems } = await query.graph({
    entity: 'inventory_item',
    fields: ['id'],
  })

  let levelsCreated = 0

  for (const item of inventoryItems as ReadonlyArray<{ id: string }>) {
    const { data: existingLevels } = await query.graph({
      entity: 'inventory_level',
      fields: ['id'],
      filters: { inventory_item_id: item.id, location_id: stockLocationId },
    })

    if (existingLevels.length > 0) continue

    await createInventoryLevelsWorkflow(container).run({
      input: {
        inventory_levels: [
          {
            inventory_item_id: item.id,
            location_id: stockLocationId,
            stocked_quantity: OPENING_STOCK,
          },
        ],
      },
    })
    levelsCreated += 1
  }

  if (levelsCreated === 0) {
    reused(`${String(inventoryItems.length)} inventory levels at ${STOCK_LOCATION_NAME}`)
  } else {
    created(`${String(levelsCreated)} inventory levels — ${String(OPENING_STOCK)} units each`)
  }
  note('opening stock only. §21.4 makes stock_ledger the record of every movement')

  /* ---- 7. Fulfilment and shipping ---------------------------------------- */

  heading('7. Fulfilment and shipping (§18.1 — a cart needs somewhere to go)')

  const fulfillmentService = container.resolve(Modules.FULFILLMENT)
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  /* A shipping profile. Every shipping option belongs to one, Medusa creates no
     default, and an option without a profile is rejected at creation. */
  const [existingProfile] = await fulfillmentService.listShippingProfiles(
    { name: SHIPPING_PROFILE_NAME },
    { take: 1 },
  )
  let shippingProfileId: string

  if (existingProfile === undefined) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: SHIPPING_PROFILE_NAME, type: 'default' }] },
    })
    const profile = result[0]
    if (profile === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createShippingProfilesWorkflow returned no profile.')
    shippingProfileId = profile.id
    created(`shipping profile — ${SHIPPING_PROFILE_NAME}`)
  } else {
    shippingProfileId = existingProfile.id
    reused(`shipping profile — ${SHIPPING_PROFILE_NAME}`)
  }

  /*
   * A fulfilment set and its service zone.
   *
   * The service zone says *where* we deliver, and its geo zone is the single
   * country §1 scopes this business to. Get it wrong and the symptom is a
   * checkout reporting no delivery method for a perfectly ordinary Indian
   * pincode — which the storefront surfaces as "we do not have a delivery
   * method for that pincode yet": correct, and thoroughly unhelpful.
   */
  const [existingSet] = await fulfillmentService.listFulfillmentSets(
    { name: FULFILMENT_SET_NAME },
    { take: 1, relations: ['service_zones'] },
  )

  let serviceZoneId: string

  if (existingSet === undefined) {
    const fulfillmentSet = await fulfillmentService.createFulfillmentSets({
      name: FULFILMENT_SET_NAME,
      type: 'shipping',
      service_zones: [
        {
          name: 'India',
          geo_zones: [{ country_code: REGION.countries[0], type: 'country' }],
        },
      ],
    })

    const zone = fulfillmentSet.service_zones?.[0]
    if (zone === undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createFulfillmentSets returned no service zone.')
    serviceZoneId = zone.id
    created(`fulfilment set — ${FULFILMENT_SET_NAME}, serving IN`)

    /*
     * Link it to the stock location. Without this the set has no origin and
     * every shipping option it carries is filtered out of a real cart — the
     * option exists, the admin can see it, and the customer is told there is no
     * delivery method. That is the most confusing way for this to fail.
     */
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: stockLocationId },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    created(`linked to ${STOCK_LOCATION_NAME}`)
  } else {
    const zone = existingSet.service_zones?.[0]
    if (zone === undefined) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Fulfilment set \`${FULFILMENT_SET_NAME}\` exists with no service zone. Delete it in ` +
          'the admin and re-run this seed — a set without a zone serves nowhere.',
      )
    }
    serviceZoneId = zone.id
    reused(`fulfilment set — ${FULFILMENT_SET_NAME}`)
  }

  /* The options themselves. */
  for (const option of SHIPPING_OPTIONS) {
    const [existingOption] = await fulfillmentService.listShippingOptions(
      { name: option.name },
      { take: 1 },
    )

    if (existingOption !== undefined) {
      reused(`${option.name} — ₹${String(option.price)}`)
      continue
    }

    await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: option.name,
          service_zone_id: serviceZoneId,
          shipping_profile_id: shippingProfileId,
          provider_id: FULFILMENT_PROVIDER,
          price_type: 'flat',
          type: {
            label: option.name,
            description: option.name,
            // Medusa's own shipping-option code. Not a §21.2 tag.
            code: option.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          },
          prices: [{ currency_code: REGION.currency_code, amount: option.price }],
          /*
           * Both rules are required for an option to be *selectable by a
           * customer*. Without them Medusa treats it as admin-only: the option
           * exists, the admin sees it, and the storefront's shipping list comes
           * back empty.
           */
          rules: [
            { attribute: 'enabled_in_store', value: 'true', operator: 'eq' },
            { attribute: 'is_return', value: 'false', operator: 'eq' },
          ],
        },
      ],
    })
    created(`${option.name} — ₹${String(option.price)}`)
  }

  note('placeholder rates. Real ones come from the Shiprocket account (E0.13)')

  /* ---- 8. Publishable API key (the storefront cannot call without one) ---- */

  /*
   * §26.2's store API refuses an unkeyed request, and the key is also what binds
   * a cart to a sales channel — so this is not a convenience, it is the
   * difference between a storefront that loads and one that 401s on every route.
   *
   * Seeded here rather than created by hand in the admin for the reason the rest
   * of this script exists: a value a developer has to go and click for is a value
   * that differs between every environment, and this one ends up pasted into
   * Vercel. The token is printed because a publishable key is not a secret —
   * §30.1's inventory lists it as public by design, it ships in the storefront's
   * own requests, and treating it as sensitive here would be theatre.
   *
   * Idempotent like every other step: re-running prints the same token rather
   * than minting a second key. Two publishable keys against one sales channel is
   * not an error Medusa reports, it is just a second value that also works — and
   * that is precisely the state in which somebody sets the wrong one in
   * production and spends an afternoon on it.
   */

  heading('8. Publishable API key (§26.2 — the storefront cannot call without one)')

  const [existingKey] = await apiKeyService.listApiKeys(
    { title: PUBLISHABLE_KEY_TITLE, type: 'publishable' },
    { take: 1 },
  )
  let publishableKey: string

  if (existingKey === undefined) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: PUBLISHABLE_KEY_TITLE,
            type: 'publishable',
            /*
             * No admin user exists in a fresh seed, and `created_by` is a free
             * string rather than a foreign key. Naming the script is more useful
             * to whoever finds this key later than a user id that resolves to
             * nobody.
             */
            created_by: 'seed',
          },
        ],
      },
    })
    const key = result[0]
    if (key === undefined) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, 'createApiKeysWorkflow returned no key.')
    }

    /*
     * The link is a separate workflow, and skipping it is the subtle failure:
     * the key authenticates, every /store call gets a 200, and every product
     * list comes back empty because the key is scoped to no channel at all.
     */
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [salesChannelId] },
    })

    publishableKey = key.token
    created(`${PUBLISHABLE_KEY_TITLE} — linked to ${SALES_CHANNEL_NAME}`)
  } else {
    publishableKey = existingKey.token
    reused(`${PUBLISHABLE_KEY_TITLE} — ${existingKey.redacted}`)
  }

  note('')
  note("Set this in the storefront's .env.local — the variable is documented in")
  note('apps/storefront/.env.example — and in the Vercel project:')
  note('')
  note(`  MEDUSA_PUBLISHABLE_KEY=${publishableKey}`)
  note('')

  /* ---- 9. What is still missing, stated ---------------------------------- */

  heading('9. What this environment still does not have')

  note("no Razorpay      — E0.13 account work; §18.2's UPI, cards and net banking")
  note('no Shiprocket    — E0.13. Fulfilment is manual, which is honest for now')
  note('no COD rules     — §20.1 gates COD by value and pincode; E7, Sprint 4')
  note("no GST invoicing — §30.4 and G7's gapless sequence; E7, Sprint 4")
  note('')
  note('An order can be placed, and lands in `pending_payment` — which §43.3 says')
  note('only a signature-verified payment webhook may move it out of. For a')
  note('cash-on-delivery order that is the correct resting place, not a gap.')

  OUT.write('\nSeed complete.\n\n')
  logger.info('E0.9 seed complete.')
}
