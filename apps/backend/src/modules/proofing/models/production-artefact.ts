import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `production_artefact`. Roadmap **E5.3**, decision **D3**, gap **G5**.
 *
 * > "order_line_item_id, type, storage_key, format, dpi, colour_profile,
 * >  generated_by, generated_at, version. A3's typed abstraction.
 * >  `embroidery_stitch` rows are **uploaded by staff after digitising**, not
 * >  generated."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY `type` IS NOT THREE RENDERER BACK-ENDS
 *
 * D3's ruling reads like a discriminated union over three output formats. It is
 * not, and treating it that way is the exact hole D3 was written to close:
 *
 *   §14.1 says teddies are personalised by embroidery. §14.3 says the system
 *   generates a print-ready DPI/CMYK raster. **No renderer produces a stitch
 *   file.** An embroidery machine consumes DST/PES/EXP emitted by licensed
 *   digitising software driven by a person who decides stitch direction, density,
 *   underlay and pull compensation.
 *
 * So `generated_by` carries an *origin*, and `decideArtefactWrite` in
 * `@tmm/proofing` refuses a rendered stitch file and an uploaded raster with
 * equal firmness. One is impossible; the other has no provable relationship to
 * what the customer approved.
 *
 * VERSIONS ONLY EVER INCREASE, AND NOTHING IS OVERWRITTEN
 *
 * §43.5 requires that "a remake never depends on a derived asset", and the
 * corollary is that the file used for the first attempt has to remain retrievable
 * when the second attempt is investigated. Storage is cheap; "we cannot tell
 * which file we printed" is not.
 *
 * Once production starts, `EFFECTS.LOCK_PRINT_FILE` fires and no further version
 * may be written at all — a correction after that point is a QC failure and a
 * remake, which is a state, not a file swap.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/artefact.ts, DECISIONS.md D3, §43.3, §43.5
 */
export const ProductionArtefact = model.define('production_artefact', {
  id: model.id().primaryKey(),

  /** The engine's ids. Not foreign keys — §4.2. */
  order_line_item_id: model.text(),
  order_id: model.text(),

  /**
   * The proof this file was made from.
   *
   * Same-module reference and a real FK. Not nullable: an artefact with no proof
   * behind it is a file nobody approved, and §43.3's single most valuable guard
   * exists to make that unreachable. For an embroidery line this is also
   * `digitising_task.source_proof_id` — the file and the task must agree about
   * which artwork was digitised.
   */
  proof_id: model.text(),

  /** Mirrors `ARTEFACT_TYPES`. D3's discriminator. */
  type: model.enum(['print_raster', 'print_vector', 'embroidery_stitch']),

  storage_key: model.text(),

  /**
   * From `ARTEFACT_FORMATS[type]`, `CHECK`ed against that list in the migration.
   *
   * An allow-list rather than free text because this column is read by whoever
   * loads the machine, and "the file was a .png but the cutter wanted vector
   * paths" is otherwise discovered at 6am on dispatch day.
   */
  format: model.text(),

  /**
   * Density and colour condition **as produced**, copied from the snapshot rather
   * than read from the template.
   *
   * The third of the three copies `print-spec.ts` describes: the template is the
   * specification, the snapshot is what was approved, and this is what was
   * actually made. When they disagree, that disagreement is the finding.
   *
   * Nullable for `embroidery_stitch`: a stitch file has no DPI and no ICC
   * profile — it has a thread palette — and a zero here would read as a measured
   * value rather than as an inapplicable one.
   */
  dpi: model.number().nullable(),
  colour_profile: model.text().nullable(),

  /**
   * `render` for a machine-produced file, `upload` for a digitised one.
   *
   * D3 made visible in the data. A query for uploaded rasters or rendered stitch
   * files should return nothing, forever, and this column is what makes that
   * checkable rather than assumed.
   */
  origin: model.enum(['render', 'upload']),

  /** The actor. A worker id for a render, a staff or supplier id for an upload. */
  generated_by: model.text(),

  generated_at: model.dateTime(),

  /**
   * 1-based, monotonic per line. `decideArtefactWrite` computes the next one;
   * the unique index below is what makes two concurrent writers unable to agree
   * on it.
   */
  version: model.number().default(1),

  /**
   * Set when a person has checked the file against the approved proof.
   *
   * `true` on write for a render — the renderer composed it *from* the snapshot,
   * so there is nothing to reconcile. `false` on write for an upload, because D3's
   * whole consequence is that a digitised file's relationship to the proof is a
   * human judgement: §36.2 step 8's QC compares the physical stitch-out to the
   * approved proof, not to a file, and this is the checkpoint before that.
   */
  accepted: model.boolean().default(false),

  /** Bytes, for the download screen and for spotting a truncated upload. */
  size_bytes: model.number().nullable(),
})
  .indexes([
    // "The current artefact for this line", asked by the production board, the
    // download route and the QC screen. Unique on the pair so two writers cannot
    // both land version 3 — the arithmetic in `decideArtefactWrite` is correct and
    // races anyway, and this is what makes the loser fail rather than duplicate.
    { on: ['order_line_item_id', 'version'], unique: true, where: 'deleted_at IS NULL' },

    // The production board's day view: "everything to make for this order".
    { on: ['order_id'] },

    // "Which files came from this proof?" — the dispute read, and the check that a
    // superseded proof produced nothing.
    { on: ['proof_id'] },

    // The digitising queue's other half: uploaded files still awaiting a check.
    // Partial, because accepted rows are the overwhelming majority and are never
    // the answer to this question.
    { on: ['type', 'accepted'], where: "accepted = false AND deleted_at IS NULL" },
  ])
