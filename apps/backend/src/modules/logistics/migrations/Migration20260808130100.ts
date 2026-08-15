import { Migration } from '@medusajs/framework/mikro-orm/migrations'

/**
 * Roadmap **E11** — the logistics module's two tables.
 *
 * The state enumerations mirror `SHIPMENT_STATES` in `@tmm/shipping`; every index
 * states the query it exists for (§5.6).
 */
/*
 * RENAMED FROM `Migration20260808130000` — it collided with the personalisation
 * module's migration of the same name, which migrates first and recorded it, so
 * `shipment` and `shipment_tracking_event` were never created while
 * `db:migrate` reported success. See the note in
 * `catalogue/migrations/Migration20260808120100.ts`.
 */
export class Migration20260808130100 extends Migration {
  private static readonly STATES =
    "'awaiting_pickup', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'undelivered', 'returned_to_origin', 'lost', 'cancelled'"

  override async up(): Promise<void> {
    const states = Migration20260808130100.STATES

    /* ── §26.4 / §12.2 / §36.1 — shipment ─────────────────────────────────── */

    this.addSql(`create table if not exists "shipment" ("id" text not null, "order_id" text not null, "fulfillment_id" text null, "awb" text null, "courier_id" text null, "courier_name" text null, "quoted_freight_minor" integer null, "billed_freight_minor" integer null, "billable_weight_g" integer null, "promise_compromised" boolean not null default false, "shortfall_days" integer null, "state" text check ("state" in (${states})) not null default 'awaiting_pickup', "promised_delivery_date" timestamptz null, "picked_up_at" timestamptz null, "delivered_at" timestamptz null, "needs_attention" boolean not null default false, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shipment_pkey" primary key ("id"));`)

    // NOT a partial index, and the reason is the same as the gift-finder
    // shortlist's: `applyCourierUpdate` locks by AWB and the webhook route needs a
    // single row, so uniqueness has to hold for Postgres to plan an index scan
    // rather than a filtered one. Partial on `awb IS NOT NULL` because a shipment
    // exists before the courier issues a number.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shipment_awb" ON "shipment" ("awb") WHERE "awb" IS NOT NULL AND deleted_at IS NULL;`)

    // "This order's shipments" — the admin order screen and the shipped email.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_order" ON "shipment" ("order_id") WHERE deleted_at IS NULL;`)

    // §36.1's exception queue, as a partial index over the two conditions that
    // mean "a customer will be disappointed and nobody has told them": a courier
    // update needing a person, and a booking that missed the promised date.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_exceptions" ON "shipment" ("updated_at" ASC) WHERE ("needs_attention" = true OR "promise_compromised" = true) AND deleted_at IS NULL;`)

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_deleted_at" ON "shipment" ("deleted_at") WHERE deleted_at IS NULL;`)

    // Money is integer paise and never negative (§43.4). A courier refund is a
    // separate row in the payment records, not a negative freight.
    this.addSql(`ALTER TABLE "shipment" ADD CONSTRAINT "shipment_freight_non_negative" CHECK (("quoted_freight_minor" IS NULL OR "quoted_freight_minor" >= 0) AND ("billed_freight_minor" IS NULL OR "billed_freight_minor" >= 0));`)

    // A weight of zero is a parcel that does not exist; `billableWeightGrams`
    // refuses to compute one, and this is the guarantee behind that refusal.
    this.addSql(`ALTER TABLE "shipment" ADD CONSTRAINT "shipment_weight_positive" CHECK ("billable_weight_g" IS NULL OR "billable_weight_g" > 0);`)

    // A compromise has a size, and a shipment that met its promise has no
    // shortfall. Half of either pair is a row §36.1's queue cannot act on.
    this.addSql(`ALTER TABLE "shipment" ADD CONSTRAINT "shipment_shortfall_matches_compromise" CHECK (("promise_compromised" = false AND "shortfall_days" IS NULL) OR ("promise_compromised" = true AND "shortfall_days" >= 1));`)

    // A delivered shipment was picked up first. Enforced because the courier feed
    // arrives out of order, and the monotonic rule in `@tmm/shipping` is what keeps
    // these two timestamps consistent — this constraint is what says so if a
    // second writer is ever added that does not use it.
    this.addSql(`ALTER TABLE "shipment" ADD CONSTRAINT "shipment_delivery_follows_pickup" CHECK ("delivered_at" IS NULL OR "picked_up_at" IS NULL OR "delivered_at" >= "picked_up_at");`)

    /* ── §27.2 — shipment_tracking_event ──────────────────────────────────── */

    this.addSql(`create table if not exists "shipment_tracking_event" ("id" text not null, "shipment_id" text null, "provider_event_id" text not null, "awb" text not null, "state" text check ("state" in (${states})) not null, "provider_status" text not null, "location" text null, "reason" text null, "applied" boolean not null default true, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shipment_tracking_event_pkey" primary key ("id"));`)

    // A real constraint rather than a partial unique index, because
    // `insertEvent` uses it as an `ON CONFLICT` target — and Postgres will only
    // accept a non-partial unique constraint there. This is what makes a replayed
    // webhook a no-op insert instead of a second row.
    this.addSql(`ALTER TABLE "shipment_tracking_event" ADD CONSTRAINT "shipment_tracking_event_provider_event_id_unique" UNIQUE ("provider_event_id");`)

    // "This shipment's feed, in the courier's own order" — the support answer to
    // "where was it on Tuesday", and the input `reduceTrackingFeed` replays.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_tracking_event_feed" ON "shipment_tracking_event" ("shipment_id", "occurred_at" ASC) WHERE deleted_at IS NULL;`)

    // Events that arrived for an AWB we never booked, or that the monotonic rule
    // declined. Both are reconciliation signals — "we are receiving another
    // seller's webhooks", "this courier's feed is misbehaving" — and both are
    // invisible unless the ignored rows are kept and queryable.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_tracking_event_unapplied" ON "shipment_tracking_event" ("occurred_at" DESC) WHERE "applied" = false AND deleted_at IS NULL;`)

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_tracking_event_deleted_at" ON "shipment_tracking_event" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shipment_tracking_event" cascade;`)
    this.addSql(`drop table if exists "shipment" cascade;`)
  }
}
