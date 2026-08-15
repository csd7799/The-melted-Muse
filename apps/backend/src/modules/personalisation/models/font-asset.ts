import { model } from '@medusajs/framework/utils'

/**
 * §5.2 — `font_asset`. Roadmap **E5.4**, gap **G4**, risk **R5**.
 *
 * > "family, weight, file_key, licence_type, licence_expires_at,
 * >  permits_embedding, permits_embroidery. Roadmap G4 — commercial
 * >  print/embroidery rights are a purchase, tracked as data."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE POINT OF THE TABLE IS THAT A LICENCE IS NOT IMPLIED BY INSTALLATION
 *
 * R5's mitigation puts it plainly: *"commercial-output rights are a purchase, not
 * a download."* A font on the designer's machine grants a desktop licence. It does
 * not grant the right to embed outlines in a print file sold to a customer, and it
 * very commonly does not grant the right to derive stitch paths from them — a
 * stitch file is a derivative work of the outlines, and foundries license it
 * separately or not at all.
 *
 * So the two rights are two columns, not one `commercial_use` boolean. Collapsing
 * them would make every embroidery order look licensed because the print licence
 * was bought, which is exactly the invisible exposure G4 names.
 *
 * AND A LICENCE EXPIRES, WHICH CUTS BOTH WAYS
 *
 * `licence_expires_at` is why the design snapshot copies these flags rather than
 * resolving them at production time (see `FontSnapshot`). An expired licence must
 * **not** retroactively invalidate the proof a customer approved in October — but
 * producing a *new* file today is a fresh use, and `decideFontUsage` refuses it.
 * Copying records what was true then; this table records what is true now; and the
 * disagreement between them is the finding.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `permits_embedding` and `permits_embroidery` default to **false**. The safe
 * value is the one you get by accident — the same reasoning
 * `RetentionPurgePayload.dryRun` states — because the failure mode of the opposite
 * default is shipping a product under a licence nobody checked.
 *
 * @see packages/proofing/src/print-spec.ts (`decideFontUsage`), G4, R5
 */
export const FontAsset = model.define('font_asset', {
  id: model.id().primaryKey(),

  /**
   * The family name **as the design references it** — `TextValue.font` matches on
   * this string, and `flagProof` raises `font_missing` when it does not.
   *
   * Not the file's internal name, which differs between a foundry's desktop and
   * webfont builds of the same face and would silently stop matching after a
   * re-download.
   */
  family: model.text(),

  /** `400`, `700`, `italic 400`. Text, because variable fonts have ranges. */
  weight: model.text(),

  /** Object-store key for the file the renderer loads. */
  file_key: model.text(),

  /**
   * What was bought. `commercial-desktop`, `commercial-print`, `open-source`,
   * `custom-agreement`.
   *
   * Free text on purpose: a foundry's licence names are theirs, and an enum here
   * would force a real agreement into the nearest wrong category — which is the
   * shape of mistake that makes an audit unanswerable.
   */
  licence_type: model.text(),

  /**
   * Null means perpetual. Not "unknown" — a licence whose term nobody recorded is
   * a licence that should be looked up before the font is used, and leaving the
   * grant booleans false is how that is expressed.
   */
  licence_expires_at: model.dateTime().nullable(),

  /** G4 — the right to embed outlines in a print file (PDF/X, or rasterised). */
  permits_embedding: model.boolean().default(false),

  /** G4 — the separately granted right to derive stitch paths. Routinely withheld. */
  permits_embroidery: model.boolean().default(false),

  /**
   * Where the evidence lives: the invoice, the licence PDF, the email thread.
   *
   * The column that turns "we believe we are licensed" into something a person can
   * check in an afternoon. R5 is a *Medium/Medium* risk precisely because it is
   * discovered late; this is what makes it discoverable early.
   */
  licence_reference: model.text().nullable(),

  /**
   * Whether the font may be offered to customers at all.
   *
   * Distinct from the licence flags: a face can be perfectly licensed and still
   * withdrawn — it set badly at small sizes, or the brand moved on. §14.6's
   * `allowed_fonts` per area is the narrower control; this is the global one, so a
   * font can be pulled without editing every template that lists it.
   */
  active: model.boolean().default(true),
})
  .indexes([
    // The studio's font picker and the snapshot builder both resolve by family and
    // weight. Unique: two rows for one face are two answers about its licence, and
    // `flagProof` would take whichever came back first.
    { on: ['family', 'weight'], unique: true, where: 'deleted_at IS NULL' },

    // R5's audit read: "what are we exposed on?" — everything without a grant, and
    // everything whose term is running out. Not partial, because the interesting
    // rows are found by comparing the date against now, which an index cannot bake in.
    { on: ['licence_expires_at'] },

    // The picker's list: active fonts only.
    { on: ['active'], where: 'active = true AND deleted_at IS NULL' },
  ])
