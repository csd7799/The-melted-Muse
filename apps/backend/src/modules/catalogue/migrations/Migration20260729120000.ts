import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Roadmap **E2** — the catalogue module's six tables.
 *
 * Every enumeration below carries a `CHECK` constraint that mirrors a TypeScript
 * union in `@tmm/catalogue`, because the ERD's cross-cutting rule says so:
 * "enumerations are enforced by CHECK constraints that mirror the TypeScript
 * unions". The union is the error message; the constraint is the guarantee. A
 * value that reaches the database having bypassed the application is the one
 * case the union cannot catch, and it is the case that matters — a CSV import
 * (§21.4) is exactly such a path.
 *
 * Every index exists for a stated reason (§5.6); the reason is written above it.
 * The partial `WHERE deleted_at IS NULL` on the unique indexes keeps them
 * soft-delete aware: a tag removed and re-added must not collide with its own
 * tombstone.
 */
export class Migration20260729120000 extends Migration {

  override async up(): Promise<void> {

    /* ── §7.1 — the five mandatory shots ──────────────────────────────────── */

    this.addSql(`create table if not exists "product_shot" ("id" text not null, "product_id" text not null, "shot_type" text check ("shot_type" in ('hero_lifestyle', 'clean_product', 'scale_reference', 'texture_closeup', 'packaging_gift', 'brand_edit')) not null, "url" text not null, "width_px" integer not null, "height_px" integer not null, "alt_text" text not null, "position" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_shot_pkey" primary key ("id"));`);

    // The publish gate's query, run every time someone tries to publish and on
    // every PDP render: "all shots for this product, in display order".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_shot_product_position" ON "product_shot" ("product_id", "position") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_shot_deleted_at" ON "product_shot" ("deleted_at") WHERE deleted_at IS NULL;`);

    // A photograph with no pixels is not a photograph. The publish gate treats a
    // zero dimension as broken data rather than as a failed check, and this is
    // why it can: the column cannot hold one.
    this.addSql(`ALTER TABLE "product_shot" ADD CONSTRAINT "product_shot_positive_dimensions" CHECK ("width_px" > 0 AND "height_px" > 0);`);

    /* ── §21.2 — the tagging layer ────────────────────────────────────────── */

    this.addSql(`create table if not exists "product_tag_assignment" ("id" text not null, "product_id" text not null, "dimension" text check ("dimension" in ('occasion', 'recipient', 'mood', 'attribute')) not null, "value" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_tag_assignment_pkey" primary key ("id"));`);

    // "This product's tags" — the PDP and the admin editor.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_tag_assignment_product" ON "product_tag_assignment" ("product_id") WHERE deleted_at IS NULL;`);
    // "Every product tagged occasion=birthday" — the occasion landing page, the
    // facet count, and the email segment. §21.2's whole reason for existing.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_tag_assignment_dimension_value" ON "product_tag_assignment" ("dimension", "value") WHERE deleted_at IS NULL;`);
    // A product carrying occasion=birthday twice is not twice as birthday-ish;
    // it is a double-clicked save, and it inflates every facet count.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_tag_assignment_unique" ON "product_tag_assignment" ("product_id", "dimension", "value") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_tag_assignment_deleted_at" ON "product_tag_assignment" ("deleted_at") WHERE deleted_at IS NULL;`);

    // §21.2's vocabularies, transcribed from the specification's table and
    // mirroring TAG_VOCABULARY in packages/catalogue/src/tags.ts.
    //
    // This is the constraint that keeps "Birthday", "birthday" and "bday" from
    // becoming three occasions within a month — after which the occasion page
    // shows a third of its products and nobody can say why. Adding a value is a
    // merchandising decision (it creates a facet, a landing page and an email
    // segment), so it is a reviewed migration, not a row typed into a form.
    this.addSql(`
      ALTER TABLE "product_tag_assignment" ADD CONSTRAINT "product_tag_assignment_vocabulary" CHECK (
        ("dimension" = 'occasion'  AND "value" IN ('birthday','anniversary','wedding','diwali','raksha-bandhan','valentines','housewarming','thank-you','congratulations','just-because'))
     OR ("dimension" = 'recipient' AND "value" IN ('partner','mother','father','friend','sibling','colleague','couple','self'))
     OR ("dimension" = 'mood'      AND "value" IN ('calming','fresh','warm','sweet','floral','woody','festive'))
     OR ("dimension" = 'attribute' AND "value" IN ('personalisable','bundle','bestseller','new','made-to-order','limited-edition','corporate-suitable'))
      );
    `);

    /* ── §11.2 — automatic collections ────────────────────────────────────── */

    this.addSql(`create table if not exists "collection_rule" ("id" text not null, "collection_id" text not null, "rule_type" text check ("rule_type" in ('price_band', 'bestsellers', 'new_arrivals', 'attribute', 'tag')) not null, "parameters" jsonb not null, "phase" integer not null default 1, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "collection_rule_pkey" primary key ("id"));`);

    // One rule per collection. Two rules would be two answers to "who belongs
    // here", and nothing in §11.2 says which wins.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_collection_rule_collection_id_unique" ON "collection_rule" ("collection_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_collection_rule_deleted_at" ON "collection_rule" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`ALTER TABLE "collection_rule" ADD CONSTRAINT "collection_rule_phase" CHECK ("phase" IN (1, 2, 3));`);

    /* ── §21.3 — bundles ──────────────────────────────────────────────────── */

    // NOTE the absence of an `availability` column. §21.3 requires it be
    // automatic — "it will not be caught manually during a festive rush" — and
    // the ERD marks it "DERIVED, never stored". A stored flag is correct until
    // the moment it matters most.
    this.addSql(`create table if not exists "bundle" ("id" text not null, "product_id" text not null, "variant_id" text not null, "kind" text check ("kind" in ('fixed', 'build_your_own')) not null, "own_lead_time_days" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "bundle_pkey" primary key ("id"));`);

    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_bundle_product_id_unique" ON "bundle" ("product_id") WHERE deleted_at IS NULL;`);
    // The reservation path's lookup — "is this cart line a bundle, and if so what
    // does it draw from?" — on every checkout, before the stock claim.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_bundle_variant_id_unique" ON "bundle" ("variant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bundle_deleted_at" ON "bundle" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`ALTER TABLE "bundle" ADD CONSTRAINT "bundle_lead_time_non_negative" CHECK ("own_lead_time_days" >= 0);`);

    this.addSql(`create table if not exists "bundle_component" ("id" text not null, "bundle_id" text not null, "variant_id" text not null, "quantity_per_bundle" integer not null default 1, "position" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "bundle_component_pkey" primary key ("id"));`);

    // A real foreign key, unlike every `variant_id` and `product_id` above.
    // Both tables live in THIS module, so this crosses no boundary — §4.2's rule
    // is about reaching into another module's schema, not about avoiding
    // referential integrity within one's own.
    this.addSql(`ALTER TABLE "bundle_component" ADD CONSTRAINT "bundle_component_bundle_id_foreign" FOREIGN KEY ("bundle_id") REFERENCES "bundle" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bundle_component_bundle_position" ON "bundle_component" ("bundle_id", "position") WHERE deleted_at IS NULL;`);
    // "Which bundles contain this variant?" — read when a variant runs out, to
    // name the bundles that just became unavailable, and by §21.4's low-stock
    // alert so the message can say which sets are affected.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bundle_component_variant" ON "bundle_component" ("variant_id") WHERE deleted_at IS NULL;`);
    // The same variant listed twice in one bundle is two rows that should have
    // been one with quantity 2. Expansion sums them, so the arithmetic is right
    // by accident — until an editor deletes "the duplicate".
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_bundle_component_unique" ON "bundle_component" ("bundle_id", "variant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_bundle_component_deleted_at" ON "bundle_component" ("deleted_at") WHERE deleted_at IS NULL;`);

    // A bundle containing none of something is not a component of it.
    this.addSql(`ALTER TABLE "bundle_component" ADD CONSTRAINT "bundle_component_positive_quantity" CHECK ("quantity_per_bundle" >= 1);`);

    /* ── §21.4 / §27.2 — the atomic claim ─────────────────────────────────── */

    this.addSql(`create table if not exists "stock_reservation" ("id" text not null, "order_id" text not null, "variant_id" text not null, "quantity" integer not null, "state" text check ("state" in ('held', 'released', 'consumed')) not null default 'held', "expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "stock_reservation_pkey" primary key ("id"));`);

    // THE HOT PATH. The availability sum taken inside the advisory lock in
    // CatalogueModuleService.reserveAtomically. It runs under serialised
    // contention on every checkout, so a sequential scan here would be felt on
    // the busiest day of the year — which is the day §38.3 is about.
    //
    // Partial on `state = 'held'`: released and consumed rows accumulate forever
    // by design, and none of them participates in this sum. Indexing them would
    // grow the index with every order the business ever takes, to answer a
    // question that never asks about them.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_stock_reservation_variant_held" ON "stock_reservation" ("variant_id") WHERE "state" = 'held' AND deleted_at IS NULL;`);

    // Release, the expiry sweep, and "what is this order holding?" in the admin.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_stock_reservation_order" ON "stock_reservation" ("order_id") WHERE deleted_at IS NULL;`);
    // The expiry sweeper (§43.3's reserve_stock_with_ttl), which scans only live
    // holds that have a deadline.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_stock_reservation_expiry" ON "stock_reservation" ("expires_at") WHERE "state" = 'held' AND "expires_at" IS NOT NULL AND deleted_at IS NULL;`);
    // Replay safety (§27.2). A retried checkout collides rather than reserving
    // twice. The service checks for an existing reservation first; this is the
    // backstop for the day something bypasses that check.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_stock_reservation_order_variant_unique" ON "stock_reservation" ("order_id", "variant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_stock_reservation_deleted_at" ON "stock_reservation" ("deleted_at") WHERE deleted_at IS NULL;`);

    // A reservation of zero units is not a reservation; a negative one is a
    // return wearing a disguise. The sign lives in the ledger, not in the claim.
    this.addSql(`ALTER TABLE "stock_reservation" ADD CONSTRAINT "stock_reservation_positive_quantity" CHECK ("quantity" > 0);`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "stock_reservation" cascade;`);
    this.addSql(`drop table if exists "bundle_component" cascade;`);
    this.addSql(`drop table if exists "bundle" cascade;`);
    this.addSql(`drop table if exists "collection_rule" cascade;`);
    this.addSql(`drop table if exists "product_tag_assignment" cascade;`);
    this.addSql(`drop table if exists "product_shot" cascade;`);
  }

}
