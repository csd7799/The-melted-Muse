import { model } from '@medusajs/framework/utils'

import { PersonalisationArea } from './personalisation-area'

/**
 * §28.2 — `personalisation_template`.
 *
 * > "Defines what can be personalised on a product and how it will be printed."
 *
 * Roadmap **E4.1**. This is the persistence for the `PersonalisationTemplate`
 * type in `@tmm/personalisation-core`; the rules that read it — the constraint
 * engine (E4.2) and the server-side price computation (E4.6) — live there and
 * are exhaustively tested without a database. This table holds no logic.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO COLUMNS THIS TABLE DOES NOT HAVE, ON PURPOSE
 *
 * **No price.** §27.2 calls a client-supplied price "the single most commonly
 * exploited weakness in custom e-commerce builds" (risk R7). The surcharge lives
 * per area, and it is read server-side; nothing about a template is priced.
 *
 * **No rendered preview.** §14.3: the design is "stored as structured data,
 * never as a rendered image alone", and "the browser preview is never used as
 * the print source". `base_image_id` points at the photograph the studio
 * composites *over*; the print master is generated from the structured values at
 * the stated DPI and colour profile, by E5's worker.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const PersonalisationTemplate = model.define('personalisation_template', {
  id: model.id().primaryKey(),

  /**
   * The engine's `product.id`. Not a foreign key — §4.2's module boundary rule,
   * consistent with every other cross-module reference in this codebase.
   */
  product_id: model.text(),

  /**
   * The photograph the live preview composites over (§19, E4.5): "a live preview
   * composited over a real product photograph". Nullable while a template is
   * being drafted, because the shoot and the template are built by different
   * people at different times — and requiring it up front would mean templates
   * cannot be prepared before the photography lands, which is the ordering
   * §11.2a warns actually happens.
   */
  base_image_id: model.text().nullable(),

  /* ── Where the print appears ON that photograph (§19, E4.5) ──────────────
   *
   * ─────────────────────────────────────────────────────────────────────────
   * TWO COORDINATE SYSTEMS, AND THE SCHEMA ONLY HAD ONE
   *
   * The print specification below is a physical object measured in millimetres.
   * `base_image_id` is a picture of that object, taken at some angle from some
   * distance. Nothing derives one from the other — a candle's 60 × 40 mm label
   * occupies the middle third of one photograph and the left quarter of the
   * next, and that is a fact about the shoot rather than about the print.
   *
   * §19 requires the live preview to be composited over a **real product
   * photograph**, so the missing fact has to be recorded. These four columns are
   * it: the printable rectangle's box on the base image.
   *
   * PERCENTAGES, NOT PIXELS. The same values then hold at every rendered size
   * and survive the photograph being re-exported at a different resolution —
   * which §7.3 makes likely, since the masters are archived separately from the
   * site and re-derived. A pixel offset silently becomes wrong the first time
   * somebody re-crops the shot.
   *
   * NULLABLE, LIKE `base_image_id` AND FOR THE SAME REASON. The shoot and the
   * template are prepared by different people at different times. A template
   * without a placement simply has no preview; I6's physical-sample gate is what
   * stops one reaching `published` unverified.
   * ─────────────────────────────────────────────────────────────────────────
   */
  preview_left_pct: model.number().nullable(),
  preview_top_pct: model.number().nullable(),
  preview_width_pct: model.number().nullable(),
  preview_height_pct: model.number().nullable(),

  /**
   * The printable rectangle's rotation on the photograph, degrees clockwise.
   *
   * A fact about the camera, not about the artwork — a label photographed a
   * couple of degrees off square. It composes with each area's own
   * `rotation_deg`, which is a design decision; `previewBoxFor` in
   * `@tmm/personalisation-core` adds the two.
   */
  preview_rotation_deg: model.number().default(0),

  /**
   * D3 / G5 — the production artefact this template ultimately yields. Mirrors
   * `ARTEFACT_TYPES` in `@tmm/personalisation-core`.
   *
   * `embroidery_stitch` is here rather than derived from the product category
   * because §E5.3 makes it a manual digitising task: a stitch file is produced
   * by a person, never by a renderer, and the pipeline has to know that before
   * it tries.
   */
  artefact_type: model.enum(['print_raster', 'print_vector', 'embroidery_stitch']),

  /* ── §14.3's print specification ───────────────────────────────────────── */

  /**
   * Physical print size in millimetres. Millimetres rather than pixels because
   * a print is a physical object: the pixel requirement is *derived* from these
   * and `required_dpi` by `minResolutionForArea`, and deriving it the other way
   * round means the physical size changes silently when the DPI does.
   */
  print_width_mm: model.number(),
  print_height_mm: model.number(),

  /**
   * The density the print master is generated at, and the floor an uploaded
   * image must clear at its area's physical size (§14.4 step 5).
   */
  required_dpi: model.number(),

  /** G4 / E5.4 — colour-managed output. e.g. `FOGRA39`, `sRGB`. */
  colour_profile: model.text(),

  /** §14.3 and E5.4. Bleed extends the sheet; the safe margin insets from it. */
  bleed_mm: model.number().default(0),
  safe_margin_mm: model.number().default(0),

  /**
   * Mirrors `TEMPLATE_STATUSES`.
   *
   * `sample_pending` is improvement **I6** / gap **G13**: a template may not go
   * live until a physical sample has been produced and verified, because a
   * template that looks correct on screen and prints wrong is discovered by a
   * customer otherwise. The verification record itself is E5.11's table; this
   * status is the state it moves.
   */
  status: model.enum(['draft', 'sample_pending', 'published', 'retired']).default('draft'),

  areas: model.hasMany(() => PersonalisationArea, { mappedBy: 'template' }),
})
  .indexes([
    // "Is this product personalisable, and how?" — read on every PDP render
    // (§12.1's personalisation entry zone) and on every add-to-cart.
    //
    // Not unique: a product may carry a retired template alongside its live one,
    // and §14.3's immutability rule means a retired template must stay readable
    // forever — orders placed against it still have to render and print.
    { on: ['product_id', 'status'] },
  ])
