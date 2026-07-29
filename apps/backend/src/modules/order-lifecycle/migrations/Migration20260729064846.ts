import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260729064846 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_lifecycle" drop constraint if exists "order_lifecycle_order_id_unique";`);
    this.addSql(`create table if not exists "lifecycle_audit_log" ("id" text not null, "order_id" text not null, "event" text not null, "from_state" text not null, "to_state" text null, "actor_id" text not null, "actor_role" text not null, "outcome" text not null, "refusal_code" text null, "reason" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "lifecycle_audit_log_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_lifecycle_audit_log_deleted_at" ON "lifecycle_audit_log" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_lifecycle_audit_log_order_id_occurred_at" ON "lifecycle_audit_log" ("order_id", "occurred_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "order_lifecycle" ("id" text not null, "order_id" text not null, "lifecycle_state" text not null, "has_personalised_line" boolean not null default false, "proof_rounds_used" integer not null default 0, "chase_attempts_made" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_lifecycle_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_lifecycle_order_id_unique" ON "order_lifecycle" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_lifecycle_deleted_at" ON "order_lifecycle" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_lifecycle_lifecycle_state_created_at" ON "order_lifecycle" ("lifecycle_state", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "lifecycle_audit_log" cascade;`);

    this.addSql(`drop table if exists "order_lifecycle" cascade;`);
  }

}
