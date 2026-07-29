import { model } from '@medusajs/framework/utils'

/**
 * §21.2 — the tagging layer.
 *
 * > "Categories describe what a product is. Tags describe what it is *for* — and
 * >  for a gifting store, the second matters more."
 *
 * WHY NOT THE ENGINE'S `product_tag`. Medusa's tag is a single `value` string
 * with no dimension. §21.2's whole design is four dimensions with fixed
 * vocabularies, and TECHNICAL_ARCHITECTURE.md §5.3 says exactly this: the tag
 * table is "constrained to §21.2's four dimensions via a `dimension` column".
 * Without it, `warm` (a mood) and `wedding` (an occasion) are the same kind of
 * thing, the gift finder cannot ask two separate questions, and the facet list
 * on the shop page is one flat pile.
 *
 * Roadmap E2 ships this in Phase 1 "even though most consumers are Phase 2" —
 * gift finder, occasion pages, facets, related products, email segmentation.
 * Tags applied as each product is created cost nothing; tags backfilled across a
 * live catalogue are a week of data entry nobody scheduled.
 */
export const ProductTag = model.define('product_tag_assignment', {
  id: model.id().primaryKey(),

  /** The engine's `product.id`. Not a foreign key — §4.2's module boundary. */
  product_id: model.text(),

  /** §21.2's four dimensions. CHECK-constrained in the migration. */
  dimension: model.enum(['occasion', 'recipient', 'mood', 'attribute']),

  /**
   * Lower-case, hyphenated. Validated against `TAG_VOCABULARY` in
   * `@tmm/catalogue` at the write boundary and by a CHECK constraint in the
   * migration — the constraint is the guarantee, the TypeScript is the error
   * message, the same division the compliance module uses.
   *
   * Free text here would become "Birthday", "birthday" and "bday" within a
   * month, and then the occasion page shows a third of its products.
   */
  value: model.text(),
})
  .indexes([
    // The two access patterns, and no others. §5.6: "indexes that exist for a
    // stated reason."
    //
    // (product_id) — "show me this product's tags", the PDP and the admin editor.
    // (dimension, value) — "every product tagged occasion=birthday", which is the
    // occasion landing page, the facet count, and the email segment.
    { on: ['product_id'] },
    { on: ['dimension', 'value'] },
    // A product carrying `occasion=birthday` twice is not twice as birthday-ish;
    // it is a double-click on a save button, and it inflates every facet count.
    // `where` keeps it soft-delete aware: a tag removed and re-added must not
    // collide with its own tombstone.
    { on: ['product_id', 'dimension', 'value'], unique: true, where: 'deleted_at IS NULL' },
  ])
