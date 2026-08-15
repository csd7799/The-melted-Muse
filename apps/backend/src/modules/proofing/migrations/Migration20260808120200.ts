import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Roadmap **E5** — the proofing and production pipeline's tables.
 *
 * §5.3 lists seven tables. Six of them are here; the seventh,
 * `production_capacity`, was created by E6's migration because the delivery
 * promise had to read it before E5 existed to write it (see
 * `modules/delivery/models/production-capacity.ts`, which says so at length).
 * E5.10's remaining half is the write side, and that is a service method on the
 * delivery module rather than a table here.
 *
 * | Table | § | What it is for |
 * |---|---|---|
 * | `proof` | §5.3, E5.1 | The frozen `design_snapshot` and the proof's own status |
 * | `proof_token` | §5.3, E5.6 | Signed, expiring, single-purpose approval links |
 * | `production_artefact` | §5.3, E5.3 | D3's typed, versioned output file |
 * | `digitising_task` | §5.3, E5.3 | The manual embroidery step §14.3 assumed away |
 * | `artefact_download` | §5.3, E5.9 | §27.3's mandatory print-file access log |
 * | `qc_record` | §5.3, §36.3 | The checklist as data, so §34's remake rate has a cause |
 * | `proof_escalation` | — | §37.3's "escalates to a call", which §5.3 has no row for |
 *
 * Every enumeration carries a `CHECK` mirroring a TypeScript union, per the ERD's
 * cross-cutting rule: **the union is the error message, the constraint is the
 * guarantee.** The path a union cannot cover is data that reached the database
 * without passing through the application, and for this module that path is real —
 * a supplier's stitch file registered by a script, a capacity CSV in a festive
 * week, a backfill after an incident.
 *
 * Every index has a stated reason (§5.6), on the model or above it here.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CONSTRAINTS THAT ARE NOT MERELY VALIDATION
 *
 * Four of the checks below encode a decision rather than a data shape, and each
 * one exists because the failure it prevents is silent:
 *
 *  1. `proof_round_bounded` — `round BETWEEN 1 AND 3`. §37.3's bound at the one
 *     layer no code path can go around. A round-4 proof would be a proof the
 *     machine refused to authorise, sitting in the queue looking legitimate.
 *
 *  2. `production_artefact_origin_matches_type` — a stitch file may not have
 *     `origin = 'render'`, and a raster or vector may not have `origin = 'upload'`.
 *     This is **D3 as a database constraint**: no renderer can produce a stitch
 *     file, and an uploaded raster has no provable relationship to the approved
 *     proof. `decideArtefactWrite` refuses both; this is what makes that true for
 *     a script as well.
 *
 *  3. `qc_record_failures_match_passed` — a pass with failures listed, or a
 *     failure with none, is a row that means nothing and would corrupt §34's
 *     remake-rate attribution rather than break anything visibly.
 *
 *  4. `digitising_task_accepted_has_output` — an accepted task with no artefact is
 *     a line the production board believes is ready and cannot make.
 *
 * `artefact_download` is **append-only at the database role level**, joining
 * `audit_log`, `stock_ledger` and `invoice`. §27.3 asks for print-file downloads
 * to be audit-logged, and a log that can be edited is not a log. The trigger
 * function `tmm_refuse_mutation` already exists from I10's migration; this reuses
 * it rather than defining a second one, so the error message is the same sentence
 * wherever it is hit.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Forward-only, applied by the pipeline, never by hand (§31.2).
 */
/*
 * RENAMED FROM `Migration20260808120000` — it collided with the compliance and
 * catalogue modules' migrations of the same name. Medusa keys ONE shared
 * `mikro_orm_migrations` table on the class name with no module column, so
 * compliance recorded the name first and this migration was skipped in silence:
 * all seven tables below were absent while `db:migrate` reported success.
 * See the note in `catalogue/migrations/Migration20260808120100.ts`.
 */
export class Migration20260808120200 extends Migration {

  override async up(): Promise<void> {

    /* ── §5.3 — `proof`: the frozen snapshot (E5.1) ──────────────────────── */

    this.addSql(`create table if not exists "proof" ("id" text not null, "order_line_item_id" text not null, "order_id" text not null, "design_snapshot" jsonb not null, "snapshot_hash" text not null, "render_key" text null, "status" text check ("status" in ('pending_render', 'awaiting_review', 'rejected_internally', 'sent', 'approved', 'changes_requested', 'escalated', 'expired_no_response', 'superseded')) not null default 'pending_render', "round" integer not null default 1, "flags" jsonb null, "generated_at" timestamptz null, "sent_at" timestamptz null, "responded_at" timestamptz null, "responded_by" text null, "chase_attempts_made" integer not null default 0, "staff_notes" text null, "change_request_text" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "proof_pkey" primary key ("id"));`);

    // §37.3's bound, at the layer nothing can route around. See the header.
    this.addSql(`ALTER TABLE "proof" ADD CONSTRAINT "proof_round_bounded" CHECK ("round" BETWEEN 1 AND 3);`);

    // C1's clock has to have a start. `sent` with no `sent_at` is an order that
    // nothing will ever chase and that the cut-off can therefore never reach —
    // it would sit in `proof_sent` until a person noticed by hand.
    this.addSql(`ALTER TABLE "proof" ADD CONSTRAINT "proof_sent_has_sent_at" CHECK ("status" <> 'sent' OR "sent_at" IS NOT NULL);`);

    // A decision is a decision *and* a timestamp. §43.3: "Approval recorded with
    // timestamp — this is the evidence in any later dispute."
    this.addSql(`ALTER TABLE "proof" ADD CONSTRAINT "proof_decided_has_responded_at" CHECK ("status" NOT IN ('approved', 'changes_requested') OR "responded_at" IS NOT NULL);`);

    // A change request without the words is a round spent for nothing.
    this.addSql(`ALTER TABLE "proof" ADD CONSTRAINT "proof_change_request_has_text" CHECK ("status" <> 'changes_requested' OR "change_request_text" IS NOT NULL);`);

    this.addSql(`ALTER TABLE "proof" ADD CONSTRAINT "proof_chases_non_negative" CHECK ("chase_attempts_made" >= 0);`);

    // §5.6 names this index explicitly: "`proof(status, sent_at)` for the ageing
    // alert (§31.3)". Also the chase scheduler's only read.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_status_sent_at" ON "proof" ("status", "sent_at") WHERE deleted_at IS NULL;`);
    // "The proofs for this order" — every order screen, every proofing transition.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_order_id" ON "proof" ("order_id") WHERE deleted_at IS NULL;`);
    // One row per line per round. Not unique on the line alone: history is evidence.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_proof_line_round" ON "proof" ("order_line_item_id", "round") WHERE deleted_at IS NULL;`);
    // "Have we already rendered exactly this artwork?" — the artefact job's guard.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_snapshot_hash" ON "proof" ("snapshot_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_deleted_at" ON "proof" ("deleted_at") WHERE deleted_at IS NULL;`);

    /* ── §5.3 — `proof_token`: the approval link (E5.6) ──────────────────── */

    this.addSql(`create table if not exists "proof_token" ("id" text not null, "proof_id" text not null, "token_hash" text not null, "purpose" text check ("purpose" in ('proof_decision', 'proof_view')) not null, "expires_at" timestamptz not null, "consumed_at" timestamptz null, "consumed_from_ip" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "proof_token_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "proof_token" ADD CONSTRAINT "proof_token_proof_id_foreign" FOREIGN KEY ("proof_id") REFERENCES "proof" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    // The token is never stored, so the digest is all there is to identify it by.
    // A blank one would be a row that `constantTimeEquals` matches against an
    // empty presented hash.
    this.addSql(`ALTER TABLE "proof_token" ADD CONSTRAINT "proof_token_hash_not_blank" CHECK (length("token_hash") >= 16);`);

    // THE HOT PATH, and the only read that matters: "is this presented digest one
    // we issued?". Unique, because two rows with one digest would be one link
    // authorising two proofs.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_proof_token_hash" ON "proof_token" ("token_hash") WHERE deleted_at IS NULL;`);
    // "The live decision link for this proof" — what the chase message reuses so
    // the customer is not sent a second token for the same decision.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_token_proof_purpose" ON "proof_token" ("proof_id", "purpose") WHERE deleted_at IS NULL;`);
    // §30.3's purge. A credential-shaped row past its expiry has no further use.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_token_expires_at" ON "proof_token" ("expires_at") WHERE deleted_at IS NULL;`);

    /* ── §5.3 — `production_artefact`: D3's typed output (E5.3) ──────────── */

    this.addSql(`create table if not exists "production_artefact" ("id" text not null, "order_line_item_id" text not null, "order_id" text not null, "proof_id" text not null, "type" text check ("type" in ('print_raster', 'print_vector', 'embroidery_stitch')) not null, "storage_key" text not null, "format" text not null, "dpi" integer null, "colour_profile" text null, "origin" text check ("origin" in ('render', 'upload')) not null, "generated_by" text not null, "generated_at" timestamptz not null, "version" integer not null default 1, "accepted" boolean not null default false, "size_bytes" integer null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "production_artefact_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "production_artefact" ADD CONSTRAINT "production_artefact_proof_id_foreign" FOREIGN KEY ("proof_id") REFERENCES "proof" ("id") ON UPDATE CASCADE ON DELETE RESTRICT;`);

    // **D3 as a database constraint.** No renderer produces a stitch file, and an
    // uploaded raster has no provable link to the approved proof.
    this.addSql(`ALTER TABLE "production_artefact" ADD CONSTRAINT "production_artefact_origin_matches_type" CHECK (("type" = 'embroidery_stitch' AND "origin" = 'upload') OR ("type" IN ('print_raster', 'print_vector') AND "origin" = 'render'));`);

    // `ARTEFACT_FORMATS`, mirrored. A `.png` where the cutter wanted vector paths
    // is otherwise discovered at 6am on dispatch day.
    this.addSql(`ALTER TABLE "production_artefact" ADD CONSTRAINT "production_artefact_format_matches_type" CHECK (("type" = 'print_raster' AND "format" IN ('tiff', 'png')) OR ("type" = 'print_vector' AND "format" IN ('pdf', 'svg')) OR ("type" = 'embroidery_stitch' AND "format" IN ('dst', 'pes', 'exp')));`);

    // A printed artefact states the density and colour condition it was made at;
    // a stitch file has neither, and a zero would read as a measured value.
    this.addSql(`ALTER TABLE "production_artefact" ADD CONSTRAINT "production_artefact_print_has_colour_spec" CHECK ("type" = 'embroidery_stitch' OR ("dpi" IS NOT NULL AND "dpi" > 0 AND "colour_profile" IS NOT NULL));`);

    this.addSql(`ALTER TABLE "production_artefact" ADD CONSTRAINT "production_artefact_version_positive" CHECK ("version" >= 1);`);

    // "The current artefact for this line". Unique on the pair, so two writers
    // cannot both land version 3 — `decideArtefactWrite`'s arithmetic is correct
    // and still races, and this is what makes the loser fail rather than duplicate.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_production_artefact_line_version" ON "production_artefact" ("order_line_item_id", "version") WHERE deleted_at IS NULL;`);
    // The production board's day view: "everything to make for this order".
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_production_artefact_order_id" ON "production_artefact" ("order_id") WHERE deleted_at IS NULL;`);
    // "Which files came from this proof?" — the dispute read.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_production_artefact_proof_id" ON "production_artefact" ("proof_id") WHERE deleted_at IS NULL;`);
    // Uploaded files still awaiting a human check. Partial: accepted rows are the
    // bulk of the table and never the answer to this question.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_production_artefact_unaccepted" ON "production_artefact" ("type") WHERE "accepted" = false AND deleted_at IS NULL;`);

    /* ── §5.3 — `digitising_task`: the manual step (E5.3, D3) ────────────── */

    this.addSql(`create table if not exists "digitising_task" ("id" text not null, "order_line_item_id" text not null, "order_id" text not null, "source_proof_id" text not null, "status" text check ("status" in ('unassigned', 'awaiting_supplier', 'submitted', 'accepted', 'rejected', 'abandoned')) not null default 'unassigned', "assigned_to" text null, "output_artefact_id" text null, "due_at" timestamptz not null, "resolved_at" timestamptz null, "rejection_reason" text null, "brief" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "digitising_task_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "digitising_task" ADD CONSTRAINT "digitising_task_source_proof_id_foreign" FOREIGN KEY ("source_proof_id") REFERENCES "proof" ("id") ON UPDATE CASCADE ON DELETE RESTRICT;`);
    this.addSql(`ALTER TABLE "digitising_task" ADD CONSTRAINT "digitising_task_output_artefact_id_foreign" FOREIGN KEY ("output_artefact_id") REFERENCES "production_artefact" ("id") ON UPDATE CASCADE ON DELETE SET NULL;`);

    // An accepted task with no file is a line the production board believes is
    // ready and cannot make.
    this.addSql(`ALTER TABLE "digitising_task" ADD CONSTRAINT "digitising_task_accepted_has_output" CHECK ("status" <> 'accepted' OR "output_artefact_id" IS NOT NULL);`);

    // A rejection is an instruction for attempt two. Without the reason it is a
    // supplier being told to guess again.
    this.addSql(`ALTER TABLE "digitising_task" ADD CONSTRAINT "digitising_task_rejected_has_reason" CHECK ("status" <> 'rejected' OR "rejection_reason" IS NOT NULL);`);

    // `unassigned` means nobody owns it. An assignee on an unassigned row is the
    // queue showing our backlog as somebody else's.
    this.addSql(`ALTER TABLE "digitising_task" ADD CONSTRAINT "digitising_task_unassigned_has_no_assignee" CHECK ("status" <> 'unassigned' OR "assigned_to" IS NULL);`);

    // THE QUEUE. Soonest deadline first, live rows only — the same promise-first
    // ordering §38.3 imposes on proof review, for the same reason.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_digitising_task_due" ON "digitising_task" ("due_at") WHERE "status" IN ('unassigned', 'awaiting_supplier', 'submitted', 'rejected') AND deleted_at IS NULL;`);
    // "What is this supplier holding?" — the chase, and the invoice check.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_digitising_task_assignee" ON "digitising_task" ("assigned_to", "status") WHERE deleted_at IS NULL;`);
    // One live task per line: a second means two people digitising the same teddy,
    // and two competing claims on artefact version 1.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_digitising_task_one_live_per_line" ON "digitising_task" ("order_line_item_id") WHERE "status" <> 'abandoned' AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_digitising_task_order_id" ON "digitising_task" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_digitising_task_source_proof" ON "digitising_task" ("source_proof_id") WHERE deleted_at IS NULL;`);

    /* ── §5.3 — `artefact_download`: §27.3's access log (E5.9) ───────────── */

    this.addSql(`create table if not exists "artefact_download" ("id" text not null, "artefact_id" text not null, "artefact_version" integer not null, "actor_id" text not null, "actor_role" text check ("actor_role" in ('owner', 'manager', 'staff', 'production', 'customer', 'system')) not null, "purpose" text check ("purpose" in ('production', 'remake', 'supplier', 'investigation')) not null, "historical" boolean not null default false, "downloaded_at" timestamptz not null, "ip" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "artefact_download_pkey" primary key ("id"));`);

    // RESTRICT, not CASCADE. §27.3's record must outlive a soft-deleted artefact
    // row — the copy still left the building.
    this.addSql(`ALTER TABLE "artefact_download" ADD CONSTRAINT "artefact_download_artefact_id_foreign" FOREIGN KEY ("artefact_id") REFERENCES "production_artefact" ("id") ON UPDATE CASCADE ON DELETE RESTRICT;`);

    // "Unknown" is not an answer that can be given three weeks later.
    this.addSql(`ALTER TABLE "artefact_download" ADD CONSTRAINT "artefact_download_actor_identified" CHECK (length(btrim("actor_id")) > 0);`);

    // "Who has taken a copy of this file?" — the dispute and DSAR read.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_artefact_download_artefact" ON "artefact_download" ("artefact_id", "downloaded_at");`);
    // "What has this person downloaded?" — the offboarding and incident read, and
    // what §30.1's least-privilege review is actually checked against.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_artefact_download_actor" ON "artefact_download" ("actor_id", "downloaded_at");`);
    // §34's remake-rate attribution: downloads by purpose over a period.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_artefact_download_purpose" ON "artefact_download" ("purpose", "downloaded_at");`);

    /* ── §5.3 — `qc_record`: §36.3's checklist as data ───────────────────── */

    this.addSql(`create table if not exists "qc_record" ("id" text not null, "order_line_item_id" text not null, "order_id" text not null, "proof_id" text null, "checklist_version" text not null, "passed" boolean not null, "failed_checks" jsonb null, "actor_id" text not null, "inspected_at" timestamptz not null, "attempt" integer not null default 1, "photo_url" text null, "notes" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "qc_record_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "qc_record" ADD CONSTRAINT "qc_record_proof_id_foreign" FOREIGN KEY ("proof_id") REFERENCES "proof" ("id") ON UPDATE CASCADE ON DELETE SET NULL;`);

    // A pass with failures listed, or a failure with none, is a row that means
    // nothing — and it corrupts §34's attribution rather than breaking visibly.
    // `jsonb_array_length` on a non-array raises, so the type is asserted too.
    this.addSql(`ALTER TABLE "qc_record" ADD CONSTRAINT "qc_record_failures_match_passed" CHECK (("passed" = true AND ("failed_checks" IS NULL OR (jsonb_typeof("failed_checks") = 'array' AND jsonb_array_length("failed_checks") = 0))) OR ("passed" = false AND "failed_checks" IS NOT NULL AND jsonb_typeof("failed_checks") = 'array' AND jsonb_array_length("failed_checks") > 0));`);

    this.addSql(`ALTER TABLE "qc_record" ADD CONSTRAINT "qc_record_attempt_positive" CHECK ("attempt" >= 1);`);

    // §36.3 is a person looking at an object. A `system` inspector is an
    // inspection that did not happen.
    this.addSql(`ALTER TABLE "qc_record" ADD CONSTRAINT "qc_record_actor_identified" CHECK (length(btrim("actor_id")) > 0);`);

    // §34's reports: failures over a period. Partial, because passes are the bulk
    // of the table and never what the report asks for.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_qc_record_failures" ON "qc_record" ("inspected_at") WHERE "passed" = false AND deleted_at IS NULL;`);
    // "What happened to this unit?", including across remakes.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_qc_record_line_attempt" ON "qc_record" ("order_line_item_id", "attempt") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_qc_record_order_id" ON "qc_record" ("order_id") WHERE deleted_at IS NULL;`);
    // The read that stops a shortened checklist reading as an improvement.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_qc_record_checklist" ON "qc_record" ("checklist_version", "passed") WHERE deleted_at IS NULL;`);

    /* ── `proof_escalation`: §37.3's "escalates to a call" (E5.7) ────────── */

    this.addSql(`create table if not exists "proof_escalation" ("id" text not null, "proof_id" text not null, "order_id" text not null, "rounds_used" integer not null, "reason" text not null, "customer_text" text not null, "raised_at" timestamptz not null, "due_at" timestamptz not null, "status" text check ("status" in ('open', 'contacted', 'resolved', 'abandoned')) not null default 'open', "assigned_to" text null, "resolved_at" timestamptz null, "outcome_notes" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "proof_escalation_pkey" primary key ("id"));`);

    this.addSql(`ALTER TABLE "proof_escalation" ADD CONSTRAINT "proof_escalation_proof_id_foreign" FOREIGN KEY ("proof_id") REFERENCES "proof" ("id") ON UPDATE CASCADE ON DELETE CASCADE;`);

    // A resolved escalation records what was agreed. The outcome is normally a
    // fourth proof produced by hand or a cancellation by agreement, and both need
    // a written basis when the refund is queried.
    this.addSql(`ALTER TABLE "proof_escalation" ADD CONSTRAINT "proof_escalation_resolved_has_outcome" CHECK ("status" <> 'resolved' OR ("resolved_at" IS NOT NULL AND "outcome_notes" IS NOT NULL));`);

    // The queue: open escalations, most overdue first.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_escalation_due" ON "proof_escalation" ("due_at") WHERE "status" IN ('open', 'contacted') AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proof_escalation_order_id" ON "proof_escalation" ("order_id") WHERE deleted_at IS NULL;`);
    // One live escalation per proof: a second is the same call raised twice.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_proof_escalation_one_live" ON "proof_escalation" ("proof_id") WHERE "status" IN ('open', 'contacted') AND deleted_at IS NULL;`);

    /* ── §27.3 — the access log is append-only, like `audit_log` ─────────── *
     *
     * `tmm_refuse_mutation` is I10's shared function and is reused rather than
     * redefined, so the refusal is the same sentence wherever it is hit. The
     * REVOKE is defence in depth for the production topology, where the
     * application role is not the table owner; a no-op when it is.            */

    this.addSql(`DROP TRIGGER IF EXISTS "artefact_download_append_only" ON "artefact_download";`);
    this.addSql(`
      CREATE TRIGGER "artefact_download_append_only"
      BEFORE UPDATE OR DELETE ON "artefact_download"
      FOR EACH ROW EXECUTE FUNCTION tmm_refuse_mutation();
    `);
    this.addSql(`REVOKE UPDATE, DELETE, TRUNCATE ON "artefact_download" FROM PUBLIC;`);

    /* ── §28.2's immutability, at the layer nothing routes around ────────── *
     *
     * `design_snapshot` is the reason `proof` exists, and the whole argument for
     * copying rather than referencing collapses if the copy can be rewritten. A
     * change request produces a NEW proof row; it does not edit this one.
     *
     * The trigger is deliberately narrower than `tmm_refuse_mutation`: the row's
     * other columns must stay mutable, because a proof legitimately moves from
     * `pending_render` to `awaiting_review` to `sent` and collects a
     * `responded_at`. It is the snapshot and its hash that are frozen.           */

    this.addSql(`
      CREATE OR REPLACE FUNCTION tmm_refuse_snapshot_rewrite()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION
          'proof.design_snapshot is frozen (§28.2): editing a template must never rewrite history. A change produces a NEW proof row, not an edit to this one.'
          USING ERRCODE = 'restrict_violation';
      END;
      $$;
    `);

    this.addSql(`DROP TRIGGER IF EXISTS "proof_snapshot_frozen" ON "proof";`);
    this.addSql(`
      CREATE TRIGGER "proof_snapshot_frozen"
      BEFORE UPDATE OF "design_snapshot", "snapshot_hash" ON "proof"
      FOR EACH ROW
      WHEN (OLD."design_snapshot"::text <> NEW."design_snapshot"::text OR OLD."snapshot_hash" <> NEW."snapshot_hash")
      EXECUTE FUNCTION tmm_refuse_snapshot_rewrite();
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP TRIGGER IF EXISTS "proof_snapshot_frozen" ON "proof";`);
    this.addSql(`DROP FUNCTION IF EXISTS tmm_refuse_snapshot_rewrite();`);

    // The trigger goes; the function does not. `tmm_refuse_mutation` is I10's and
    // is still guarding `audit_log`, `stock_ledger` and `invoice`.
    this.addSql(`DROP TRIGGER IF EXISTS "artefact_download_append_only" ON "artefact_download";`);

    // Reverse creation order — the FKs point backwards through this list.
    this.addSql(`drop table if exists "proof_escalation" cascade;`);
    this.addSql(`drop table if exists "qc_record" cascade;`);
    this.addSql(`drop table if exists "artefact_download" cascade;`);
    this.addSql(`drop table if exists "digitising_task" cascade;`);
    this.addSql(`drop table if exists "production_artefact" cascade;`);
    this.addSql(`drop table if exists "proof_token" cascade;`);
    this.addSql(`drop table if exists "proof" cascade;`);
  }

}
