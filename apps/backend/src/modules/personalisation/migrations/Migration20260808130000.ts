import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * The two §5.2 tables E5 owns: `template_sample_verification` and `font_asset`.
 *
 * E4.1 created the personalisation module's four tables and its `index.ts` said
 * plainly what was still owed:
 *
 *   > "The rest of §28.2's personalisation block arrives with its own epics —
 *   >  `proof` and `print_file` with E5, `font_asset` with E5.4's colour-managed
 *   >  output, `template_sample_verification` with E5.11's physical-sample gate
 *   >  (I6/G13). `personalisation_template.status` already carries the
 *   >  `sample_pending` state that last one moves."
 *
 * This is that. They live in the personalisation module rather than the new
 * proofing one because §5.2 files them there, and because that is where they
 * belong: both are properties of a *template*, read before any order exists.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CONSTRAINT THAT TURNS I6 FROM A PROMISE INTO A GATE
 *
 * `template_published_requires_sample`. §5.2 states it as an invariant —
 * *"**Cannot** reach `published` without a row in `template_sample_verification`"*
 * — and an invariant stated only in application code is a promise.
 *
 * It is a trigger rather than a CHECK because a CHECK cannot see another table.
 * The trigger fires on the transition into `published` and looks for a **passed**
 * verification whose `spec_fingerprint` matches the template's current
 * specification, which is the same test `decideTemplatePublish` applies. Two
 * layers, one rule: the function is the error message, the trigger is the
 * guarantee.
 *
 * The fingerprint is recomputed in SQL from the template's own columns and its
 * areas. That is the only genuinely awkward thing in this migration, and it is
 * awkward for a good reason: if the trigger trusted a stored fingerprint on the
 * template, an UPDATE that changed the geometry and the fingerprint together
 * would pass. It has to derive the value it compares.
 *
 * `canonicalFingerprint` below mirrors `printSpecFingerprint` exactly — the same
 * key order (sorted), the same fields, the same number formatting. A parity test
 * in `packages/proofing` cannot reach into Postgres, so the correspondence is
 * asserted by the integration test named in the comment above the function.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Forward-only, applied by the pipeline, never by hand (§31.2).
 */
export class Migration20260808130000 extends Migration {

  override async up(): Promise<void> {

    /* ── §5.2 — `template_sample_verification` (E5.11, I6, G13) ──────────── */

    this.addSql(`create table if not exists "template_sample_verification" ("id" text not null, "template_id" text not null, "spec_fingerprint" text not null, "verified_by" text not null, "verified_at" timestamptz not null, "photo_url" text not null, "passed" boolean not null, "notes" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "template_sample_verification_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "template_sample_verification" ADD CONSTRAINT "template_sample_verification_template_id_foreign" FOREIGN KEY ("template_id") REFERENCES "personalisation_template" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    // §32's test is that somebody produced one and looked at it. A blank
    // photo_url is a row written from a desk, which is the state this
    // distinguishes itself from.
    this.addSql(`ALTER TABLE "template_sample_verification" ADD CONSTRAINT "template_sample_photo_present" CHECK (length(btrim("photo_url")) > 0);`);
    this.addSql(`ALTER TABLE "template_sample_verification" ADD CONSTRAINT "template_sample_verifier_present" CHECK (length(btrim("verified_by")) > 0);`);
    // A failure with no finding is a failure nobody can act on, and the next
    // attempt repeats it.
    this.addSql(`ALTER TABLE "template_sample_verification" ADD CONSTRAINT "template_sample_failure_has_notes" CHECK ("passed" = true OR "notes" IS NOT NULL);`);

    // THE GATE'S READ: every verification for this template, most recent first.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_template_sample_template_verified" ON "template_sample_verification" ("template_id", "verified_at") WHERE deleted_at IS NULL;`);
    // "Is this exact specification proven?" — the fast path when nothing changed.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_template_sample_fingerprint" ON "template_sample_verification" ("template_id", "spec_fingerprint") WHERE deleted_at IS NULL;`);
    // §34: how many templates needed more than one attempt.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_template_sample_failures" ON "template_sample_verification" ("verified_at") WHERE "passed" = false AND deleted_at IS NULL;`);

    /* ── §5.2 — `font_asset` (E5.4, G4, R5) ──────────────────────────────── */

    this.addSql(`create table if not exists "font_asset" ("id" text not null, "family" text not null, "weight" text not null, "file_key" text not null, "licence_type" text not null, "licence_expires_at" timestamptz null, "permits_embedding" boolean not null default false, "permits_embroidery" boolean not null default false, "licence_reference" text null, "active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "font_asset_pkey" primary key ("id"));`);

    // G4/R5: a right that was bought has evidence behind it. Granting one without
    // recording where the licence is turns an answerable audit into an
    // archaeology exercise — so the reference is required exactly when a grant is
    // claimed, and not otherwise.
    this.addSql(`ALTER TABLE "font_asset" ADD CONSTRAINT "font_asset_grant_has_reference" CHECK (("permits_embedding" = false AND "permits_embroidery" = false) OR "licence_reference" IS NOT NULL);`);

    // The studio's picker and the snapshot builder both resolve by family+weight.
    // Unique, because two rows for one face are two answers about its licence.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_font_asset_family_weight" ON "font_asset" ("family", "weight") WHERE deleted_at IS NULL;`);
    // R5's audit read: what is running out. Not partial — the interesting rows are
    // found by comparing against now, which an index cannot bake in.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_font_asset_licence_expiry" ON "font_asset" ("licence_expires_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_font_asset_active" ON "font_asset" ("active") WHERE "active" = true AND deleted_at IS NULL;`);

    /* ── I6 / G13 — the gate, at the layer nothing routes around ─────────── *
     *
     * See the header for why this is a trigger and why it recomputes the
     * fingerprint rather than trusting a stored one.
     *
     * `to_jsonb` and `jsonb_build_object` produce object keys in insertion order,
     * so the object is built in the same **sorted** order `canonicalise` emits,
     * and numbers are rendered through `to_jsonb(numeric)` which matches
     * JavaScript's `JSON.stringify` for the values this schema holds (integers and
     * one-decimal millimetres). Asserted end to end by
     * `apps/backend/integration-tests` — see docs/archive/OPEN_QUESTIONS.md OQ43.       */

    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_template_spec_fingerprint(p_template_id text)
      RETURNS text
      LANGUAGE sql
      STABLE
      AS $$
        SELECT
          '{"areaGeometry":' || COALESCE(
            (
              SELECT jsonb_object_agg(a."id", jsonb_build_object(
                'heightMm', a."height_mm",
                'rotationDeg', a."rotation_deg",
                'widthMm', a."width_mm",
                'xMm', a."x_mm",
                'yMm', a."y_mm"
              ) ORDER BY a."id")::text
              FROM "personalisation_area" a
              WHERE a."template_id" = t."id" AND a."deleted_at" IS NULL
            ),
            '{}'
          )
          || ',"artefactType":' || to_jsonb(t."artefact_type")::text
          || ',"bleedMm":' || to_jsonb(t."bleed_mm")::text
          || ',"colourProfile":' || to_jsonb(t."colour_profile")::text
          || ',"printHeightMm":' || to_jsonb(t."print_height_mm")::text
          || ',"printWidthMm":' || to_jsonb(t."print_width_mm")::text
          || ',"requiredDpi":' || to_jsonb(t."required_dpi")::text
          || ',"safeMarginMm":' || to_jsonb(t."safe_margin_mm")::text
          || '}'
        FROM "personalisation_template" t
        WHERE t."id" = p_template_id;
      $$;
    `);

    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_refuse_unsampled_publish()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      DECLARE
        v_fingerprint text;
        v_passed_any boolean;
      BEGIN
        v_fingerprint := tmm_template_spec_fingerprint(NEW."id");

        IF EXISTS (
          SELECT 1 FROM "template_sample_verification" v
          WHERE v."template_id" = NEW."id"
            AND v."deleted_at" IS NULL
            AND v."passed" = true
            AND v."spec_fingerprint" = v_fingerprint
        ) THEN
          RETURN NEW;
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM "template_sample_verification" v
          WHERE v."template_id" = NEW."id" AND v."deleted_at" IS NULL AND v."passed" = true
        ) INTO v_passed_any;

        IF v_passed_any THEN
          RAISE EXCEPTION
            'Template % has a passed sample verification, but the print specification has changed since it was taken, so the sample proves something this template no longer is (I6/G13). Produce one against the current numbers.',
            NEW."id"
            USING ERRCODE = 'restrict_violation';
        ELSE
          RAISE EXCEPTION
            'Template % cannot be published: no physical sample has been verified (I6/G13, §32 — "the test that matters most"). Every number here can be individually right and the object still wrong, and the only way to find out is to make one and look at it.',
            NEW."id"
            USING ERRCODE = 'restrict_violation';
        END IF;
      END;
      $$;
    `);

    this.addSql(`DROP TRIGGER IF EXISTS "template_published_requires_sample" ON "personalisation_template";`);
    this.addSql(`
      CREATE TRIGGER "template_published_requires_sample"
      BEFORE INSERT OR UPDATE OF "status" ON "personalisation_template"
      FOR EACH ROW
      WHEN (NEW."status" = 'published')
      EXECUTE FUNCTION tmm_refuse_unsampled_publish();
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP TRIGGER IF EXISTS "template_published_requires_sample" ON "personalisation_template";`);
    this.addSql(`DROP FUNCTION IF EXISTS tmm_refuse_unsampled_publish();`);
    this.addSql(`DROP FUNCTION IF EXISTS tmm_template_spec_fingerprint(text);`);

    this.addSql(`drop table if exists "font_asset" cascade;`);
    this.addSql(`drop table if exists "template_sample_verification" cascade;`);
  }

}
