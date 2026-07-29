import { model } from '@medusajs/framework/utils'

/**
 * §7.1 — the five mandatory shots, as data the publish gate can read.
 *
 * WHY THIS TABLE EXISTS ALONGSIDE THE ENGINE'S `image`. Medusa's product images
 * are an ordered list of URLs. §7.1 is not a list of URLs — it is five *named
 * slots*, each with a required aspect ratio and a resolution floor, and a gate
 * that refuses publication until all five are filled. The engine has nowhere to
 * put `shot_type`, and a gate cannot be built on a column that does not exist.
 *
 * `alt_text` is NOT NULL here (the ERD says so, §33.1 requires it) whereas the
 * engine's is optional. That is the second reason this table exists: making the
 * engine's column mandatory would be a change to somebody else's schema.
 *
 * `product_id` is the engine's `product.id`, and is deliberately not a foreign
 * key — §4.2's rule is that nothing reaches across a module boundary into
 * another module's tables. Referential integrity is the application's obligation.
 */
export const ProductShot = model.define('product_shot', {
  id: model.id().primaryKey(),

  product_id: model.text(),

  /**
   * One of §7.1's six rows. Five are mandatory; `brand_edit` is the optional
   * sixth, named here so a product carrying one has somewhere legitimate to put
   * it rather than mislabelling it as one of the five.
   *
   * Mirrors `SHOT_TYPES` in `@tmm/catalogue`. The migration adds a CHECK
   * constraint over the same list — the ERD's rule is that enumerations are
   * "enforced by CHECK constraints that mirror the TypeScript unions".
   */
  shot_type: model.enum([
    'hero_lifestyle',
    'clean_product',
    'scale_reference',
    'texture_closeup',
    'packaging_gift',
    'brand_edit',
  ]),

  url: model.text(),

  /**
   * Stored, not derived, and stored as pixels rather than as a ratio string.
   *
   * A ratio recorded by hand is a ratio that can be recorded wrongly; the file
   * already knows its own dimensions, so the upload pipeline reads them and the
   * gate derives both the ratio and the short edge from these two numbers. This
   * also means re-running the gate after §7.1's spec changes needs no re-upload.
   */
  width_px: model.number(),
  height_px: model.number(),

  /**
   * §33.1, and the ERD marks it NOT NULL. Empty is refused by the publish gate
   * rather than by the column, because "" and "   " are both technically present
   * and neither is alt text — and the gate can explain that, where a constraint
   * cannot.
   */
  alt_text: model.text(),

  /** Display order within a slot. Two hero shots is legal; an arbitrary one is not. */
  position: model.number().default(0),
})
