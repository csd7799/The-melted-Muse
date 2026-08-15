import { Migration } from '@medusajs/framework/mikro-orm/migrations'

/**
 * Roadmap **E9** — the discovery module's two tables, plus the trigram index the
 * §14 fallback depends on.
 *
 * Every enumeration carries a `CHECK` constraint mirroring a TypeScript union in
 * `@tmm/search` (the ERD's cross-cutting rule); every index carries the query it
 * exists for (§5.6).
 */
export class Migration20260808100000 extends Migration {
  override async up(): Promise<void> {
    /* ── §28.4 — search_query_log ─────────────────────────────────────────── */

    this.addSql(`create table if not exists "search_query_log" ("id" text not null, "index" text check ("index" in ('products', 'collections', 'content')) not null default 'products', "raw" text not null, "normalised" text not null, "synonym_classes" jsonb not null default '[]'::jsonb, "facets" jsonb not null default '{}'::jsonb, "result_count" integer not null, "served_by" text check ("served_by" in ('index', 'database_fallback')) not null default 'index', "clicked_position" integer null, "session_hash" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "search_query_log_pkey" primary key ("id"));`)

    // The §28.4 report: "group the last 30 days by normalised query". Both the
    // popular-searches rail and the zero-result roadmap run exactly this shape.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_search_query_log_window" ON "search_query_log" ("occurred_at" DESC, "normalised") WHERE deleted_at IS NULL;`)

    // The narrower half of the same report — "which of those returned nothing" —
    // as a partial index, because zero-result rows are the minority and this is
    // the query somebody runs on a Monday morning.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_search_query_log_zero_result" ON "search_query_log" ("occurred_at" DESC) WHERE "result_count" = 0 AND deleted_at IS NULL;`)

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_search_query_log_deleted_at" ON "search_query_log" ("deleted_at") WHERE deleted_at IS NULL;`)

    // A result count cannot be negative, and a *normalised* query cannot be
    // empty — `toLogEntry` returns null for a browse query rather than writing a
    // row, and this is the constraint that keeps that decision from being
    // bypassed by a second writer added later.
    this.addSql(`ALTER TABLE "search_query_log" ADD CONSTRAINT "search_query_log_sane_counts" CHECK ("result_count" >= 0 AND length("normalised") > 0);`)

    /**
     * The one column this table must never grow.
     *
     * A comment rather than a constraint, because SQL cannot forbid a future
     * migration — but the reason belongs next to the table rather than only in a
     * design document. §30.3: on a personalisation store the search box receives
     * people's names, frequently children's.
     */
    this.addSql(`COMMENT ON TABLE "search_query_log" IS 'Search analytics (§28.4). Carries a salted session hash and NEVER a customer id: the search box on a personalisation store receives people''s names (§30.3). The hash exists only to distinguish one visitor searching forty times from forty visitors.';`)

    /* ── §13.2 — gift_finder_shortlist ────────────────────────────────────── */

    this.addSql(`create table if not exists "gift_finder_shortlist" ("id" text not null, "code" text not null, "answers" jsonb not null default '{}'::jsonb, "product_ids" jsonb not null default '[]'::jsonb, "relaxations" jsonb not null default '[]'::jsonb, "result_count" integer not null default 0, "run_count" integer not null default 1, "share_count" integer not null default 0, "first_built_at" timestamptz not null, "last_built_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "gift_finder_shortlist_pkey" primary key ("id"));`)

    // NOT a partial index, unlike the catalogue module's uniques.
    //
    // `recordShortlist` upserts with `ON CONFLICT ("code")`, and Postgres will
    // only use a *non-partial* unique index as a conflict target. A partial index
    // here would make the upsert fail at runtime with "no unique or exclusion
    // constraint matching the ON CONFLICT specification" — which is a 500 on the
    // gift finder, on the write that was supposed to be incidental to it.
    this.addSql(`ALTER TABLE "gift_finder_shortlist" ADD CONSTRAINT "gift_finder_shortlist_code_unique" UNIQUE ("code");`)

    // "The briefs that return the least" — the catalogue-gap report.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_gift_finder_shortlist_thin" ON "gift_finder_shortlist" ("result_count", "run_count" DESC) WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_gift_finder_shortlist_deleted_at" ON "gift_finder_shortlist" ("deleted_at") WHERE deleted_at IS NULL;`)

    this.addSql(`ALTER TABLE "gift_finder_shortlist" ADD CONSTRAINT "gift_finder_shortlist_sane_counts" CHECK ("result_count" >= 0 AND "run_count" >= 1 AND "share_count" >= 0);`)

    /* ── §14 — the fallback's index ───────────────────────────────────────── */

    /**
     * `pg_trgm`, for the Postgres fallback §14 requires:
     *
     * > "If Meilisearch is unavailable, the search box falls back to a Postgres
     * >  trigram query. Reduced quality, never an error page."
     *
     * Created here rather than in the catalogue module's migration because it is
     * the *search* feature that needs it — the day Meilisearch is dropped for
     * something else, this is the migration to revisit.
     *
     * `IF NOT EXISTS` because a managed Postgres may already have it, and because
     * a developer's local database may not; Neon permits the extension on the
     * default role, which is what makes this viable at all (ADR 0003).
     */
    this.addSql(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`)

    // The fallback ranks `product.title` and `product.subtitle` by trigram
    // similarity. GIN over `gin_trgm_ops` is what makes `%` and `similarity()`
    // usable instead of a full scan per keystroke.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_title_trgm" ON "product" USING gin ("title" gin_trgm_ops);`)
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_product_title_trgm";`)
    this.addSql(`drop table if exists "gift_finder_shortlist" cascade;`)
    this.addSql(`drop table if exists "search_query_log" cascade;`)

    // The extension is deliberately NOT dropped. Another migration may have come
    // to depend on it, and dropping an extension cascades to every index built on
    // it across the whole database.
  }
}
