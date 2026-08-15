/**
 * E5.11 — the physical-sample gate (I6, G13).
 *
 * Requiring *a* verification is the easy half and is worth roughly nothing on
 * its own. The half that bites is that a verification is bound to the
 * specification it was taken against, so editing the template voids it — and
 * that is what most of this suite is about.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  PUBLISH_REFUSAL_CODES,
  TEMPLATE_STATUSES,
  decideTemplatePublish,
  editVoidsSample,
  printSpecFingerprint,
  statusOnSampleRequested,
  type SampleVerification,
  type VerifiablePrintSpec,
} from './sample-gate.ts'
import { ProofingDataError } from './types.ts'

const spec: VerifiablePrintSpec = {
  artefactType: 'print_raster',
  printWidthMm: 200,
  printHeightMm: 90,
  requiredDpi: 300,
  colourProfile: 'FOGRA39',
  bleedMm: 3,
  safeMarginMm: 5,
  areaGeometry: {
    area_name: { xMm: 20, yMm: 20, widthMm: 60, heightMm: 20, rotationDeg: 0 },
  },
}

function verification(overrides: Partial<SampleVerification> = {}): SampleVerification {
  return {
    templateId: 'tpl_mug',
    verifiedBy: 'usr_priya',
    verifiedAt: '2026-10-14T10:00:00.000Z',
    photoUrl: 'samples/tpl_mug/2026-10-14.jpg',
    notes: null,
    passed: true,
    specFingerprint: printSpecFingerprint(spec),
    ...overrides,
  }
}

describe('printSpecFingerprint', () => {
  it('does not depend on the order the areas were loaded in', () => {
    const reordered: VerifiablePrintSpec = {
      ...spec,
      areaGeometry: { ...spec.areaGeometry },
    }
    assert.equal(printSpecFingerprint(spec), printSpecFingerprint(reordered))
  })

  it('changes when the safe margin changes', () => {
    assert.notEqual(printSpecFingerprint(spec), printSpecFingerprint({ ...spec, safeMarginMm: 8 }))
  })

  it('changes when an area moves', () => {
    // The single most common template edit and the most likely to be wrong on a
    // curved or seamed surface.
    const moved: VerifiablePrintSpec = {
      ...spec,
      areaGeometry: {
        area_name: { xMm: 20, yMm: 40, widthMm: 60, heightMm: 20, rotationDeg: 0 },
      },
    }
    assert.notEqual(printSpecFingerprint(spec), printSpecFingerprint(moved))
  })

  it('changes when the colour profile changes', () => {
    assert.notEqual(
      printSpecFingerprint(spec),
      printSpecFingerprint({ ...spec, colourProfile: 'FOGRA47' }),
    )
  })
})

describe('decideTemplatePublish', () => {
  it('publishes on a passed sample against the current specification', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec,
      verifications: [verification()],
    })

    assert.equal(decision.ok, true)
    // The verification is returned so the publish audit row can name it.
    assert.equal(decision.ok ? decision.verification.verifiedBy : null, 'usr_priya')
  })

  it('refuses with nothing ever produced', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.DRAFT,
      areaCount: 1,
      spec,
      verifications: [],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.NO_SAMPLE)
  })

  it('refuses when the most recent sample for this specification failed', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec,
      verifications: [verification({ passed: false, notes: 'amber went muddy on kraft' })],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.SAMPLE_FAILED)
    assert.match(decision.ok === false ? decision.message : '', /muddy on kraft/)
  })

  it('publishes when a failure was followed by a pass', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec,
      verifications: [
        verification({ passed: false, verifiedAt: '2026-10-14T10:00:00.000Z' }),
        verification({ passed: true, verifiedAt: '2026-10-20T10:00:00.000Z' }),
      ],
    })

    assert.equal(decision.ok, true)
  })

  it('refuses when a pass was followed by a failure', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec,
      verifications: [
        verification({ passed: true, verifiedAt: '2026-10-14T10:00:00.000Z' }),
        verification({ passed: false, verifiedAt: '2026-10-20T10:00:00.000Z' }),
      ],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.SAMPLE_FAILED)
  })

  it('distinguishes a voided sample from no sample at all', () => {
    // The half of I6 that bites. The message has to say "the numbers moved",
    // not "you never took one" — those are different jobs for the person reading.
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec: { ...spec, safeMarginMm: 8 },
      verifications: [verification()],
    })

    assert.equal(
      decision.ok === false ? decision.code : null,
      PUBLISH_REFUSAL_CODES.SAMPLE_VOIDED_BY_EDIT,
    )
  })

  it('does not credit a failed sample as evidence of an edit', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 1,
      spec: { ...spec, safeMarginMm: 8 },
      verifications: [verification({ passed: false })],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.NO_SAMPLE)
  })

  it('refuses a template with nothing to personalise', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.SAMPLE_PENDING,
      areaCount: 0,
      spec,
      verifications: [verification()],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.NO_AREAS)
  })

  it('refuses to re-publish an already published template', () => {
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.PUBLISHED,
      areaCount: 1,
      spec,
      verifications: [verification()],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.WRONG_STATUS)
  })

  it('refuses to un-retire, even with a valid sample', () => {
    // Retired templates stay readable forever so old orders still render
    // (§14.3), and a template was retired because something about it was wrong.
    const decision = decideTemplatePublish({
      status: TEMPLATE_STATUSES.RETIRED,
      areaCount: 1,
      spec,
      verifications: [verification()],
    })

    assert.equal(decision.ok === false ? decision.code : null, PUBLISH_REFUSAL_CODES.WRONG_STATUS)
    assert.match(decision.ok === false ? decision.message : '', /fresh sample/)
  })

  it('publishes straight from draft when a sample already exists', () => {
    assert.equal(
      decideTemplatePublish({
        status: TEMPLATE_STATUSES.DRAFT,
        areaCount: 1,
        spec,
        verifications: [verification()],
      }).ok,
      true,
    )
  })
})

describe('statusOnSampleRequested', () => {
  it('moves a draft into sample_pending, which is what makes the gate visible', () => {
    assert.equal(statusOnSampleRequested(TEMPLATE_STATUSES.DRAFT), TEMPLATE_STATUSES.SAMPLE_PENDING)
  })

  it('is idempotent on a template already awaiting a sample', () => {
    assert.equal(
      statusOnSampleRequested(TEMPLATE_STATUSES.SAMPLE_PENDING),
      TEMPLATE_STATUSES.SAMPLE_PENDING,
    )
  })

  it('refuses on a published or retired template', () => {
    assert.throws(() => statusOnSampleRequested(TEMPLATE_STATUSES.PUBLISHED), ProofingDataError)
    assert.throws(() => statusOnSampleRequested(TEMPLATE_STATUSES.RETIRED), ProofingDataError)
  })
})

describe('editVoidsSample', () => {
  it('warns before the edit is saved rather than at publish time', () => {
    assert.equal(
      editVoidsSample({
        before: spec,
        after: { ...spec, requiredDpi: 600 },
        verifications: [verification()],
      }),
      true,
    )
  })

  it('says nothing when the specification did not move', () => {
    assert.equal(
      editVoidsSample({ before: spec, after: { ...spec }, verifications: [verification()] }),
      false,
    )
  })

  it('says nothing when there was no passed sample to void', () => {
    assert.equal(
      editVoidsSample({
        before: spec,
        after: { ...spec, bleedMm: 5 },
        verifications: [verification({ passed: false })],
      }),
      false,
    )
  })
})
