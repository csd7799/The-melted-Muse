import { Migration } from '@medusajs/framework/mikro-orm/migrations'

/**
 * Roadmap **E10** — the content module's four tables.
 *
 * Enumerations carry `CHECK` constraints mirroring the TypeScript unions in
 * `@tmm/seo` and `@tmm/reviews`; every index states the query it exists for
 * (§5.6).
 */
export class Migration20260808110000 extends Migration {
  override async up(): Promise<void> {
    /* ── §3.4 / §9.2 / §15.2 — content_document ───────────────────────────── */

    this.addSql(`create table if not exists "content_document" ("id" text not null, "slug" text not null, "kind" text check ("kind" in ('policy', 'page', 'journal', 'occasion', 'faq', 'banner')) not null default 'page', "title" text not null, "body" text not null, "seo_title" text null, "seo_description" text null, "og_image_key" text null, "published_version" integer not null default 0, "published_at" timestamptz null, "position" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "content_document_pkey" primary key ("id"));`)

    // One document per slug per kind. Scoped by kind rather than global because
    // `/gifts/diwali` (occasion) and `/journal/diwali` (journal) are different
    // pages that legitimately share a slug — §9.3 puts the kind in the path.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_content_document_kind_slug" ON "content_document" ("kind", "slug") WHERE deleted_at IS NULL;`)

    // "Every published policy, in footer order" — and the same shape for the
    // sitemap segments and the banner rotation.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_content_document_published" ON "content_document" ("kind", "position") WHERE "published_at" IS NOT NULL AND deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_content_document_deleted_at" ON "content_document" ("deleted_at") WHERE deleted_at IS NULL;`)

    // §9.3's slug shape, at the one layer that cannot be bypassed. `slugify` in
    // the storefront produces exactly this; a hand-typed `About Us` or a pasted
    // `about-us/` would otherwise become a URL with a permanent redirect attached.
    this.addSql(`ALTER TABLE "content_document" ADD CONSTRAINT "content_document_slug_shape" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');`)

    // A published document has a version; a draft has neither. The pair moves
    // together or the `policy_version` a consent record cites means nothing.
    this.addSql(`ALTER TABLE "content_document" ADD CONSTRAINT "content_document_published_has_version" CHECK (("published_at" IS NULL AND "published_version" = 0) OR ("published_at" IS NOT NULL AND "published_version" >= 1));`)

    /*
     * ── §9.3 / §25.1 — redirect: DELIBERATELY NOT HERE ────────────────────
     *
     * This migration created a second `redirect` table. The catalogue module's
     * `Migration20260808120000` creates the first, with different columns —
     * `status_code integer` against this one's `status text` — because E3 and
     * E10 were built in parallel and each built the table §9.3 asks for.
     *
     * Both said `create table if not exists`, so this was invisible until a
     * migration actually ran: whichever module went first created the table,
     * the second one's `create` silently did nothing, and the second one's
     * `ALTER TABLE … ADD CONSTRAINT` then failed on a column that was not
     * there. `medusa db:migrate` could not complete for ANY module — which is
     * how it was found, on the first run against a real Postgres.
     *
     * The catalogue's copy is the one with a consumer (`GET /store/redirects`,
     * read by the storefront's middleware) and the stricter constraints, so it
     * is the one that survives. Removed here rather than renamed: two redirect
     * tables is the "rule with two implementations" this repository forbids in
     * three separate places, and §9.3 is the one it calls a permanent contract
     * with Google.
     *
     * `hit_count` and `last_hit_at` died with it and are a real loss — see the
     * open question in the E6 record. They belong on the catalogue's table when
     * E10's redirect admin screen lands.
     */

    /* ── §15.2 / §30.3 — review ───────────────────────────────────────────── */

    this.addSql(`create table if not exists "review" ("id" text not null, "product_id" text not null, "order_line_item_id" text null, "rating" integer not null, "title" text null, "body" text not null, "photo_keys" jsonb not null default '[]'::jsonb, "photo_consent" boolean not null default false, "author_display_name" text not null, "moderation_state" text check ("moderation_state" in ('pending', 'flagged', 'published', 'rejected')) not null default 'pending', "flags" jsonb not null default '[]'::jsonb, "submitted_at" timestamptz not null, "decided_at" timestamptz null, "decided_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "review_pkey" primary key ("id"));`)

    // The PDP's query: "published reviews for this product, newest first".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_review_product_published" ON "review" ("product_id", "submitted_at" DESC) WHERE "moderation_state" = 'published' AND deleted_at IS NULL;`)

    // The moderation queue: "everything undecided, oldest first" — a queue sorted
    // newest-first is a queue whose bottom is never reached.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_review_queue" ON "review" ("submitted_at" ASC) WHERE "moderation_state" IN ('pending', 'flagged') AND deleted_at IS NULL;`)

    // One review per purchased line. A customer may review each teddy in a
    // three-teddy order; they may not review one of them four times.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_review_one_per_line" ON "review" ("order_line_item_id") WHERE "order_line_item_id" IS NOT NULL AND deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_review_deleted_at" ON "review" ("deleted_at") WHERE deleted_at IS NULL;`)

    // 1–5, integers. `assertRating` says the same thing with a better message;
    // this is the guarantee for an import or a fixture that bypasses it.
    this.addSql(`ALTER TABLE "review" ADD CONSTRAINT "review_rating_range" CHECK ("rating" BETWEEN 1 AND 5);`)

    // §30.3, as a constraint rather than as a convention: a photograph cannot be
    // marked consented unless there is a photograph. The inverse — photos without
    // consent — is legal and is exactly the state `displayablePhotos` refuses to
    // render, so it must remain storable.
    this.addSql(`ALTER TABLE "review" ADD CONSTRAINT "review_photo_consent_needs_photos" CHECK ("photo_consent" = false OR jsonb_array_length("photo_keys") > 0);`)

    // A decision has an actor and a time, or it has not been made. Half of one is
    // an audit trail that cannot answer who published a review that had to come
    // back down.
    this.addSql(`ALTER TABLE "review" ADD CONSTRAINT "review_decision_is_complete" CHECK (("moderation_state" IN ('pending', 'flagged') AND "decided_at" IS NULL AND "decided_by" IS NULL) OR ("moderation_state" IN ('published', 'rejected') AND "decided_at" IS NOT NULL AND "decided_by" IS NOT NULL));`)

    /* ── §15.2 — review_invite ────────────────────────────────────────────── */

    this.addSql(`create table if not exists "review_invite" ("id" text not null, "order_id" text not null, "order_line_item_id" text not null, "product_id" text not null, "kind" text check ("kind" in ('product', 'gifting')) not null default 'product', "token_hash" text not null, "eligible_at" timestamptz not null, "sent_at" timestamptz null, "expires_at" timestamptz not null, "consumed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "review_invite_pkey" primary key ("id"));`)

    // One invite per line, ever — enforced here rather than by the scheduler
    // remembering. A second invite for a line is a customer being asked twice.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_review_invite_one_per_line" ON "review_invite" ("order_line_item_id") WHERE deleted_at IS NULL;`)

    // Token lookup, on the only path that reads it.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_review_invite_token_hash" ON "review_invite" ("token_hash") WHERE deleted_at IS NULL;`)

    // Phase 2's scheduler cursor: "invites now due and not yet sent" (E10 defers
    // the timing, not the schema — the index is free today and a migration during
    // a Phase 2 sprint is not).
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_review_invite_due" ON "review_invite" ("eligible_at") WHERE "sent_at" IS NULL AND deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_review_invite_deleted_at" ON "review_invite" ("deleted_at") WHERE deleted_at IS NULL;`)

    // An invite that expires before it becomes usable is a link nobody can ever
    // open, and it would be created by a settling period longer than the validity
    // window — a plausible configuration mistake with a silent effect.
    this.addSql(`ALTER TABLE "review_invite" ADD CONSTRAINT "review_invite_window_is_usable" CHECK ("expires_at" > "eligible_at");`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "review_invite" cascade;`)
    this.addSql(`drop table if exists "review" cascade;`)
    // No `drop table "redirect"` — it is the catalogue module's, and dropping
    // another module's table on this one's rollback is how a rolled-back content
    // deploy takes every stored 301 with it. See the note in `up()`.
    this.addSql(`drop table if exists "content_document" cascade;`)
  }
}
