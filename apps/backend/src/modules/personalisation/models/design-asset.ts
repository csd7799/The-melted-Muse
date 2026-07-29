import { model } from '@medusajs/framework/utils'

import { Design } from './design'

/**
 * §28.2 — `design_asset`.
 *
 * > "An uploaded image and every derivative made from it."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §14.4: "CUSTOMER UPLOADS ARE THE LARGEST UNTRUSTED-INPUT SURFACE ON THE SITE"
 *
 * Every column below is one of §14.4's eight steps made durable, and the reason
 * they are *columns* rather than a processing log is that each one is a gate
 * something later depends on:
 *
 *   - `scan_status` — E4.2's constraint engine refuses to attach an asset that
 *     is not `clean` (its `ASSET_NOT_SCANNED` violation code). §30 calls the
 *     malware scan non-negotiable.
 *   - `exif_stripped` — §14.4 step 4 removes EXIF "including GPS coordinates,
 *     which customers routinely upload without realising". A boolean, so that
 *     "did this file ever have its location scrubbed" is answerable years later
 *     for a DPDP request rather than inferred from a job log that has rotated.
 *   - `dpi_at_print_size` — §14.4 step 5, computed by `dpiAtPrintSize` in
 *     `@tmm/personalisation-core`. Stored because it is what a staff member
 *     reads during proofing (§14.5's borderline-resolution flag), and
 *     recomputing it there would need the area's physical size in a screen that
 *     otherwise does not care about geometry.
 *   - `moderation_status` — improvement **I5** / decision **C3**: automated
 *     pre-screening ahead of human review. `flagged` still reaches a person.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THREE URLS, DELIBERATELY. §14.4 step 6 generates derivatives, and they are not
 * interchangeable: `original` is the untrusted upload and is never served to
 * anyone; `processed` is the EXIF-stripped web derivative the studio and the
 * proof render from; `print_master` is the full-resolution file converted to the
 * template's colour profile, and it is the only one production may use. Folding
 * them into one column is how a web-sized preview ends up on a t-shirt.
 */
export const DesignAsset = model.define('design_asset', {
  id: model.id().primaryKey(),

  /**
   * **Nullable, and the ordering in §14.4 is why.**
   *
   * The pipeline uploads first and configures afterwards: step 1 issues a signed
   * URL and needs the asset id to build the storage key, while the design that
   * will reference it does not exist yet — the published contract confirms the
   * sequence, returning `asset_id` from `/store/uploads/sign` and taking it back
   * later in `DesignInput.asset_ids`.
   *
   * A required parent would force the studio to create an empty design before
   * the customer had chosen a photograph, which is a row written to record an
   * intention rather than a fact.
   *
   * The cost is orphans — an abandoned upload that never joins a design — and
   * they are swept by the same §14.4 step 8 retention job that expires drafts,
   * on the same 30-day clock.
   */
  design: model.belongsTo(() => Design, { mappedBy: 'assets' }).nullable(),

  /**
   * The raw upload, in the quarantine prefix. **Never served.** Nothing outside
   * the processing pipeline reads this, and §14.4 step 3 has it scanned before
   * it is "ever served or opened by staff".
   */
  original_url: model.text(),

  /** EXIF-stripped web derivative (WebP/AVIF). Null until step 6 has run. */
  processed_url: model.text().nullable(),

  /** Full resolution in the template's colour profile. Null until step 6 has run. */
  print_master_url: model.text().nullable(),

  /** As uploaded, read from the file itself rather than from what the client claimed. */
  width_px: model.number(),
  height_px: model.number(),

  /**
   * Bytes. §14.4 step 2 caps this at 15 MB — decision **C2**, which settled a
   * disagreement between §14.4 (15 MB) and §43.5 (20 MB). The cap is enforced by
   * `MAX_UPLOAD_BYTES` in `@tmm/personalisation-core`, by the contract, and by
   * the bucket policy; this records what actually arrived.
   */
  byte_size: model.number(),

  /**
   * The content type as determined **by inspecting the file**, not by trusting
   * the extension or the client's `Content-Type` header (§14.4 step 2). Those
   * two are attacker-controlled; this is what the bytes say.
   */
  detected_mime_type: model.text().nullable(),

  /**
   * The density this file achieves at its area's print size.
   *
   * Null until the asset is attached to an area — the same file at 40mm and at
   * 200mm has two different effective DPIs, so the number is meaningless until
   * there is an area to measure it against.
   */
  dpi_at_print_size: model.number().nullable(),

  /**
   * §14.4 step 3. Mirrors `ImageValue.scanStatus`.
   *
   * Defaults to `pending`, and that default is load-bearing: a row that appears
   * before its scan completes must be unusable, not usable-until-proven-otherwise.
   */
  scan_status: model.enum(['pending', 'clean', 'infected']).default('pending'),

  /** I5 / C3. `flagged` reaches a human; `rejected` is final. */
  moderation_status: model.enum(['pending', 'passed', 'flagged', 'rejected']).default('pending'),

  /** §14.4 step 4 — including GPS. False until the strip has actually run. */
  exif_stripped: model.boolean().default(false),

  /**
   * §14.4 step 7 — optional background removal, "always with an undo (§24)".
   * The undo is why this is a flag beside the derivative rather than a
   * replacement of it: `processed_url` keeps the un-removed version.
   */
  background_removed: model.boolean().default(false),
})
  .indexes([
    { on: ['design_id'] },
    // The scanner's and moderator's work queues, and the §30 audit question
    // "is anything unscanned still reachable?". Partial: a clean, passed asset
    // never appears in either queue, and they are the overwhelming majority.
    { on: ['scan_status'], where: "scan_status <> 'clean'" },
    { on: ['moderation_status'], where: "moderation_status <> 'passed'" },
  ])
