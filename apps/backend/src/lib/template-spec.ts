import { printSpecFingerprint, type VerifiablePrintSpec } from '@tmm/proofing'

/**
 * A template's print specification, as I6's sample gate fingerprints it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ONE FUNCTION AND NOT AN INLINE OBJECT LITERAL AT TWO CALL SITES
 *
 * The gate compares fingerprints. `decideTemplatePublish` compares the
 * fingerprint of the template's *current* specification against the one stored on
 * each verification, and the whole value of that comparison is that a template
 * edited after its sample was taken stops being publishable (I6's half that
 * actually bites).
 *
 * Which means: **the route that records a verification and the route that
 * publishes must build the object identically.** A field present in one and
 * absent from the other produces two different strings for one template, and the
 * gate then refuses every publish with "the specification has changed" — for a
 * template nobody touched. That failure reads as a data problem and is a code
 * problem, which is the most expensive kind to chase.
 *
 * So there is one builder, and both routes call it.
 *
 * There is a **third** implementation, in SQL — `tmm_template_spec_fingerprint`
 * in `Migration20260808130000` — because the trigger cannot call TypeScript and a
 * gate enforced only in application code is a promise. That one is compared to
 * this one by nothing today, which is **OQ43** and is the reason this file's
 * shape is worth keeping obvious: any field added here has to be added there too.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `base_image_id` is deliberately absent, and so is `status`. Swapping the
 * product photograph changes the preview and changes nothing about the print;
 * voiding a verification over it would train people to re-verify for reasons that
 * do not matter, which is how a gate becomes a formality.
 *
 * @see packages/proofing/src/sample-gate.ts
 * @see apps/backend/src/modules/personalisation/migrations/Migration20260808130000.ts
 */

/** The template columns the fingerprint reads. Narrow on purpose — see the header. */
export interface TemplateSpecRow {
  readonly artefact_type: string
  readonly print_width_mm: number
  readonly print_height_mm: number
  readonly required_dpi: number
  readonly colour_profile: string
  readonly bleed_mm: number
  readonly safe_margin_mm: number
}

/** The area columns it reads. Geometry only — constraints do not change the print. */
export interface AreaGeometryRow {
  readonly id: string
  readonly x_mm: number
  readonly y_mm: number
  readonly width_mm: number
  readonly height_mm: number
  readonly rotation_deg: number
}

export function toVerifiableSpec(
  template: TemplateSpecRow,
  areas: readonly AreaGeometryRow[],
): VerifiablePrintSpec {
  return {
    artefactType: template.artefact_type,
    printWidthMm: template.print_width_mm,
    printHeightMm: template.print_height_mm,
    requiredDpi: template.required_dpi,
    colourProfile: template.colour_profile,
    bleedMm: template.bleed_mm,
    safeMarginMm: template.safe_margin_mm,
    areaGeometry: Object.fromEntries(
      areas.map((area) => [
        area.id,
        {
          xMm: area.x_mm,
          yMm: area.y_mm,
          widthMm: area.width_mm,
          heightMm: area.height_mm,
          rotationDeg: area.rotation_deg,
        },
      ]),
    ),
  }
}

/** The fingerprint itself, so callers never reach past this module for it. */
export function fingerprintOf(
  template: TemplateSpecRow,
  areas: readonly AreaGeometryRow[],
): string {
  return printSpecFingerprint(toVerifiableSpec(template, areas))
}