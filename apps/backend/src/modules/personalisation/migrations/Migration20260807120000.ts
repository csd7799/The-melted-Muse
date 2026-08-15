import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * E4.3 — the columns §14.4's eight-step pipeline needs to resume.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A PIPELINE THAT RESUMES NEEDS COLUMNS AT ALL
 *
 * §14.4's steps do not complete in one process. The scan is a ClamAV round
 * trip, moderation is a paid vendor call, derivative generation is CPU-bound —
 * each can fail, retry hours later, and land on a different worker after a
 * deploy. The moment work resumes from persisted state rather than from a call
 * stack, "in order, none skippable" stops being guaranteed by the code's shape.
 *
 * `@tmm/personalisation-core`'s pipeline puts the ordering in data instead: it
 * derives what is due from the facts recorded so far. Every column below is one
 * of those facts, and each was chosen because the row could not otherwise
 * express it:
 *
 *   `received_at`        The key is written when the signature is issued — it
 *                        has to be, the key is built from the row's id. So a
 *                        non-empty `original_url` means "we handed out a URL",
 *                        not "a file arrived". Step 1 is the arrival.
 *
 *   `declared_mime_type` The client's claim, kept so step 2 can contradict it.
 *                        Without it, "does the content match the declaration"
 *                        collapses to "is it on the allow-list" — and the
 *                        renamed-file case, which is the stored-XSS one, is
 *                        exactly the half that gets lost.
 *
 *   `clean_url`          The EXIF-stripped original in `uploads-clean`, beside
 *                        rather than over the quarantined original. §43.5: "a
 *                        remake never depends on a derived asset".
 *
 *   `measured_at`        `width_px` is non-nullable and refuses non-positive
 *                        values, so signing inserts a 1×1 placeholder. A
 *                        dimension therefore cannot say whether anything read
 *                        the bytes. This says it.
 *
 *   `retain_until`       Step 8's deadline, and — because step 8 is last — the
 *                        marker that the pipeline is done.
 *
 * A HALT IS NOT A FAILURE, AND THEY GET DIFFERENT COLUMNS. `halt_*` is set once,
 * terminally: an infected file, a moderation rejection, bytes that contradict
 * their declaration. `pipeline_attempts` / `pipeline_error` /
 * `pipeline_next_attempt_at` are the other thing entirely — a scanner timeout,
 * a storage 500. Sharing one column between them is how a ClamAV outage tells a
 * customer their photograph is dangerous, and how genuine malware gets
 * re-scanned every minute forever.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * FORWARD-ONLY AND SAFE ON A LIVE TABLE. Every column is nullable or has a
 * default, so this takes no rewrite lock worth naming and no existing row
 * becomes invalid. Rows written before this migration read as "signed, never
 * arrived" — `received_at` null — which is the truthful description of an
 * upload from before the pipeline existed, and the retention sweep collects
 * them on the same clock as any other orphan.
 *
 * @see packages/personalisation-core/src/pipeline.ts
 * @see apps/backend/src/lib/asset-pipeline/facts.ts — the row↔facts mapping
 */
export class Migration20260807120000 extends Migration {

  override async up(): Promise<void> {
    /* ── The eight steps' facts ─────────────────────────────────────────── */

    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "received_at" timestamptz NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "declared_mime_type" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "clean_url" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "measured_at" timestamptz NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "retain_until" timestamptz NULL;`);

    /* ── Halts: terminal, customer-visible ──────────────────────────────── */

    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "halt_code" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "halt_at_step" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "halt_problem" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "halt_remedy" text NULL;`);

    /*
     * §33.2 as a CHECK. A halt without a remedy is a dead end for the customer
     * — the exact failure §33.2 exists to forbid — and the studio is the hardest
     * surface on the site for accessibility (risk R10), where a message that
     * only says "invalid" leaves a screen-reader user with nowhere to go.
     *
     * The constraint is on the table rather than in the code that writes it
     * because there will eventually be more than one writer: a staff override in
     * the proofing queue, a backfill, a support tool.
     */
    this.addSql(`
      ALTER TABLE "design_asset"
      ADD CONSTRAINT "design_asset_halt_states_a_remedy"
      CHECK (
        "halt_code" IS NULL
        OR ("halt_problem" IS NOT NULL AND "halt_remedy" IS NOT NULL
            AND length(btrim("halt_problem")) > 0 AND length(btrim("halt_remedy")) > 0)
      );
    `);

    /* ── Retries: transient, operator-visible ───────────────────────────── */

    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "pipeline_attempts" integer NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "pipeline_error" text NULL;`);
    this.addSql(`ALTER TABLE "design_asset" ADD COLUMN IF NOT EXISTS "pipeline_next_attempt_at" timestamptz NULL;`);

    /*
     * The drainer's work queue.
     *
     * The predicate is the drainer's WHERE clause exactly — not halted, not yet
     * retained — so a finished asset costs nothing to skip. Without the partial,
     * the every-minute drain scans every upload the business has ever taken in
     * order to find the handful with work outstanding, and it gets slower for
     * the rest of the shop's life.
     *
     * `received_at` is deliberately absent from the predicate: it is written by
     * step 1, so an index that required it would only ever match assets that had
     * already been processed. See the note in `jobs/asset-pipeline.ts`.
     */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_design_asset_pipeline_due"
      ON "design_asset" ("pipeline_next_attempt_at")
      WHERE "halt_code" IS NULL
        AND "retain_until" IS NULL
        AND "deleted_at" IS NULL;
    `);

    /*
     * The retention sweep §14.4 step 8 drives. Separate from the index above
     * because it asks the opposite question — which assets are *finished* and
     * past their date — and one index cannot serve both predicates.
     */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_design_asset_retention_due"
      ON "design_asset" ("retain_until")
      WHERE "retain_until" IS NOT NULL AND "deleted_at" IS NULL;
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_design_asset_retention_due";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_design_asset_pipeline_due";`);
    this.addSql(`ALTER TABLE "design_asset" DROP CONSTRAINT IF EXISTS "design_asset_halt_states_a_remedy";`);

    // Dropping these loses the record of which uploads were scanned, stripped
    // and screened — and `scan_status` alone cannot be reconstructed into a
    // pipeline position afterwards. Rolling this back is therefore a decision to
    // re-run the pipeline from step 1 for every asset in flight, which is the
    // correct outcome but is not free: it re-pays the per-image moderation cost.
    for (const column of [
      "pipeline_next_attempt_at",
      "pipeline_error",
      "pipeline_attempts",
      "halt_remedy",
      "halt_problem",
      "halt_at_step",
      "halt_code",
      "retain_until",
      "measured_at",
      "clean_url",
      "declared_mime_type",
      "received_at",
    ]) {
      this.addSql(`ALTER TABLE "design_asset" DROP COLUMN IF EXISTS "${column}";`);
    }
  }

}
