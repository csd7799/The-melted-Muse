import { Module } from '@medusajs/framework/utils'

import CatalogueModuleService from './service'

/**
 * The catalogue module — roadmap epic **E2**.
 *
 * Owns the five things §28.1's catalogue needs that the commerce engine has no
 * concept of:
 *
 * | Table | § | Why the engine cannot hold it |
 * |---|---|---|
 * | `product_shot` | §7.1 | The engine has an ordered list of images; §7.1 is five *named slots* with ratios and a gate |
 * | `product_tag_assignment` | §21.2 | The engine's tag has no `dimension`, so mood and occasion are the same kind of thing |
 * | `collection_rule` | §11.2 | The engine has manual collections only; automatic ones need a stored, evaluable rule |
 * | `bundle` / `bundle_component` | §21.3 | A bundle draws stock from component variants; the engine has no such relation |
 * | `stock_reservation` | §21.4 | The atomic claim, with the ledger invariant asserted inside the transaction |
 * | `redirect` | §9.3 | Slug immutability — "renaming creates a 301, stored in the database and managed from the admin panel" |
 *
 * Everything else about a product — title, handle, description, price,
 * variants, options, categories, collections, SEO — stays in Medusa. §26.2 is
 * explicit that rebuilding what the engine provides is the most common way a
 * headless build wastes a month.
 *
 * This file is the module's ONLY public surface (§4.2). Cross-module callers
 * reach the service through this export; nothing imports a model or a repository
 * directly. That constraint is what makes the modular monolith (D2) extractable
 * later without changing a single caller.
 */
export const CATALOGUE_MODULE = 'catalogue'

export default Module(CATALOGUE_MODULE, {
  service: CatalogueModuleService,
})

export { Bundle } from './models/bundle'
export { BundleComponent } from './models/bundle-component'
export { CollectionRule } from './models/collection-rule'
export { ProductShot } from './models/product-shot'
export { ProductTag } from './models/product-tag'
export { Redirect } from './models/redirect'
export { StockReservation } from './models/stock-reservation'
