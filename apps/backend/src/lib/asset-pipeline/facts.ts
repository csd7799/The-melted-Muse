import type { AcceptedMimeType, PipelineFacts } from '@tmm/personalisation-core'

/**
 * `design_asset` row ↔ `PipelineFacts`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PIPELINE'S STATE IS THE ROW. THERE IS NO SECOND COPY.
 *
 * The obvious alternative is a `pipeline_state` jsonb column, or a step counter,
 * and both are worse for the same reason: they would be a *second* record of
 * facts the row already holds. `scan_status` and a step counter can disagree,
 * and when they do, one of them is what the constraint engine reads and the
 * other is what the drainer reads.
 *
 * So `nextStep` is derived from the columns that already have to exist —
 * `scan_status` because `validateDesign` gates on it, `exif_stripped` because a
 * DPDP request needs it answerable years later, `moderation_status` because the
 * proofing queue filters on it. The machine adds no state of its own; it adds an
 * *ordering* over state that was already there.
 *
 * The columns this file reads that were not already there are all of the same
 * kind — a fact the row could not otherwise express:
 *
 *   - `received_at` — the key is minted at signing, so a non-empty
 *     `original_url` means "we issued a URL", not "a file arrived". Step 1 is
 *     the arrival, and it needs its own column to be distinguishable.
 *   - `measured_at` — `width_px` carries a placeholder from signing time (the
 *     column refuses non-positive values), so a dimension alone cannot say
 *     whether anything read the file. This is what makes it say so.
 *   - `clean_url` — §5.2's `original_key` vs the promoted, EXIF-stripped copy.
 *     Two objects in two buckets with two security postures; one column each.
 *   - `declared_mime_type` — kept so step 2 can compare the client's claim
 *     against the bytes. Discarding it would lose the renamed-file case, which
 *     is the interesting half of §14.4 step 2.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** The subset of `design_asset` the pipeline reads. */
export type AssetRow = {
  readonly id: string
  readonly original_url: string
  readonly clean_url: string | null
  readonly processed_url: string | null
  readonly print_master_url: string | null
  readonly declared_mime_type: string | null
  readonly detected_mime_type: string | null
  readonly width_px: number
  readonly height_px: number
  readonly byte_size: number
  readonly received_at: Date | null
  readonly measured_at: Date | null
  readonly retain_until: Date | null
  readonly scan_status: string
  readonly moderation_status: string
  readonly exif_stripped: boolean
  readonly halt_code: string | null
  /**
   * §33.2's pair, as stored.
   *
   * Declared here rather than read through a cast at each call site because two
   * routes and the studio all render them, and a cast is how one of them ends up
   * showing a problem with no remedy — which is the one thing §33.2 forbids. The
   * database CHECK (`design_asset_halt_states_a_remedy`) guarantees they are
   * present together whenever `halt_code` is; the type says the same thing one
   * layer up.
   */
  readonly halt_problem: string | null
  readonly halt_remedy: string | null
}

export function factsFromRow(row: AssetRow): PipelineFacts {
  return {
    // The key exists from the moment the URL is signed; the *object* does not.
    // `received_at` is the difference, and reading the key without it would have
    // step 1 complete before anything was uploaded.
    quarantineKey: row.received_at === null ? null : row.original_url,
    detectedMimeType: row.detected_mime_type as AcceptedMimeType | null,
    scanStatus: row.scan_status as PipelineFacts['scanStatus'],
    cleanKey: row.clean_url,
    dimensions:
      row.measured_at === null
        ? null
        : { widthPx: row.width_px, heightPx: row.height_px },
    moderationStatus: row.moderation_status as PipelineFacts['moderationStatus'],
    derivatives:
      row.processed_url === null || row.print_master_url === null
        ? null
        : { previewKey: row.processed_url, printMasterKey: row.print_master_url },
    retainUntil: row.retain_until === null ? null : row.retain_until.toISOString(),
  }
}

/**
 * The columns one step's result changes.
 *
 * Returned as a patch rather than applied, so the driver writes once per step
 * and a crash between two steps leaves the row consistent with exactly the
 * steps that completed. Partial application is what would let a derivative key
 * land without the measurement that justified it.
 */
export type AssetPatch = Record<string, unknown>

export function patchForFacts(before: PipelineFacts, after: PipelineFacts): AssetPatch {
  const patch: AssetPatch = {}

  if (before.quarantineKey !== after.quarantineKey) patch['received_at'] = new Date()
  if (before.detectedMimeType !== after.detectedMimeType) {
    patch['detected_mime_type'] = after.detectedMimeType
  }
  if (before.scanStatus !== after.scanStatus) patch['scan_status'] = after.scanStatus
  if (before.cleanKey !== after.cleanKey) {
    patch['clean_url'] = after.cleanKey
    // The strip and the promotion are one operation (see `ImageProcessor.stripExif`),
    // so the boolean that answers "was this file's GPS ever scrubbed?" is written
    // from the same fact rather than from a separate flag someone could forget.
    patch['exif_stripped'] = true
  }
  if (before.dimensions !== after.dimensions && after.dimensions !== null) {
    patch['width_px'] = after.dimensions.widthPx
    patch['height_px'] = after.dimensions.heightPx
    patch['measured_at'] = new Date()
  }
  if (before.moderationStatus !== after.moderationStatus) {
    patch['moderation_status'] = after.moderationStatus
  }
  if (before.derivatives !== after.derivatives && after.derivatives !== null) {
    patch['processed_url'] = after.derivatives.previewKey
    patch['print_master_url'] = after.derivatives.printMasterKey
  }
  if (before.retainUntil !== after.retainUntil && after.retainUntil !== null) {
    patch['retain_until'] = new Date(after.retainUntil)
  }

  return patch
}
