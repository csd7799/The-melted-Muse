/**
 * E5.11 — the template physical-sample gate (improvement **I6**, gap **G13**).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §32's "the test that matters most"
 *
 * A personalisation template is a set of numbers — millimetres, DPI, a colour
 * profile, a font allow-list — that together claim to describe a physical
 * object. Every one of those numbers can be individually correct and the
 * combination still wrong: the safe margin that looked generous is where the mug
 * curves, the amber that separated beautifully in FOGRA39 goes muddy on kraft,
 * the 6mm text that passed the embroidery check stitches solid on a plush nap.
 *
 * None of that is discoverable on screen. It is discoverable by producing one
 * and looking at it — which is what `template_sample_verification` is, and why
 * `personalisation_template.status` carries a `sample_pending` state between
 * `draft` and `published`.
 *
 * Without this gate the discovery still happens. It happens to a customer.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE SUBTLE HALF. Requiring *a* verification is the easy part and is worth
 * roughly nothing on its own: a template verified in March and edited in June is
 * a template whose sample proves the wrong thing. So a verification is bound to
 * the specification it was taken against, and editing that specification voids
 * it. That is `printSpecFingerprint` below, and it is where this gate actually
 * bites.
 *
 * @see I6, G13, §32, §28.2 `template_sample_verification`
 */

import { canonicalise } from './snapshot.ts'
import {
  ProofingDataError,
  TEMPLATE_STATUSES,
  type IsoInstant,
  type TemplateStatus,
} from './types.ts'

export { TEMPLATE_STATUSES } from './types.ts'
export type { TemplateStatus } from './types.ts'

/**
 * The specification a sample was produced against.
 *
 * Exactly the fields that change what comes off the machine — the same test
 * `snapshot.ts` applies, for the same reason. `base_image_id` is deliberately
 * absent: swapping the product photograph changes the preview and changes
 * nothing about the print, and voiding a verification over it would train people
 * to re-verify for reasons that do not matter, which is how a gate becomes a
 * formality.
 */
export interface VerifiablePrintSpec {
  readonly artefactType: string
  readonly printWidthMm: number
  readonly printHeightMm: number
  readonly requiredDpi: number
  readonly colourProfile: string
  readonly bleedMm: number
  readonly safeMarginMm: number
  /**
   * Area geometry, id → box in millimetres. Included because moving an area is
   * the single most common template edit and the single most likely to be wrong
   * on a curved or seamed surface.
   */
  readonly areaGeometry: Readonly<
    Record<
      string,
      {
        readonly xMm: number
        readonly yMm: number
        readonly widthMm: number
        readonly heightMm: number
        readonly rotationDeg: number
      }
    >
  >
}

/**
 * A stable fingerprint of the specification a sample proves.
 *
 * Canonical JSON, so the fingerprint does not depend on the order the areas were
 * loaded in — the same function the design snapshot uses, and reused rather than
 * re-derived so that "the geometry changed" means the same thing in both places.
 */
export function printSpecFingerprint(spec: VerifiablePrintSpec): string {
  return canonicalise(spec)
}

/** §28.2 — `template_sample_verification`. */
export interface SampleVerification {
  readonly templateId: string
  readonly verifiedBy: string
  readonly verifiedAt: IsoInstant
  /**
   * A photograph of the physical sample. **Required, not optional.** §32's test
   * is that somebody produced one and looked at it; a row with no photograph is
   * a row somebody could have written from their desk, which is the state this
   * gate exists to distinguish from.
   */
  readonly photoUrl: string
  readonly notes: string | null
  /**
   * Whether the sample was acceptable. A failed verification is a row, not an
   * absence — the point of recording it is that the next person to try does not
   * repeat the attempt that failed, and §34 gets to see how many templates
   * needed two goes.
   */
  readonly passed: boolean
  /** The fingerprint of the spec this sample was produced against. */
  readonly specFingerprint: string
}

/* ========================================================================== *
 * THE GATE
 * ========================================================================== */

export const PUBLISH_REFUSAL_CODES = {
  /** Nothing has ever been produced from this template. */
  NO_SAMPLE: 'template_no_sample_verification',
  /** A sample exists and it failed. */
  SAMPLE_FAILED: 'template_sample_failed',
  /** A sample passed, then the print specification changed under it. */
  SAMPLE_VOIDED_BY_EDIT: 'template_sample_voided_by_edit',
  /** Publishing from a state that does not lead there. */
  WRONG_STATUS: 'template_wrong_status',
  /** The template defines nothing to personalise. */
  NO_AREAS: 'template_no_areas',
} as const

export type PublishRefusalCode =
  (typeof PUBLISH_REFUSAL_CODES)[keyof typeof PUBLISH_REFUSAL_CODES]

export type PublishDecision =
  | { readonly ok: true; readonly verification: SampleVerification }
  | { readonly ok: false; readonly code: PublishRefusalCode; readonly message: string }

/**
 * May this template be published?
 *
 * The verification returned on success is the one that authorised it — worth
 * carrying rather than discarding, because the publish audit row should name the
 * sample it relied on. "Published on the strength of the sample verified by
 * Priya on the 14th" is a sentence somebody can check; "published" is not.
 *
 * `retired → published` is refused deliberately. Un-retiring looks harmless and
 * is not: §14.3 keeps retired templates readable forever so that orders placed
 * against them still render, and a retired template is retired because something
 * about it was wrong. Bringing it back is a new template with the corrected
 * numbers and a fresh sample, which is exactly the work retiring it deferred.
 */
export function decideTemplatePublish(input: {
  readonly status: TemplateStatus
  readonly areaCount: number
  readonly spec: VerifiablePrintSpec
  readonly verifications: readonly SampleVerification[]
}): PublishDecision {
  if (input.status === TEMPLATE_STATUSES.PUBLISHED) {
    return {
      ok: false,
      code: PUBLISH_REFUSAL_CODES.WRONG_STATUS,
      message: 'This template is already published.',
    }
  }

  if (input.status === TEMPLATE_STATUSES.RETIRED) {
    return {
      ok: false,
      code: PUBLISH_REFUSAL_CODES.WRONG_STATUS,
      message:
        'A retired template cannot be re-published. It stays readable forever so that orders placed ' +
        'against it still render (§14.3), and it was retired because something about it was wrong. ' +
        'Copy it, fix the numbers, and take a fresh sample.',
    }
  }

  if (input.areaCount < 1) {
    return {
      ok: false,
      code: PUBLISH_REFUSAL_CODES.NO_AREAS,
      message:
        'A template with no personalisation areas offers the customer nothing to personalise. It ' +
        'would appear on the PDP as a studio entry point that opens onto an empty canvas.',
    }
  }

  const fingerprint = printSpecFingerprint(input.spec)
  const forThisSpec = input.verifications.filter(
    (verification) => verification.specFingerprint === fingerprint,
  )

  if (forThisSpec.length === 0) {
    const stale = input.verifications.some((verification) => verification.passed)

    return stale
      ? {
          ok: false,
          code: PUBLISH_REFUSAL_CODES.SAMPLE_VOIDED_BY_EDIT,
          message:
            'This template has a passed sample verification, but the print specification has changed ' +
            'since it was taken — so the sample proves something this template no longer is. ' +
            'Produce one against the current numbers. This is the half of I6 that actually bites: ' +
            'requiring *a* sample is easy to satisfy and worth very little.',
        }
      : {
          ok: false,
          code: PUBLISH_REFUSAL_CODES.NO_SAMPLE,
          message:
            'No physical sample has been verified for this template. §32 calls that "the test that ' +
            'matters most" — every number here can be individually right and the object still wrong, ' +
            'and the only way to find out is to make one and look at it.',
        }
  }

  // Most recent first, so a template that failed and was then fixed publishes.
  const ordered = [...forThisSpec].sort((a, b) => (a.verifiedAt < b.verifiedAt ? 1 : -1))
  const latest = ordered[0]

  if (latest === undefined) {
    throw new ProofingDataError('A non-empty verification list produced no latest entry.')
  }

  if (!latest.passed) {
    return {
      ok: false,
      code: PUBLISH_REFUSAL_CODES.SAMPLE_FAILED,
      message:
        `The most recent sample for this specification failed on ${latest.verifiedAt}` +
        `${latest.notes === null ? '' : `: ${latest.notes}`}. Fix what it found and verify again — ` +
        'a failed sample is a finding, not a formality to re-run.',
    }
  }

  return { ok: true, verification: latest }
}

/**
 * The status a template moves to when a sample is requested.
 *
 * Trivial, and here rather than inlined because `sample_pending` is the state
 * that makes the gate visible. A template sitting in `draft` looks like
 * unfinished work; the same template in `sample_pending` is a question waiting
 * on somebody with a kiln, and the difference is whether anyone chases it.
 */
export function statusOnSampleRequested(current: TemplateStatus): TemplateStatus {
  if (current !== TEMPLATE_STATUSES.DRAFT && current !== TEMPLATE_STATUSES.SAMPLE_PENDING) {
    throw new ProofingDataError(
      `A sample can only be requested for a draft template; this one is \`${current}\`.`,
    )
  }
  return TEMPLATE_STATUSES.SAMPLE_PENDING
}

/**
 * Does an edit to the print specification void the existing verifications?
 *
 * Called by the template editor *before* saving, so the person editing is told
 * "this will send the template back for a new sample" while they can still
 * decide not to — rather than discovering it when publish refuses.
 */
export function editVoidsSample(input: {
  readonly before: VerifiablePrintSpec
  readonly after: VerifiablePrintSpec
  readonly verifications: readonly SampleVerification[]
}): boolean {
  const beforePrint = printSpecFingerprint(input.before)
  const afterPrint = printSpecFingerprint(input.after)

  if (beforePrint === afterPrint) return false

  return input.verifications.some(
    (verification) => verification.passed && verification.specFingerprint === beforePrint,
  )
}
