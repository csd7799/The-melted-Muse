import { model } from '@medusajs/framework/utils'

import { PersonalisationTemplate } from './personalisation-template'

/**
 * §28.2 — `personalisation_area`.
 *
 * > "One editable region with its constraints and its price."
 *
 * This is the row the constraint engine reads. Every column below maps onto a
 * field of `TextArea` or `ImageArea` in `@tmm/personalisation-core`, and the
 * mapping is done once, in this module's service — so the browser and the server
 * validate against the same numbers, which is improvement **I3** and what makes
 * §27.2's "re-validate on the server" structural rather than disciplinary.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE TABLE FOR TWO SHAPES
 *
 * `TextArea` and `ImageArea` are a discriminated union in the domain; here they
 * are one table with `type` as the discriminant and the other side's columns
 * nullable. The alternative — two tables — makes "all areas of this template, in
 * order" a union query on the hottest read in the studio, and makes the position
 * columns, which both shapes share, exist twice.
 *
 * The cost is nullable columns that must not be null for their own type, and
 * that cost is paid by CHECK constraints in the migration rather than by
 * convention: a text area with no `max_characters` is a text field with no
 * limit, which is §14.6's charset rule quietly disabled.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const PersonalisationArea = model.define('personalisation_area', {
  id: model.id().primaryKey(),

  template: model.belongsTo(() => PersonalisationTemplate, { mappedBy: 'areas' }),

  /** Shown to the customer — "Name on the label", "Message inside". */
  name: model.text(),

  type: model.enum(['text', 'image']),

  /* ── Geometry, in millimetres from the print area's top-left ───────────── */

  /**
   * Millimetres, not fractions of the sheet and not pixels.
   *
   * Millimetres because this is where the print head goes, and because the
   * template's own size is already stated in millimetres — one unit for one
   * concept. The live preview (E4.5) divides by the template's size to place the
   * overlay, which is one division at the point of display; storing fractions
   * instead would move that division to the point of *production*, which is the
   * side where being wrong is expensive.
   *
   * May be negative, and legitimately: an area that runs into the bleed starts
   * outside the trimmed sheet. `areaFitsTemplate` in `@tmm/personalisation-core`
   * is what bounds it.
   */
  x_mm: model.number(),
  y_mm: model.number(),
  width_mm: model.number(),
  height_mm: model.number(),

  /** Degrees clockwise. §28.2 lists rotation; a rotated name on a candle label is common. */
  rotation_deg: model.number().default(0),

  /** Display and tab order in the studio (§33.2 — every action reachable by keyboard). */
  position: model.number().default(0),

  /* ── Price (§14.3, §27.2) ──────────────────────────────────────────────── */

  /**
   * Surcharge in **paise** when this area carries content. Integer, never
   * negative (§43.4).
   *
   * §27.2: the browser never sends a price. E4.6 computes the line's
   * personalisation surcharge by summing these server-side, from the areas the
   * design actually fills — which is why the figure lives here and not on the
   * design.
   */
  price_delta_minor: model.number().default(0),

  /** An area the customer may leave empty — an optional second line. */
  optional: model.boolean().default(false),

  /* ── Text constraints (§14.6). Null for an image area. ─────────────────── */

  max_characters: model.number().nullable(),

  /**
   * §14.6 excludes emoji **at the charset level** rather than by filtering them
   * out afterwards, and the domain's comment explains why: a filter silently
   * changes what the customer typed and prints something they did not approve.
   */
  allowed_charset: model.enum(['latin_basic', 'latin_extended', 'devanagari']).nullable(),

  /**
   * Font family names, and G4 makes them a licensing matter rather than a
   * styling one: the print master embeds the font, so a family listed here must
   * be one we hold an embedding licence for. The `font_asset` table that records
   * those licences arrives with E5.4.
   */
  allowed_fonts: model.json().nullable(),

  /**
   * Permitted ink colours, as design-token *names* rather than hex values.
   *
   * §5.1 forbids a raw hex anywhere outside the token source, and the CI gate
   * enforces it repository-wide — but the stronger reason is production: a hex
   * is an sRGB screen colour, and what goes on a candle label is a named ink in
   * the template's colour profile. Storing the name keeps the screen value and
   * the ink value from being confused for one another.
   */
  allowed_colours: model.json().nullable(),

  /* ── Image constraints (§14.4 step 5). Null for a text area. ───────────── */

  /**
   * The pixel floor an upload must clear, computed by `minResolutionForArea`
   * from `width_mm`/`height_mm` and the template's `required_dpi`.
   *
   * **Stored, not derived on read.** If a template's `required_dpi` is later
   * raised, designs already validated against the old figure must not
   * retroactively become invalid — §14.3's immutability rule reaching backwards.
   * A stored minimum is the record of what was actually asked of the customer at
   * the time.
   */
  min_resolution_width_px: model.number().nullable(),
  min_resolution_height_px: model.number().nullable(),
})
  .indexes([
    // "Every area of this template, in display order" — the studio's first query
    // and the constraint engine's input.
    { on: ['template_id', 'position'] },
  ])
