import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, MedusaError, QueryContext } from '@medusajs/framework/utils'
import { deriveBundleAvailability, bundleLeadTimeDays } from '@tmm/catalogue'

import { CATALOGUE_MODULE } from '../../../../modules/catalogue'
import type CatalogueModuleService from '../../../../modules/catalogue/service'

/**
 * `GET /store/product-page/:handle` — the PDP payload.
 *
 * TECHNICAL_ARCHITECTURE.md §6.2 names this `GET /store/products/:slug`. It is
 * served here instead because Medusa's own store router already owns
 * `/store/products/:id`, and two route files claiming one path segment under
 * different parameter names collide on the first product whose handle looks like
 * an id. The payload is §6.2's; only the path differs.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE REQUEST, NOT SIX (§25.1, §29.2)
 *
 * §25.1 requires product data in the initial HTML payload and §29.2 budgets this
 * page's Core Web Vitals. A storefront that fetches the product, then its shots,
 * then its tags, then its bundle availability makes four sequential round-trips
 * before the first byte, on the highest-traffic page type in the site.
 *
 * EVERY NUMBER IS COMPUTED HERE (§27.2). Price, availability, lead time and the
 * bundle's purchasable quantity are all decided server-side. The browser renders
 * them; it never determines them, and it is never asked to.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * DRAFTS ARE 404, NOT 403. An unpublished product must be indistinguishable from
 * a non-existent one to an anonymous caller — otherwise this endpoint enumerates
 * the unreleased catalogue, and a festive drop prepared eight weeks ahead
 * (§11.2) leaks before its campaign.
 */

/** Paise per rupee. Named so the multiplication below is not a bare `100`. */
const MINOR_UNITS_PER_MAJOR = 100

/**
 * Medusa's decimal amount → §43.4's integer paise.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS A CONVERSION, NOT A ROUNDING, AND GETTING IT WRONG IS A 100× ERROR
 *
 * Medusa **v2** stores prices as a decimal in the currency's MAJOR unit — the
 * seed writes `price: 1499.0` for a ₹1,499 candle and the `price` table holds
 * `1499`. Medusa v1 stored minor units, and this route was written to v1's
 * assumption: it passed the amount through with only a `Math.round`, so
 * `price_minor` carried 1499 for a product costing ₹1,499.
 *
 * §43.4's contract is integer paise, so the storefront formatted 1499 paise and
 * rendered **₹14.99**. Every price in the shop was a hundredth of itself — and
 * it is the kind of wrong that looks like a plausible number rather than like a
 * bug, which is why it survived to be found by fetching the endpoint.
 *
 * `Math.round` after the multiply, not before: a promotion taking 33% off ₹799
 * produces 535.33, and rounding first would lose the paise the discount created.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function toMinorUnits(majorAmount: number | null | undefined): number {
  return Math.round((majorAmount ?? 0) * MINOR_UNITS_PER_MAJOR)
}

/**
 * §26.2 — the market is India and prices are quoted in rupees.
 *
 * Lower-case because that is how Medusa stores a currency code; a request
 * carrying `INR` is normalised rather than rejected, since the casing of a query
 * parameter is not something a storefront should have to know.
 */
const DEFAULT_CURRENCY = 'inr'
const SUPPORTED_CURRENCIES: readonly string[] = [DEFAULT_CURRENCY, 'eur']

/**
 * The slice of the remote-query result this route reads.
 *
 * Declared rather than inferred: `query.graph` returns `any[]` for entries it
 * has no generated type for, and an `any` flowing into a response body is how a
 * field silently becomes `undefined` in production. One cast, at one boundary,
 * against a type that says what was asked for.
 */
type QueriedProduct = {
  id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  status: string
  metadata: Record<string, unknown> | null
  categories: { name: string; handle: string }[] | null
  variants:
    | {
        id: string
        title: string
        sku: string | null
        manage_inventory: boolean
        allow_backorder: boolean
        options: { option: { title: string } | null; value: string }[] | null
        calculated_price: { calculated_amount: number; original_amount: number | null } | null
        inventory_items:
          | {
              required_quantity: number
              inventory: {
                location_levels: { stocked_quantity: number; reserved_quantity: number }[] | null
              } | null
            }[]
          | null
      }[]
    | null
}

/** Available-to-promise across every location, in the engine's own terms. */
function stockedFor(variant: NonNullable<QueriedProduct['variants']>[number]): number {
  let lowest = Number.POSITIVE_INFINITY

  for (const link of variant.inventory_items ?? []) {
    const levels = link.inventory?.location_levels ?? []
    const available = levels.reduce(
      (sum, level) => sum + (level.stocked_quantity - level.reserved_quantity),
      0,
    )
    // A variant may consume several inventory items (a gift set assembled from
    // parts). It can be made as many times as its scarcest input allows —
    // divided by how many of that input one unit needs, not by the item count.
    lowest = Math.min(lowest, Math.floor(available / Math.max(1, link.required_quantity)))
  }

  return lowest === Number.POSITIVE_INFINITY ? 0 : Math.max(0, lowest)
}

/**
 * §12.1: "Unavailable combinations disabled **with a reason**."
 *
 * The reason is computed here rather than in the browser, because a boolean
 * cannot be turned back into an explanation and because §33.2's rule — state the
 * problem and the remedy — applies to a disabled swatch as much as to a form
 * error.
 */
function availabilityOf(
  variant: NonNullable<QueriedProduct['variants']>[number],
  heldElsewhere: number,
): { available: boolean; unavailable_reason: string | null } {
  if (!variant.manage_inventory) {
    // Made to order: §21.4 tracks these by production capacity per day rather
    // than by unit stock, and E6's delivery promise is what gates them.
    return { available: true, unavailable_reason: null }
  }

  const available = stockedFor(variant) - heldElsewhere

  if (available > 0) return { available: true, unavailable_reason: null }

  if (variant.allow_backorder) {
    return { available: true, unavailable_reason: null }
  }

  return {
    available: false,
    unavailable_reason: 'Out of stock — tell us and we will email you when it is back.',
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const handle = req.params['handle']
  if (handle === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'A product handle is required.')
  }

  // Inferred, not annotated as `RemoteQueryFunction`. The container returns
  // `Omit<RemoteQueryFunction, symbol>` — awilix strips symbol-keyed members on
  // resolve, and one of those carries the call signature, so the annotation is
  // strictly wrong even though every property this file uses survives. `.graph`
  // is a string key and is present either way.
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  const requested = req.query['currency_code']
  const currencyCode =
    typeof requested === 'string' && SUPPORTED_CURRENCIES.includes(requested.toLowerCase())
      ? requested.toLowerCase()
      : DEFAULT_CURRENCY

  const { data } = await query.graph({
    entity: 'product',
    fields: [
      'id',
      'handle',
      'title',
      'subtitle',
      'description',
      'status',
      'metadata',
      'categories.name',
      'categories.handle',
      'variants.id',
      'variants.title',
      'variants.sku',
      'variants.manage_inventory',
      'variants.allow_backorder',
      'variants.options.value',
      'variants.options.option.title',
      'variants.calculated_price.*',
      'variants.inventory_items.required_quantity',
      'variants.inventory_items.inventory.location_levels.stocked_quantity',
      'variants.inventory_items.inventory.location_levels.reserved_quantity',
    ],
    filters: { handle },
    /*
     * A price is only a price in a currency (§26.2).
     *
     * `variants.calculated_price` is a computed field: Medusa's pricing module
     * resolves it against a context, and without one it refuses the whole query
     * with "Method calculatePrices requires currency_code in the pricing
     * context" — a 400 on every product, not a null price on one. That is the
     * right refusal; a price module that guessed a currency would be a worse
     * thing to own.
     *
     * INR is the default because it is the market (§26.2 — prices are shown
     * tax-inclusive in rupees, and §12.1's title block states as much). It is
     * read from the query string rather than hard-coded so the same endpoint can
     * serve a second region without a second route; anything unrecognised falls
     * back rather than erroring, because a malformed query parameter should not
     * be able to take a product page down.
     */
    context: {
      variants: {
        calculated_price: QueryContext({ currency_code: currencyCode }),
      },
    },
  })

  const product = (data as unknown as QueriedProduct[])[0]

  // Absent or not yet published — the same answer for both. See the header note.
  if (product === undefined || product.status !== 'published') {
    res.status(404).json({
      code: 'product_not_found',
      message: `No published product with handle \`${handle}\`.`,
    })
    return
  }

  /* ── Our own tables: shots (§7.1), tags (§21.2), bundle (§21.3) ─────────── */

  const [shotRows, tagRows, bundleRows] = await Promise.all([
    catalogue.listProductShots({ product_id: product.id }),
    catalogue.listProductTags({ product_id: product.id }),
    catalogue.listBundles({ product_id: product.id }),
  ])

  const variants = product.variants ?? []
  const held = await catalogue.heldQuantities(variants.map((variant) => variant.id))

  const bundle = bundleRows[0]
  let bundlePayload: {
    kind: string
    in_stock: boolean
    max_purchasable: number
    lead_time_days: number
  } | null = null

  if (bundle !== undefined) {
    const components = await catalogue.listBundleComponents({ bundle_id: bundle.id })

    // Component stock, reservation-aware. A bundle whose teddy is entirely
    // reserved by carts in checkout is not purchasable, and §21.3 requires that
    // to be automatic rather than noticed.
    const componentHeld = await catalogue.heldQuantities(
      components.map((component) => component.variant_id),
    )

    const componentStock = await Promise.all(
      components.map(async (component) => {
        const { data: variantData } = await query.graph({
          entity: 'variant',
          fields: [
            'id',
            'inventory_items.required_quantity',
            'inventory_items.inventory.location_levels.stocked_quantity',
            'inventory_items.inventory.location_levels.reserved_quantity',
          ],
          filters: { id: component.variant_id },
        })

        const asVariant = (variantData as unknown as QueriedProduct['variants'])?.[0]

        return {
          variant_id: component.variant_id,
          quantity_per_bundle: component.quantity_per_bundle,
          available_quantity: Math.max(
            0,
            (asVariant === undefined ? 0 : stockedFor(asVariant)) -
              (componentHeld.get(component.variant_id) ?? 0),
          ),
          // Per-component lead time lands with E6, which owns lead-time classes.
          // Zero until then, so the bundle inherits the bundle's own figure
          // rather than a number nobody computed.
          lead_time_days: 0,
        }
      }),
    )

    const availability = deriveBundleAvailability(componentStock)

    bundlePayload = {
      kind: bundle.kind,
      in_stock: availability.in_stock,
      max_purchasable: availability.max_purchasable,
      lead_time_days: bundleLeadTimeDays(componentStock, bundle.own_lead_time_days),
    }
  }

  /* ── Compose ────────────────────────────────────────────────────────────── */

  const metadata = product.metadata ?? {}
  const leadTimeDays = Number(metadata['lead_time_days'] ?? 0)

  res.status(200).json({
    id: product.id,
    handle: product.handle,
    title: product.title,
    subtitle: product.subtitle,
    description: product.description,

    variants: variants.map((variant) => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku,
      // §43.4 — paise, integer. See `toMinorUnits`: Medusa v2 stores the major
      // unit, so this is a conversion and not just a rounding.
      price_minor: toMinorUnits(variant.calculated_price?.calculated_amount),
      compare_at_minor:
        variant.calculated_price?.original_amount == null
          ? null
          : toMinorUnits(variant.calculated_price.original_amount),
      ...availabilityOf(variant, held.get(variant.id) ?? 0),
      options: Object.fromEntries(
        (variant.options ?? []).map((option) => [option.option?.title ?? 'Option', option.value]),
      ),
    })),

    shots: shotRows.map((shot) => ({
      shot_type: shot.shot_type,
      url: shot.url,
      alt_text: shot.alt_text,
      width_px: shot.width_px,
      height_px: shot.height_px,
    })),

    tags: tagRows.map((tag) => ({
      dimension: tag.dimension,
      value: tag.value,
      // "raksha-bandhan" → "Raksha bandhan". The stored form is the contract
      // (§21.2's closed vocabulary); this is presentation only, and it lives on
      // the server so every surface capitalises identically.
      label: tag.value.replace(/-/g, ' ').replace(/^./, (first) => first.toUpperCase()),
    })),

    personalisable: tagRows.some(
      (tag) => tag.dimension === 'attribute' && tag.value === 'personalisable',
    ),

    bundle: bundlePayload,
    lead_time_days: bundlePayload?.lead_time_days ?? (Number.isFinite(leadTimeDays) ? leadTimeDays : 0),

    category: product.categories?.[0] ?? null,

    seo: {
      title: (metadata['seo_title'] as string | undefined) ?? null,
      description: (metadata['seo_description'] as string | undefined) ?? null,
    },
  })
}
