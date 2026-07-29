import { model } from '@medusajs/framework/utils'

import { BundleComponent } from './bundle-component'

/**
 * §21.3 — a bundle.
 *
 * > "Bundles are real products, not a cart trick. A bundle has its own page, its
 * >  own photography, its own SEO, and its own price — while drawing stock from
 * >  its component variants so inventory stays accurate."
 *
 * "Real product" is why this table is thin. The bundle *is* a Medusa product:
 * title, handle, description, price, images, collections and SEO all live in the
 * engine, and rebuilding any of that is §26.2's warning about how a headless
 * build wastes a month. This row adds only what the engine has no concept of —
 * which components it draws from, and what kind of bundle it is.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THERE IS NO `availability` COLUMN, AND THAT IS THE DESIGN
 *
 * §21.3: "when a component runs out the bundle is automatically marked
 * unavailable — **this must be automatic, because it will not be caught manually
 * during a festive rush**." The ERD says the same thing in the schema:
 * `bundle.availability` is marked "DERIVED, never stored".
 *
 * A stored flag is correct until the moment it matters most: two orders landing
 * on the last teddy inside ninety seconds. So availability is computed on every
 * read by `deriveBundleAvailability` in `@tmm/catalogue`, from the components'
 * live stock. It cannot be stale because it is never stored.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const Bundle = model.define('bundle', {
  id: model.id().primaryKey(),

  /** The engine's `product.id` for the bundle's own product page. Not an FK — §4.2. */
  product_id: model.text(),

  /**
   * The engine's `product_variant.id` that a customer actually adds to the cart.
   * A fixed bundle has exactly one; this is the id `planReservation` expands.
   */
  variant_id: model.text(),

  /** §21.3's two kinds. Both derive availability and lead time identically. */
  kind: model.enum(['fixed', 'build_your_own']),

  /**
   * The bundle's own assembly and gift-wrapping time, in days.
   *
   * It participates in the **maximum** with the components' lead times, not in a
   * sum — the box is packed while the teddy is being embroidered, not afterwards
   * (§21.3: "a bundle inherits the longest lead time of its components").
   */
  own_lead_time_days: model.number().default(0),

  components: model.hasMany(() => BundleComponent, { mappedBy: 'bundle' }),
})
  .indexes([
    { on: ['product_id'], unique: true, where: 'deleted_at IS NULL' },
    // The reservation path's lookup: "is this cart line a bundle, and if so what
    // does it draw from?" It runs on every checkout, before the stock claim.
    { on: ['variant_id'], unique: true, where: 'deleted_at IS NULL' },
  ])
