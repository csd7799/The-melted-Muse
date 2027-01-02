/**
 * A dev fixture: make the seeded products actually buyable.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NEEDED, AND WHAT IT SAYS ABOUT THE SEED
 *
 * E0.9's seed creates products and their inventory ITEMS but deliberately no
 * inventory LEVELS — *"no inventory levels — E2 owns stock, and stock_ledger is
 * append-only (§21.4)"*. That reads as a clean deferral and is not one, because
 * Medusa refuses to add a `manage_inventory` variant to a cart unless it has a
 * level at a stock location linked to the cart's sales channel. The seeded
 * catalogue is therefore unbuyable, and it fails in two different ways:
 *
 *   - The teddy and the print render "Out of stock" with a disabled button.
 *   - The candle renders "Made to order" with an ENABLED "Add to cart", and the
 *     cart API answers 400: *"Sales channel … is not associated with any stock
 *     location for variant …"*. A page that offers to sell something the engine
 *     will not sell is the worse of the two.
 *
 * The candle's real problem is the modelling. `productionFor` in
 * `api/store/delivery-estimate/route.ts` states the rule the catalogue should
 * follow: *"A variant that does not manage inventory is made to order by
 * definition (§21.4 tracks those by daily capacity rather than by unit stock)."*
 * The seed sets `manage_inventory: true` on it anyway, which asks Medusa to
 * gate a poured-to-order candle on a unit count that nobody maintains.
 *
 * TEMPORARY. Both halves belong in E0.9's seed or in E2, whichever owns the
 * decision; they are here so the S3 walk could be run at all. See §7 of
 * docs/archive/e6-delivery-promise.md.
 *
 *   npx medusa exec ./src/scripts/e6-stock-fixture.ts
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'

/** Stocked goods: handle → units at the studio. */
const STOCKED: Record<string, number> = {
  'classic-teddy-14-inch': 12,
  'linen-bound-photo-print-a4': 30,
}

/** Made to order: capacity-gated (§21.4), so the engine must not gate it on units. */
const MADE_TO_ORDER = ['amber-oud-soy-candle']

const SALES_CHANNEL = 'The Melted Muse Storefront'

export default async function e6StockFixture({ container }: ExecArgs): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const inventory = container.resolve(Modules.INVENTORY)
  const productModule = container.resolve(Modules.PRODUCT)

  /*
   * The location linked to OUR sales channel, not `locations[0]`. Medusa's
   * starter data leaves a "Default Sales Channel" and its own warehouse in
   * place, and a level written there is invisible to a cart in this channel —
   * which surfaces as the same 400 as having no level at all.
   */
  const { data: channels } = await query.graph({
    entity: 'sales_channel',
    fields: ['id', 'name', 'stock_locations.id', 'stock_locations.name'],
    filters: { name: SALES_CHANNEL },
  })

  const locationId = (channels as { stock_locations: { id: string; name: string }[] }[])[0]
    ?.stock_locations?.[0]?.id

  if (locationId === undefined) {
    throw new Error(`no stock location linked to "${SALES_CHANNEL}" — run the seed first`)
  }

  const { data: products } = await query.graph({
    entity: 'product',
    fields: ['handle', 'variants.id', 'variants.inventory_items.inventory_item_id'],
    filters: { handle: [...Object.keys(STOCKED), ...MADE_TO_ORDER] },
  })

  for (const product of products as {
    handle: string
    variants: { id: string; inventory_items: { inventory_item_id: string }[] | null }[]
  }[]) {
    if (MADE_TO_ORDER.includes(product.handle)) {
      await productModule.updateProductVariants(
        { id: product.variants.map((variant) => variant.id) },
        { manage_inventory: false },
      )
      process.stdout.write(`  ~ ${product.handle} → made to order (manage_inventory: false)\n`)
      continue
    }

    const quantity = STOCKED[product.handle] ?? 0

    for (const variant of product.variants) {
      for (const link of variant.inventory_items ?? []) {
        const existing = await inventory.listInventoryLevels({
          inventory_item_id: link.inventory_item_id,
          location_id: locationId,
        })

        if (existing.length > 0) {
          // `inventory_item_id` + `location_id` identify the level; `id` alone
          // is not the documented selector and does not typecheck.
          await inventory.updateInventoryLevels([
            {
              inventory_item_id: link.inventory_item_id,
              location_id: locationId,
              stocked_quantity: quantity,
            },
          ])
          process.stdout.write(`  = ${product.handle} → ${String(quantity)} at the studio\n`)
        } else {
          await inventory.createInventoryLevels([
            {
              inventory_item_id: link.inventory_item_id,
              location_id: locationId,
              stocked_quantity: quantity,
            },
          ])
          process.stdout.write(`  + ${product.handle} → ${String(quantity)} at the studio\n`)
        }
      }
    }
  }
}
