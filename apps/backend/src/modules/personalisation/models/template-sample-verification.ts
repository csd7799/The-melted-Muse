import { model } from '@medusajs/framework/utils'

/**
 * §5.2 — `template_sample_verification`. Roadmap **E5.11**, improvement **I6**,
 * gap **G13**.
 *
 * > "template_id, verified_by, verified_at, photo_url, notes. The system
 * >  representation of §32's 'test that matters most'."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY G13 CALLED THE ABSENCE OF THIS TABLE A GAP
 *
 * G13's finding, verbatim: *"Physical-sample gate has no system representation …
 * Otherwise it is a promise, not a gate."*
 *
 * A template is a set of numbers — millimetres, DPI, a colour profile, a font
 * allow-list — claiming to describe a physical object. Every number can be
 * individually correct and the combination still wrong: the safe margin that
 * looked generous is where the mug curves, the amber that separated beautifully
 * in FOGRA39 goes muddy on kraft, the 6mm text that cleared the embroidery check
 * stitches solid on a plush nap.
 *
 * None of that is discoverable on screen. It is discoverable by making one and
 * looking at it. Without this row that discovery still happens — it happens to a
 * customer.
 *
 * `personalisation_template.status` already carried `sample_pending` from E4.1;
 * this is the record that moves it, and `decideTemplatePublish` in
 * `@tmm/proofing` is the gate that reads it.
 *
 * THE COLUMN THAT MAKES THIS A GATE RATHER THAN A FORMALITY
 *
 * `spec_fingerprint`. Requiring *a* verification is trivially satisfiable and
 * worth roughly nothing: a template verified in March and edited in June has a
 * sample proving something it no longer is. So a verification is bound to the
 * specification it was produced against, and editing that specification voids it.
 *
 * That is the half of I6 that actually bites, and it is one text column.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/sample-gate.ts, §32, I6, G13
 */
export const TemplateSampleVerification = model.define('template_sample_verification', {
  id: model.id().primaryKey(),

  /** Same-module reference, so a real FK in the migration. */
  template_id: model.text(),

  /**
   * `printSpecFingerprint(spec)` — canonical JSON of the print specification and
   * every area's geometry, at the moment the sample was produced.
   *
   * Canonical, so it does not depend on the order the areas were loaded in; and
   * computed by the same `canonicalise` the design snapshot uses, so "the geometry
   * changed" means the same thing in both places.
   */
  spec_fingerprint: model.text(),

  /** The person who held the object. Never a system actor. */
  verified_by: model.text(),

  verified_at: model.dateTime(),

  /**
   * A photograph of the physical sample. **Required, not nullable.**
   *
   * §32's test is that somebody produced one and looked at it. A row with no
   * photograph is a row somebody could have written from their desk, which is
   * precisely the state this gate exists to distinguish itself from.
   */
  photo_url: model.text(),

  /**
   * Whether the sample was acceptable.
   *
   * A failed verification is a **row, not an absence**. Two reasons: the next
   * person to try does not repeat the attempt that failed, and §34 gets to see how
   * many templates needed two goes — which is the honest measure of how good the
   * numbers are before anything is printed for a customer.
   */
  passed: model.boolean(),

  /** What the sample showed. On a failure this is the finding, and it is what gets fixed. */
  notes: model.text().nullable(),
})
  .indexes([
    // THE GATE'S READ: "every verification for this template, most recent first".
    // `decideTemplatePublish` filters by fingerprint in memory rather than in SQL
    // because it also needs to distinguish "no sample" from "a sample for a
    // different specification" — two different messages for two different jobs.
    { on: ['template_id', 'verified_at'] },

    // "Is this exact specification proven?" — the fast path when nothing changed.
    { on: ['template_id', 'spec_fingerprint'] },

    // §34: how many templates needed more than one attempt. Partial on failures,
    // which are the minority and the whole question.
    { on: ['verified_at'], where: 'passed = false AND deleted_at IS NULL' },
  ])
