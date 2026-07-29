import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260729064623 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "audit_log" ("id" text not null, "actor_id" text null, "actor_role" text check ("actor_role" in ('owner', 'manager', 'staff', 'production', 'customer', 'system')) not null, "action" text not null, "entity_type" text not null, "entity_id" text not null, "before" jsonb null, "after" jsonb null, "ip" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "audit_log_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_log_deleted_at" ON "audit_log" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "stock_ledger" ("id" text not null, "variant_id" text not null, "delta" integer not null, "reason" text check ("reason" in ('sale', 'return', 'manual_adjustment', 'production_consumption', 'remake', 'reservation_release', 'stock_receipt', 'opening_balance')) not null, "reference_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "stock_ledger_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_stock_ledger_deleted_at" ON "stock_ledger" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "audit_log" cascade;`);

    this.addSql(`drop table if exists "stock_ledger" cascade;`);
  }

}
