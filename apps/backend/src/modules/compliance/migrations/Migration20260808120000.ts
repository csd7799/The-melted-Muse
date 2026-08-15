import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Roadmap **E11** — §5.5's last two messaging tables: `consent_record` and
 * `notification_log`.
 *
 * `consent_record` joins `audit_log` and `stock_ledger` as **append-only at the
 * database level**, using the same trigger those two use. §30.3 asks for an audit
 * trail rather than a boolean, and an audit trail that can be updated is a
 * boolean with extra columns.
 *
 * `notification_log` is deliberately **not** append-only: a provider webhook moves
 * one row from `sent` to `delivered` to `bounced`, and that is one message's story
 * rather than three facts.
 */
export class Migration20260808120000 extends Migration {
  override async up(): Promise<void> {
    /* ── §30.3 — consent_record ───────────────────────────────────────────── */

    this.addSql(`create table if not exists "consent_record" ("id" text not null, "customer_id" text null, "subject_hash" text not null, "type" text check ("type" in ('transactional', 'marketing_email', 'whatsapp_marketing')) not null, "granted" boolean not null, "source" text not null, "policy_version" text not null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "consent_record_pkey" primary key ("id"));`)

    // The dispatch-time question, asked before every marketing send: "the latest
    // record of this type for this subject, as of now". Descending on `occurred_at`
    // so the answer is the first row read.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_consent_record_subject_type" ON "consent_record" ("subject_hash", "type", "occurred_at" DESC) WHERE deleted_at IS NULL;`)

    // The account screen and a DSAR export: "everything this customer ever said".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_consent_record_customer" ON "consent_record" ("customer_id", "occurred_at" DESC) WHERE "customer_id" IS NOT NULL AND deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_consent_record_deleted_at" ON "consent_record" ("deleted_at") WHERE deleted_at IS NULL;`)

    // A consent with no source is not evidence — it is a row. §30.3 asks for
    // "timestamp and source", and an empty string satisfies NOT NULL while
    // satisfying nothing else.
    this.addSql(`ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_has_provenance" CHECK (length("source") > 0 AND length("policy_version") > 0 AND length("subject_hash") > 0);`)

    /**
     * Append-only, at the role level rather than by convention (§5.4, I10).
     *
     * The same trigger shape the audit log uses. `UPDATE` and `DELETE` are refused
     * outright; `service.ts` refuses them one layer earlier with an explanation, and
     * this is what makes that explanation true for a caller that bypasses the
     * service — a psql session, a CSV import, a future module.
     *
     * `deleted_at` is deliberately NOT exempted. There is no soft delete for a
     * consent: the §30.3 retention job erases a customer's history as one recorded
     * act, and it runs with the trigger disabled inside its own transaction.
     */
    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_refuse_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION '% is append-only (§27.2, §30.3). Append a new row describing the change instead.', TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END;
      $$ LANGUAGE plpgsql;
    `)

    this.addSql(`
      CREATE TRIGGER "consent_record_append_only"
      BEFORE UPDATE OR DELETE ON "consent_record"
      FOR EACH ROW EXECUTE FUNCTION tmm_refuse_mutation();
    `)

    /* ── §5.5 / §23.2 — notification_log ──────────────────────────────────── */

    this.addSql(`create table if not exists "notification_log" ("id" text not null, "event" text not null, "channel" text check ("channel" in ('email', 'whatsapp')) not null default 'email', "template_id" text not null, "recipient_hash" text not null, "entity_id" text null, "status" text check ("status" in ('queued', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed')) not null default 'queued', "provider_message_id" text null, "attempts" integer not null default 0, "suppression_reason" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "notification_log_pkey" primary key ("id"));`)

    // **The query `decideDispatch` runs before every send**: this recipient's rows
    // inside the cap window. It reads them for all four policies at once — hard
    // suppression, duplicate detection, the §23.2 cap, and the audit of refusals —
    // so this index is on the critical path of every message the shop sends.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_notification_log_recipient_window" ON "notification_log" ("recipient_hash", "occurred_at" DESC) WHERE deleted_at IS NULL;`)

    // Duplicate suppression's narrower form: "was this exact event already sent
    // for this entity". A partial index, because the states that count as a send
    // are a minority of a busy log.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_notification_log_event_entity" ON "notification_log" ("event", "entity_id", "occurred_at" DESC) WHERE "status" IN ('sent', 'delivered') AND deleted_at IS NULL;`)

    // §31.3's deliverability alert, and roadmap R14's monitoring: "bounces and
    // complaints in the last hour". With email the only automated channel, this is
    // the query that notices the sending domain is in trouble.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_notification_log_failures" ON "notification_log" ("occurred_at" DESC) WHERE "status" IN ('bounced', 'complained', 'failed') AND deleted_at IS NULL;`)

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_notification_log_deleted_at" ON "notification_log" ("deleted_at") WHERE deleted_at IS NULL;`)

    // A suppression without a reason is unactionable: the operator's next question
    // is always "why did this not send", and the answer would otherwise be in
    // application logs §19 permits the pipeline to have dropped. The inverse is
    // also constrained — a `sent` row carrying a suppression reason is two
    // contradictory claims about the same message.
    this.addSql(`ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_suppression_has_reason" CHECK (("status" = 'suppressed' AND "suppression_reason" IS NOT NULL) OR ("status" <> 'suppressed' AND "suppression_reason" IS NULL));`)

    this.addSql(`ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_attempts_sane" CHECK ("attempts" >= 0);`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "notification_log" cascade;`)
    this.addSql(`DROP TRIGGER IF EXISTS "consent_record_append_only" ON "consent_record";`)
    this.addSql(`drop table if exists "consent_record" cascade;`)

    // `tmm_refuse_mutation()` is left in place: the audit log and the stock ledger
    // may already use it, and dropping a function another trigger depends on takes
    // those tables' protection with it.
  }
}
