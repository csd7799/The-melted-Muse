import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Roadmap **E4.1** — §28.2's four personalisation tables.
 *
 * Two things in here are more than schema, and both are §14.3's immutability
 * rule made structural rather than remembered:
 *
 *   1. **`design` rows are frozen once `ordered`** — by trigger, so no code path
 *      can edit what a customer approved. §28.2: "if a template is later edited
 *      … every past order must still show and print exactly what the customer
 *      approved. Without the snapshot, editing a template silently rewrites
 *      history, and disputes become unanswerable."
 *   2. **A published template's areas cannot be a lie** — the CHECK constraints
 *      below make a text area without a character limit, or an image area
 *      without a stored resolution floor, unrepresentable. §14.6's emoji
 *      exclusion and §14.4's DPI gate both depend on those columns being
 *      present, and a nullable column that "should" be filled is one that is
 *      empty on exactly the template nobody re-checked.
 *
 * Every enumeration mirrors a TypeScript union in `@tmm/personalisation-core`,
 * per the ERD's cross-cutting rule. Every index has its reason written above it
 * (§5.6).
 */
export class Migration20260729160000 extends Migration {

  override async up(): Promise<void> {

    /* ── personalisation_template (§28.2, §14.3) ───────────────────────────── */

    this.addSql(`create table if not exists "personalisation_template" ("id" text not null, "product_id" text not null, "base_image_id" text null, "artefact_type" text check ("artefact_type" in ('print_raster', 'print_vector', 'embroidery_stitch')) not null, "print_width_mm" real not null, "print_height_mm" real not null, "required_dpi" integer not null, "colour_profile" text not null, "bleed_mm" real not null default 0, "safe_margin_mm" real not null default 0, "status" text check ("status" in ('draft', 'sample_pending', 'published', 'retired')) not null default 'draft', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "personalisation_template_pkey" primary key ("id"));`);

    // "Is this product personalisable, and how?" — every PDP render (§12.1's
    // personalisation entry zone) and every add-to-cart. Not unique: a retired
    // template stays alongside its replacement, because §14.3 requires orders
    // placed against it to keep rendering forever.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_personalisation_template_product_status" ON "personalisation_template" ("product_id", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_personalisation_template_deleted_at" ON "personalisation_template" ("deleted_at") WHERE deleted_at IS NULL;`);

    // A print with no size, or at no density, is not a print specification.
    this.addSql(`ALTER TABLE "personalisation_template" ADD CONSTRAINT "personalisation_template_positive_print_area" CHECK ("print_width_mm" > 0 AND "print_height_mm" > 0);`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD CONSTRAINT "personalisation_template_positive_dpi" CHECK ("required_dpi" > 0);`);
    this.addSql(`ALTER TABLE "personalisation_template" ADD CONSTRAINT "personalisation_template_non_negative_margins" CHECK ("bleed_mm" >= 0 AND "safe_margin_mm" >= 0);`);

    /* ── personalisation_area (§28.2, §14.3, §14.6) ────────────────────────── */

    this.addSql(`create table if not exists "personalisation_area" ("id" text not null, "template_id" text not null, "name" text not null, "type" text check ("type" in ('text', 'image')) not null, "x_mm" real not null, "y_mm" real not null, "width_mm" real not null, "height_mm" real not null, "rotation_deg" real not null default 0, "position" integer not null default 0, "price_delta_minor" integer not null default 0, "optional" boolean not null default false, "max_characters" integer null, "allowed_charset" text check ("allowed_charset" in ('latin_basic', 'latin_extended', 'devanagari')) null, "allowed_fonts" jsonb null, "allowed_colours" jsonb null, "min_resolution_width_px" integer null, "min_resolution_height_px" integer null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "personalisation_area_pkey" primary key ("id"));`);

    // Both tables live in THIS module, so this crosses no boundary — §4.2 is
    // about reaching into another module's schema, not about declining
    // referential integrity within one's own.
    this.addSql(`ALTER TABLE "personalisation_area" ADD CONSTRAINT "personalisation_area_template_id_foreign" FOREIGN KEY ("template_id") REFERENCES "personalisation_template" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    // "Every area of this template, in display order" — the studio's first
    // query, the constraint engine's input, and §33.2's tab order.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_personalisation_area_template_position" ON "personalisation_area" ("template_id", "position") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_personalisation_area_deleted_at" ON "personalisation_area" ("deleted_at") WHERE deleted_at IS NULL;`);

    // An area with no extent cannot hold anything. x/y are deliberately NOT
    // constrained: an area may start outside the trimmed sheet and run into the
    // bleed, which is what bleed is for.
    this.addSql(`ALTER TABLE "personalisation_area" ADD CONSTRAINT "personalisation_area_positive_size" CHECK ("width_mm" > 0 AND "height_mm" > 0);`);

    // §27.2 / §43.4 — a surcharge is a non-negative integer number of paise. A
    // negative one is a discount smuggled in through the personalisation path.
    this.addSql(`ALTER TABLE "personalisation_area" ADD CONSTRAINT "personalisation_area_non_negative_surcharge" CHECK ("price_delta_minor" >= 0);`);

    // THE CONSTRAINT THAT MATTERS. Each shape must carry its own constraints.
    //
    // A text area with a null `max_characters` is a text field with no limit —
    // §14.6's cap silently absent — and a null `allowed_charset` is its emoji
    // exclusion silently absent with it. An image area with no stored resolution
    // floor is §14.4 step 5 not running at all: every upload passes.
    //
    // The service refuses these too, with an explanation. This is the guarantee
    // for the paths that do not go through the service — §21.4's CSV import
    // being the real one.
    this.addSql(`
      ALTER TABLE "personalisation_area" ADD CONSTRAINT "personalisation_area_shape_constraints" CHECK (
        ("type" = 'text'  AND "max_characters" IS NOT NULL AND "max_characters" > 0
                          AND "allowed_charset" IS NOT NULL)
     OR ("type" = 'image' AND "min_resolution_width_px" IS NOT NULL AND "min_resolution_width_px" > 0
                          AND "min_resolution_height_px" IS NOT NULL AND "min_resolution_height_px" > 0)
      );
    `);

    /* ── design (§28.2, §14.3) ─────────────────────────────────────────────── */

    // NOTE the absence of a price column. §27.2: the browser never determines a
    // number that becomes money, and the surcharge is recomputed server-side
    // from the areas this design fills on every add-to-cart and again at
    // checkout. A column here would be a column a request body could reach.
    this.addSql(`create table if not exists "design" ("id" text not null, "customer_id" text null, "template_id" text not null, "values" jsonb not null, "preview_url" text null, "status" text check ("status" in ('draft', 'attached', 'ordered')) not null default 'draft', "expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "design_pkey" primary key ("id"));`);

    // §18.3's account page: "this customer's saved designs".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_customer" ON "design" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_template" ON "design" ("template_id") WHERE deleted_at IS NULL;`);
    // The retention sweeper (§14.4 step 8 — abandoned uploads deleted after 30
    // days). Partial, because only drafts expire on this clock: an ordered
    // design is kept for the reorder window and purged by §30.3's schedule
    // instead, and indexing every design ever ordered would grow forever to
    // answer a question that never asks about them.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_expiry_sweep" ON "design" ("expires_at") WHERE "status" = 'draft' AND "expires_at" IS NOT NULL AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_deleted_at" ON "design" ("deleted_at") WHERE deleted_at IS NULL;`);

    /* ── design_asset (§28.2, §14.4) ───────────────────────────────────────── */

    this.addSql(`create table if not exists "design_asset" ("id" text not null, "design_id" text not null, "original_url" text not null, "processed_url" text null, "print_master_url" text null, "width_px" integer not null, "height_px" integer not null, "byte_size" integer not null, "detected_mime_type" text null, "dpi_at_print_size" integer null, "scan_status" text check ("scan_status" in ('pending', 'clean', 'infected')) not null default 'pending', "moderation_status" text check ("moderation_status" in ('pending', 'passed', 'flagged', 'rejected')) not null default 'pending', "exif_stripped" boolean not null default false, "background_removed" boolean not null default false, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "design_asset_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "design_asset" ADD CONSTRAINT "design_asset_design_id_foreign" FOREIGN KEY ("design_id") REFERENCES "design" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_asset_design" ON "design_asset" ("design_id") WHERE deleted_at IS NULL;`);
    // The scanner's and the moderator's work queues, and §30's audit question
    // "is anything unscanned still reachable?". Partial in both cases: a clean,
    // passed asset appears in neither, and those are the overwhelming majority.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_asset_scan_queue" ON "design_asset" ("scan_status") WHERE "scan_status" <> 'clean' AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_asset_moderation_queue" ON "design_asset" ("moderation_status") WHERE "moderation_status" <> 'passed' AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_asset_deleted_at" ON "design_asset" ("deleted_at") WHERE deleted_at IS NULL;`);

    // An image with no pixels is not an image; a file of no bytes was not
    // uploaded. §14.4 step 2 reads both from the file itself rather than from
    // what the client claimed, so a zero here means the pipeline did not run.
    this.addSql(`ALTER TABLE "design_asset" ADD CONSTRAINT "design_asset_positive_dimensions" CHECK ("width_px" > 0 AND "height_px" > 0 AND "byte_size" > 0);`);

    // Decision C2 — 15 MB, settling §14.4's figure against §43.5's 20 MB. The
    // same number is enforced by MAX_UPLOAD_BYTES in @tmm/personalisation-core,
    // by the published contract, and by the bucket policy. This is the fourth
    // place, and the only one an attacker cannot route around.
    this.addSql(`ALTER TABLE "design_asset" ADD CONSTRAINT "design_asset_upload_cap" CHECK ("byte_size" <= 15728640);`);

    /* ── §14.3 — a placed design is frozen ─────────────────────────────────── */

    // §28.2's own words: "if a template is later edited — a font removed, an
    // area moved — every past order must still show and print exactly what the
    // customer approved. Without the snapshot, editing a template silently
    // rewrites history, and disputes become unanswerable."
    //
    // The proof's `design_snapshot` (E5.1) is the frozen copy. This trigger is
    // the other half: it stops the SOURCE document drifting out from under that
    // snapshot, so the two cannot disagree.
    //
    // A trigger rather than a REVOKE for the same reason the compliance module
    // gives: in development the application connects as the table's owner, and
    // an owner bypasses REVOKE — the gate would read as enforced while being
    // trivially bypassable, which is worse than no gate.
    //
    // UPDATE ONLY — **DELETE is deliberately not refused**, and the difference
    // is not a detail.
    //
    // §30.3 retains an ordered design for the reorder window and then purges it
    // on a schedule, and a DPDP erasure request can require the same. A trigger
    // refusing DELETE would make those purges impossible, which is a compliance
    // failure dressed as a safety feature. Immutability and retention are
    // different policies: this one says *what a customer approved may not be
    // rewritten*, not *it must be kept forever*.
    //
    // A soft delete IS an UPDATE and is therefore refused, which is the right
    // way round: hiding an ordered design while leaving it readable to anything
    // that ignores `deleted_at` is neither immutability nor erasure. Purging is
    // a hard delete, by the retention job, on the record.
    //
    // What survives a purge is the evidence, not the configuration: the proof's
    // `design_snapshot` (E5.1) and the `audit_log` are separate records with
    // their own retention rules.
    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_refuse_ordered_design_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION
          'design % is attached to a placed order and is frozen (§14.3). Create a new design; do not edit what a customer approved.',
          OLD.id
          USING ERRCODE = 'restrict_violation';
      END;
      $$;
    `);

    this.addSql(`DROP TRIGGER IF EXISTS "design_frozen_once_ordered" ON "design";`);
    this.addSql(`
      CREATE TRIGGER "design_frozen_once_ordered"
      BEFORE UPDATE ON "design"
      FOR EACH ROW
      WHEN (OLD."status" = 'ordered')
      EXECUTE FUNCTION tmm_refuse_ordered_design_mutation();
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP TRIGGER IF EXISTS "design_frozen_once_ordered" ON "design";`);
    this.addSql(`DROP FUNCTION IF EXISTS tmm_refuse_ordered_design_mutation();`);

    this.addSql(`drop table if exists "design_asset" cascade;`);
    this.addSql(`drop table if exists "design" cascade;`);
    this.addSql(`drop table if exists "personalisation_area" cascade;`);
    this.addSql(`drop table if exists "personalisation_template" cascade;`);
  }

}
