import { model } from '@medusajs/framework/utils'

/**
 * §11.2 — automatic collections.
 *
 * One row per automatic collection. The *rule* is stored as JSON and the
 * *evaluation* lives in `@tmm/catalogue`, which is the arrangement that keeps
 * three consumers honest: the storefront collection page, the Meilisearch
 * indexer (§16) and the admin's "which collections does this product belong to"
 * panel all call the same predicate. Expressed as three SQL queries, they must
 * agree; expressed as one function, they cannot disagree.
 *
 * `collection_id` is the engine's `product_collection.id` — Medusa owns the
 * collection itself (name, handle, SEO, the products of a *manual* collection).
 * This table adds only the thing the engine has no concept of: the rule that
 * decides membership automatically.
 *
 * A manual collection simply has no row here. That is why `type` is not a column
 * on this table — the presence of the row *is* the type.
 */
export const CollectionRule = model.define('collection_rule', {
  id: model.id().primaryKey(),

  /** The engine's `product_collection.id`. Not a foreign key — §4.2. */
  collection_id: model.text(),

  /**
   * Mirrors the `CollectionRule` discriminated union in `@tmm/catalogue`.
   * CHECK-constrained in the migration.
   */
  rule_type: model.enum(['price_band', 'bestsellers', 'new_arrivals', 'attribute', 'tag']),

  /**
   * The rule's parameters, shaped by `rule_type` — `{ max_price_minor,
   * requires_in_stock }`, `{ window_days, limit }`, `{ within_days }`,
   * `{ attribute }`, `{ dimension, values }`.
   *
   * JSON rather than five nullable column sets. Five sets of mostly-null columns
   * describe every rule badly; this describes each one exactly, and the shape is
   * validated by the TypeScript union at both read and write. The trade is that
   * Postgres cannot constrain the contents — which is why the write path parses
   * through `@tmm/catalogue` rather than trusting the column.
   *
   * Money inside is in **paise**, like everywhere else (§43.4). A `500` here
   * would put every product above ₹5 outside "Gifts under ₹500".
   */
  parameters: model.json(),

  /**
   * §11.2's phase column. A Phase 2 collection exists as a row from day one —
   * defining it costs nothing and the rule engine already supports it — but is
   * not published until its phase arrives.
   *
   * Publication is `product_collection`'s business, in the engine. This is the
   * planning fact, kept next to the rule so the two cannot drift.
   */
  phase: model.number().default(1),
})
  .indexes([
    // "Give me the rule for this collection", on every collection page render.
    { on: ['collection_id'], unique: true, where: 'deleted_at IS NULL' },
  ])
