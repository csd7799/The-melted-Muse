import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  TEMPLATE_STATUSES,
  decideTemplatePublish,
  statusOnSampleRequested,
} from '@tmm/proofing'
import { CAPABILITIES } from '@tmm/rbac'

import { requireCapability } from '../../../../../lib/admin-guard'
import { fingerprintOf, toVerifiableSpec } from '../../../../../lib/template-spec'
import { COMPLIANCE_MODULE } from '../../../../../modules/compliance'
import { PERSONALISATION_MODULE } from '../../../../../modules/personalisation'
import type ComplianceModuleService from '../../../../../modules/compliance/service'
import type PersonalisationModuleService from '../../../../../modules/personalisation/service'

/**
 * `GET  /admin/templates/:id/sample-verification` — can this template publish yet?
 * `POST /admin/templates/:id/sample-verification` — record a physical sample.
 *
 * Roadmap **E5.11**, improvement **I6**, gap **G13**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROUTE THAT MAKES THE GATE PASSABLE
 *
 * `Migration20260808130000` added a trigger that refuses to move a template to
 * `published` without a **passed** verification whose fingerprint matches the
 * template's current print specification. That is §5.2's invariant enforced at
 * the layer nothing routes around — and on its own it would make every template
 * permanently unpublishable, because nothing could create the row it looks for.
 *
 * This is that row's only writer. It is deliberately not part of the template
 * editor: §32 calls the physical sample "the test that matters most", and a field
 * on the edit form is a field that gets filled in from a desk. A separate,
 * capability-gated, audited act is what distinguishes "somebody made one and
 * looked at it" from "somebody ticked a box".
 *
 * WHAT THE ROUTE CANNOT LET THE CALLER DECIDE
 *
 * **The fingerprint.** It is computed here from the template's own columns and its
 * areas — never accepted from the body. A caller-supplied fingerprint would let a
 * verification claim to prove a specification it was never produced against,
 * which is the entire gate defeated by one field.
 *
 * **The template id in the body.** There isn't one; it comes from the path.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `PUBLISH_TEMPLATE` rather than `EDIT_PRODUCT`: §8 grants publishing separately
 * because it is the act that puts something in front of a customer, and §21.5's
 * worked example is precisely that staff may maintain a product without deciding
 * it is ready.
 *
 * @see packages/proofing/src/sample-gate.ts, §32, I6, G13
 */

type VerificationBody = {
  passed?: unknown
  photo_url?: unknown
  notes?: unknown
}

/* ========================================================================== *
 * GET — the gate's current answer, with the reason
 * ========================================================================== */

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.PUBLISH_TEMPLATE)
  if (actor === null) return

  const templateId = requireTemplateId(req)
  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  const { template, areas, fingerprint, verifications } = await loadGateInputs(
    personalisation,
    templateId,
  )

  const decision = decideTemplatePublish({
    status: template.status as typeof TEMPLATE_STATUSES.DRAFT,
    areaCount: areas.length,
    // The same rows the fingerprint above was built from, so the decision and the
    // fingerprint reported alongside it cannot describe different templates.
    spec: toVerifiableSpec(template, areas),
    verifications,
  })

  res.status(200).json({
    template_id: templateId,
    status: template.status,
    /** The specification the next sample must be produced against. */
    spec_fingerprint: fingerprint,
    publishable: decision.ok,
    ...(decision.ok
      ? {
          // Named, so the publish audit row can say *which* sample authorised it.
          // "Published on the strength of the sample verified by Priya on the
          // 14th" is a sentence somebody can check; "published" is not.
          authorised_by: {
            verified_by: decision.verification.verifiedBy,
            verified_at: decision.verification.verifiedAt,
            photo_url: decision.verification.photoUrl,
          },
        }
      : { code: decision.code, message: decision.message }),
    verifications: verifications.map((verification) => ({
      verified_by: verification.verifiedBy,
      verified_at: verification.verifiedAt,
      passed: verification.passed,
      photo_url: verification.photoUrl,
      notes: verification.notes,
      /** False once the template has been edited since — this is the half that bites. */
      still_valid: verification.specFingerprint === fingerprint,
    })),
  })
}

/* ========================================================================== *
 * POST — record one
 * ========================================================================== */

export async function POST(
  req: AuthenticatedMedusaRequest<VerificationBody>,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.PUBLISH_TEMPLATE)
  if (actor === null) return

  const templateId = requireTemplateId(req)
  const { passed, photo_url: photoUrl, notes } = req.body ?? {}

  if (typeof passed !== 'boolean') {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`passed` is required and must be a boolean. A verification with no verdict is a row that ' +
        'records somebody looked and not what they concluded.',
    )
  }

  /* The photograph is required and it is the point.
   *
   * §32's test is that somebody produced one and looked at it. A row with no
   * photograph is a row that could have been written from a desk, and that is the
   * state this gate exists to distinguish itself from. The database agrees —
   * `template_sample_photo_present` — so this is the readable half of a rule that
   * is enforced twice.                                                          */
  if (typeof photoUrl !== 'string' || photoUrl.trim().length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`photo_url` is required. §32 calls the physical sample "the test that matters most", and a ' +
        'verification with no photograph of the object is indistinguishable from a ticked box.',
    )
  }

  if (notes !== undefined && typeof notes !== 'string') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`notes` must be a string.')
  }

  // A failure with no finding is a failure nobody can act on, and the next attempt
  // repeats it. Also a CHECK; this is the sentence.
  if (!passed && (typeof notes !== 'string' || notes.trim().length === 0)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      'A failed sample needs `notes` saying what it showed. Without them the next attempt repeats ' +
        'the one that failed, and §34 learns nothing from a template that needed three goes.',
    )
  }

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const { template, fingerprint } = await loadGateInputs(personalisation, templateId)

  if (template.status === TEMPLATE_STATUSES.RETIRED) {
    res.status(409).json({
      code: 'template_wrong_status',
      message:
        'This template is retired. It stays readable forever so that orders placed against it still ' +
        'render (§14.3), and it was retired because something about it was wrong — so a fresh sample ' +
        'proves nothing about it. Copy it, fix the numbers, and verify the copy.',
      request_id: req.requestId,
    })
    return
  }

  const now = new Date()

  await personalisation.createTemplateSampleVerifications([
    {
      template_id: templateId,
      // Computed, never accepted. See the header.
      spec_fingerprint: fingerprint,
      verified_by: actor.id,
      verified_at: now,
      photo_url: photoUrl.trim(),
      passed,
      notes: typeof notes === 'string' && notes.trim().length > 0 ? notes.trim() : null,
    },
  ])

  /* A passed sample moves a draft into `sample_pending`, not into `published`.
   *
   * Publishing stays a separate, deliberate act — the sample answers "does this
   * template produce the right object", and whether the product is otherwise ready
   * to sell is a different question with its own gate (§7.1's five shots). Rolling
   * them together would mean a photograph of a mug silently putting a product on
   * the site.                                                                    */
  const nextStatus =
    passed && template.status === TEMPLATE_STATUSES.DRAFT
      ? statusOnSampleRequested(TEMPLATE_STATUSES.DRAFT)
      : null

  if (nextStatus !== null) {
    await personalisation.updatePersonalisationTemplates({ id: templateId, status: nextStatus })
  }

  await compliance.recordTransition({
    audit: {
      actor_id: actor.id,
      actor_role: actor.role,
      action: passed ? 'template_sample_verified' : 'template_sample_failed',
      entity_type: 'personalisation_template',
      entity_id: templateId,
      before: { status: template.status },
      after: {
        status: nextStatus ?? template.status,
        passed,
        spec_fingerprint: fingerprint,
        photo_url: photoUrl.trim(),
      },
      ip: ipOf(req),
      occurred_at: now,
      ...(typeof notes === 'string' && notes.trim().length > 0 ? { reason: notes.trim() } : {}),
    },
    effects: [],
  })

  res.status(201).json({
    template_id: templateId,
    status: nextStatus ?? template.status,
    passed,
    spec_fingerprint: fingerprint,
    message: passed
      ? 'Recorded. This sample is bound to the template\'s current print specification — editing the ' +
        'geometry, DPI, bleed, safe margin or colour profile will void it and require a fresh one.'
      : 'Recorded as a failure, with the finding. A failed sample is kept rather than discarded so ' +
        'the next attempt does not repeat it.',
    request_id: req.requestId,
  })
}

/* ========================================================================== */

function requireTemplateId(req: AuthenticatedMedusaRequest): string {
  const id = req.params['id']
  if (id === undefined || id.length === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'A template id is required.')
  }
  return id
}

function ipOf(req: AuthenticatedMedusaRequest): string | null {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string') return forwarded.split(',')[0]?.trim() ?? null
  return req.socket.remoteAddress ?? null
}

async function loadRows(personalisation: PersonalisationModuleService, templateId: string) {
  const [template] = await personalisation.listPersonalisationTemplates({ id: templateId })

  if (template === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Personalisation template \`${templateId}\` does not exist.`,
    )
  }

  const areas = await personalisation.listPersonalisationAreas({ template_id: templateId })

  return { template, areas }
}

/**
 * Everything the gate reads, in one place.
 *
 * The fingerprint is computed from the same rows the trigger will recompute from,
 * through the shared builder in `lib/template-spec.ts` — so the answer this route
 * gives and the answer the database gives are derived the same way. That they are
 * derived by two *implementations* is OQ43.
 */
async function loadGateInputs(
  personalisation: PersonalisationModuleService,
  templateId: string,
) {
  const { template, areas } = await loadRows(personalisation, templateId)
  const fingerprint = fingerprintOf(template, areas)

  const rows = await personalisation.listTemplateSampleVerifications({ template_id: templateId })

  return {
    template,
    areas,
    fingerprint,
    verifications: rows.map((row) => ({
      templateId: row.template_id,
      verifiedBy: row.verified_by,
      verifiedAt: row.verified_at.toISOString(),
      photoUrl: row.photo_url,
      notes: row.notes,
      passed: row.passed,
      specFingerprint: row.spec_fingerprint,
    })),
  }
}
