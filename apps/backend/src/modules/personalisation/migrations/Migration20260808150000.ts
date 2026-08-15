import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * E4.5 — where the print appears **on the product photograph** (§19).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO COORDINATE SYSTEMS, AND THE SCHEMA ONLY EVER HAD ONE
 *
 * §14.3's print specification — `print_width_mm`, `print_height_mm`,
 * `required_dpi`, `bleed_mm`, `safe_margin_mm` — describes a physical object.
 * `personalisation_area`'s `x_mm`/`y_mm`/`width_mm`/`height_mm` place each area
 * within it. Both are millimetres, and together they are complete: they say
 * exactly what gets printed and where.
 *
 * `base_image_id` is something else entirely — a *picture* of that object, taken
 * at some angle from some distance. §19 requires the studio's live preview to be
 * composited over it:
 *
 *   > "A live preview composited over a real product photograph — mobile first,
 *   >  preview above, controls below, no pinch-to-position."
 *
 * And nothing in the schema said where on that photograph the print sits. No
 * arithmetic derives it: a candle's 60 × 40 mm label occupies the middle third
 * of one shot and the left quarter of the next. It is a fact about the shoot.
 *
 * Without it the preview has three options, and all three are bad — guess a
 * position, render the artwork beside the photograph rather than on it, or show
 * no preview at all. §19 exists because the third is what loses the sale and the
 * first is what produces a proofing queue of surprises.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * PERCENTAGES, NOT PIXELS. The values then hold at every rendered size and
 * survive the photograph being re-exported at a different resolution — which
 * §7.3 makes likely, because the masters are archived separately from the site
 * and re-derived. A pixel offset is silently wrong the first time somebody
 * re-crops the shot, and wrong in a way that looks like a rendering bug.
 *
 * NULLABLE, LIKE `base_image_id`. The shoot and the template are prepared by
 * different people at different times, and §11.2a warns that this ordering is
 * what actually happens. A template without a placement has no preview and says
 * so; **I6's physical-sample gate is what stops one reaching `published`**.
 *
 * @see packages/personalisation-core/src/preview-geometry.ts — the composition
 * @see apps/storefront/features/studio — the consumer
 */
export class Migration20260808150000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`ALTER TABLE "personalisation_template" ADD COLUMN IF NOT EXISTS "preview_left_pct" real NULL;`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD COLUMN IF NOT EXISTS "preview_top_pct" real NULL;`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD COLUMN IF NOT EXISTS "preview_width_pct" real NULL;`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD COLUMN IF NOT EXISTS "preview_height_pct" real NULL;`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD COLUMN IF NOT EXISTS "preview_rotation_deg" real NOT NULL DEFAULT 0;`);

    /*
     * All four or none, enforced rather than assumed.
     *
     * Three of four is the shape a half-finished admin form produces, and it is
     * the worst state to be in: `previewBoxFor` would compose a box from a
     * partial placement and the preview would render the customer's name
     * confidently in the wrong place. A null placement is a template that says
     * "no preview"; a partial one is a template that lies.
     */
    this.addSql(`
      ALTER TABLE "personalisation_template"
      ADD CONSTRAINT "personalisation_template_placement_is_whole"
      CHECK (
        num_nonnulls("preview_left_pct", "preview_top_pct", "preview_width_pct", "preview_height_pct")
        IN (0, 4)
      );
    `);

    /*
     * A placement must describe a box that is actually on the photograph.
     *
     * The bounds are on the *rectangle*, not merely on each number: a left of 90
     * with a width of 40 is four valid percentages describing something half off
     * the edge of the picture. Checked here rather than in the admin form
     * because §21.4's CSV import is a second writer, and it will not use the form.
     *
     * Rotation is deliberately unbounded beyond ±90: a photograph can be shot in
     * portrait against a landscape print, and refusing that would be this
     * constraint deciding photography.
     */
    this.addSql(`
      ALTER TABLE "personalisation_template"
      ADD CONSTRAINT "personalisation_template_placement_is_on_the_image"
      CHECK (
        "preview_left_pct" IS NULL
        OR (
          "preview_left_pct" >= 0 AND "preview_top_pct" >= 0
          AND "preview_width_pct" > 0 AND "preview_height_pct" > 0
          AND "preview_left_pct" + "preview_width_pct" <= 100
          AND "preview_top_pct" + "preview_height_pct" <= 100
        )
      );
    `);

    this.addSql(`
      ALTER TABLE "personalisation_template"
      ADD CONSTRAINT "personalisation_template_placement_rotation_is_sane"
      CHECK ("preview_rotation_deg" > -180 AND "preview_rotation_deg" <= 180);
    `);
  }

  override async down(): Promise<void> {
    for (const constraint of [
      "personalisation_template_placement_rotation_is_sane",
      "personalisation_template_placement_is_on_the_image",
      "personalisation_template_placement_is_whole",
    ]) {
      this.addSql(`ALTER TABLE "personalisation_template" DROP CONSTRAINT IF EXISTS "${constraint}";`);
    }

    // Dropping these loses a measurement taken by eye against a specific
    // photograph. It is not recoverable from anything else in the schema, and
    // re-taking it means opening every base image again — so a rollback here is
    // a decision to redo that work, not a free reversal.
    for (const column of [
      "preview_rotation_deg",
      "preview_height_pct",
      "preview_width_pct",
      "preview_top_pct",
      "preview_left_pct",
    ]) {
      this.addSql(`ALTER TABLE "personalisation_template" DROP COLUMN IF EXISTS "${column}";`);
    }
  }

}
