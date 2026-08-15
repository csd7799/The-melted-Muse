import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Roadmap **E6** — the five tables behind the Delivery Promise.
 *
 * `@tmm/delivery-promise` has been built, pure and covered, since Sprint 0. It
 * could not be used, because none of its inputs existed anywhere but as
 * `PROVISIONAL` constants in a storefront file. This migration is where they
 * come from.
 *
 * | Table | § | What it answers |
 * |---|---|---|
 * | `pincode_serviceability` | §5.4 | Can the courier reach it, and is COD on? |
 * | `courier_transit` | E6 | How many days from dispatch to doorstep? |
 * | `production_capacity` | §5.3, §21.4 | Can the workshop make it that day? |
 * | `delivery_cutoff` | §5.4, §36.1, §38.2 | Closures, cut-off overrides, festive dates |
 * | `delivery_setting` | §36.1, §37.1 | Weekly offs, default cut-off, proof allowance, horizon |
 *
 * Every enumeration carries a `CHECK` that mirrors a TypeScript union, per the
 * ERD's cross-cutting rule: the union is the error message, the constraint is
 * the guarantee. The one path a union cannot cover is data that reached the
 * database without passing through the application — and for this module that
 * path is real and routine, because E11's courier sync and a festive-week CSV of
 * capacity rows are both exactly that.
 *
 * Every index has a stated reason (§5.6), written above it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DATE COLUMNS ARE TEXT, DELIBERATELY
 *
 * `production_capacity.date` and `delivery_cutoff.date` are `text` holding
 * `YYYY-MM-DD`, not `date` or `timestamptz`. Postgres would normalise a
 * timestamp to UTC, and 2026-11-08 shop-local (Asia/Kolkata) is 2026-11-07T18:30Z
 * — so every row read back naively is the day before, on every row, forever.
 *
 * `@tmm/delivery-promise` works in shop-local ISO date strings for the same
 * reason. Matching it end to end means no timezone conversion sits between the
 * planner's calendar and the date a customer is shown, and the format is pinned
 * by a `CHECK` so it cannot drift to `08/11/2026` through an import.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export class Migration20260807090000 extends Migration {

  override async up(): Promise<void> {

    /* ── §5.4 — pincode serviceability, the promise's first input ─────────── */

    this.addSql(`create table if not exists "pincode_serviceability" ("id" text not null, "pincode" text not null, "zone" text not null, "courier_code" text not null, "serviceable" boolean not null default true, "cod_available" boolean not null default false, "verified_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "pincode_serviceability_pkey" primary key ("id"));`);

    // THE HOT PATH — one exact-match read per delivery estimate, on the PDP and
    // in the cart. Unique because two rows for one pincode are two answers, and
    // nothing in §5.4 says which wins.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_pincode_serviceability_pincode" ON "pincode_serviceability" ("pincode") WHERE deleted_at IS NULL;`);
    // E11's sync diffs "everything this courier serves" against what it now says.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_pincode_serviceability_courier_zone" ON "pincode_serviceability" ("courier_code", "zone") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_pincode_serviceability_deleted_at" ON "pincode_serviceability" ("deleted_at") WHERE deleted_at IS NULL;`);

    // The actual shape of an Indian PIN: six digits, first non-zero. The
    // storefront and the route both validate it too; this is the one check a
    // CSV import cannot get past.
    this.addSql(`ALTER TABLE "pincode_serviceability" ADD CONSTRAINT "pincode_serviceability_format" CHECK ("pincode" ~ '^[1-9][0-9]{5}$');`);

    /* ── E6 — courier transit, per courier per zone ───────────────────────── */

    this.addSql(`create table if not exists "courier_transit" ("id" text not null, "courier_code" text not null, "zone" text not null, "days" integer not null, "service_level" text check ("service_level" in ('surface', 'air')) not null default 'surface', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "courier_transit_pkey" primary key ("id"));`);

    // The lookup immediately after the pincode read. Unique per lane: two
    // transit figures for one lane are two promises, and the slower one would
    // always be the one nobody meant.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_courier_transit_lane" ON "courier_transit" ("courier_code", "zone", "service_level") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_transit_deleted_at" ON "courier_transit" ("deleted_at") WHERE deleted_at IS NULL;`);

    // Zero is legal — same-day is a real metro service. Negative is not, and an
    // upper bound catches the import that wrote hours into a days column.
    this.addSql(`ALTER TABLE "courier_transit" ADD CONSTRAINT "courier_transit_days_range" CHECK ("days" >= 0 AND "days" <= 30);`);

    /* ── §5.3 / §21.4 — the capacity calendar ─────────────────────────────── */

    this.addSql(`create table if not exists "production_capacity" ("id" text not null, "date" text not null, "capability" text check ("capability" in ('pour', 'embroidery', 'print')) not null, "slots_total" integer not null default 0, "slots_used" integer not null default 0, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "production_capacity_pkey" primary key ("id"));`);

    // §5.3's stated constraint, and the read the promise performs for every
    // capacity-gated line: "this capability's slots across the search horizon".
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_production_capacity_date_capability" ON "production_capacity" ("date", "capability") WHERE deleted_at IS NULL;`);
    // The planner's view and the horizon check: "everything from today onward".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_production_capacity_date" ON "production_capacity" ("date") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_production_capacity_deleted_at" ON "production_capacity" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`ALTER TABLE "production_capacity" ADD CONSTRAINT "production_capacity_date_format" CHECK ("date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');`);

    // OVERBOOKING IS A DATABASE-LEVEL IMPOSSIBILITY, not a service-level
    // intention. §21.4's decrement runs from the lifecycle transition to
    // `in_production`, which is a different module on a different code path from
    // the promise that reserved the slot — exactly the arrangement where an
    // off-by-one lives for a season. A day that has taken on more work than it
    // has capacity for is a workshop that misses dates it already promised.
    this.addSql(`ALTER TABLE "production_capacity" ADD CONSTRAINT "production_capacity_not_oversold" CHECK ("slots_total" >= 0 AND "slots_used" >= 0 AND "slots_used" <= "slots_total");`);

    /* ── §5.4 / §36.1 / §38.2 — closures, cut-off overrides, festive dates ── */

    this.addSql(`create table if not exists "delivery_cutoff" ("id" text not null, "date" text not null, "kind" text check ("kind" in ('closure', 'cutoff_override', 'festive')) not null, "dispatch_cutoff_minutes" integer null, "label" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "delivery_cutoff_pkey" primary key ("id"));`);

    // The estimate reads the whole window in one query: "every calendar fact
    // between today and the horizon".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_delivery_cutoff_date" ON "delivery_cutoff" ("date") WHERE deleted_at IS NULL;`);
    // One row per kind per date: two closures for one day are a duplicate, two
    // cut-off overrides are two answers to what time the van leaves.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_delivery_cutoff_date_kind" ON "delivery_cutoff" ("date", "kind") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_delivery_cutoff_deleted_at" ON "delivery_cutoff" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`ALTER TABLE "delivery_cutoff" ADD CONSTRAINT "delivery_cutoff_date_format" CHECK ("date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');`);

    // The discriminator carries an obligation, and the obligation is enforced.
    // A `cutoff_override` with no time is a row that changes nothing while
    // reading like one that does — the worst kind of configuration bug, because
    // the screen shows it as set.
    this.addSql(`
      ALTER TABLE "delivery_cutoff" ADD CONSTRAINT "delivery_cutoff_minutes_by_kind" CHECK (
        ("kind" = 'cutoff_override' AND "dispatch_cutoff_minutes" IS NOT NULL
                                    AND "dispatch_cutoff_minutes" BETWEEN 0 AND 1439)
     OR ("kind" IN ('closure', 'festive') AND "dispatch_cutoff_minutes" IS NULL)
      );
    `);

    /* ── §36.1 / §37.1 — the settings that are not per-date ───────────────── */

    // `value` is TEXT holding JSON — `"[0]"`, `"840"` — not `jsonb`. The reason
    // is the ORM rather than the database: Medusa types a json column as an
    // object, so an array or a bare number cannot be written to one without
    // wrapping every value in an envelope that every reader must then unwrap.
    // See `models/delivery-setting.ts`. The service parses and refuses a
    // malformed value; it never falls back.
    this.addSql(`create table if not exists "delivery_setting" ("id" text not null, "key" text not null, "value" text not null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "delivery_setting_pkey" primary key ("id"));`);

    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_delivery_setting_key" ON "delivery_setting" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_delivery_setting_deleted_at" ON "delivery_setting" ("deleted_at") WHERE deleted_at IS NULL;`);

    // A closed key set. The value stays untyped — that is the cost of key/value
    // — so the key at least cannot be misspelled into a setting that silently
    // never applies, which is the failure mode this constraint exists for.
    this.addSql(`
      ALTER TABLE "delivery_setting" ADD CONSTRAINT "delivery_setting_known_key" CHECK (
        "key" IN ('weekly_off_days', 'default_dispatch_cutoff_minutes', 'default_proof_turnaround_days', 'max_search_days')
      );
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "delivery_setting" cascade;`);
    this.addSql(`drop table if exists "delivery_cutoff" cascade;`);
    this.addSql(`drop table if exists "production_capacity" cascade;`);
    this.addSql(`drop table if exists "courier_transit" cascade;`);
    this.addSql(`drop table if exists "pincode_serviceability" cascade;`);
  }
}
