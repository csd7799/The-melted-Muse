import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20260729072116 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "outbox" ("id" text not null, "topic" text not null, "payload" jsonb not null, "status" text check ("status" in ('pending', 'dispatched', 'dead')) not null default 'pending', "attempts" integer not null default 0, "available_at" timestamptz not null, "dispatched_at" timestamptz null, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "outbox_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_outbox_deleted_at" ON "outbox" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "outbox" cascade;`);
  }

}
