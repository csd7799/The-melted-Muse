/**
 * E5.3 — the production artefact abstraction (D3, G5).
 *
 * The load-bearing assertion in this file is the one that looks trivial:
 * planning an embroidery artefact must never produce a render job. That is the
 * whole of D3 — *no renderer can generate a stitch file* — and it is the gap
 * that left the teddy line with no production path at all.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ARTEFACT_FORMATS,
  ARTEFACT_REFUSAL_CODES,
  DIGITISING_STATUSES,
  DIGITISING_TRANSITIONS,
  ALL_DIGITISING_STATUSES,
  canMoveDigitising,
  decideArtefactWrite,
  isMachineGenerable,
  planArtefact,
  type PlanInput,
} from './artefact.ts'
import { ProofingDataError } from './types.ts'

function plan(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    artefactType: 'print_raster',
    colourProfile: 'FOGRA39',
    dpi: 300,
    sourceProofId: 'prf_1',
    digitisingDueAt: '2026-11-06T12:00:00.000Z',
    ...overrides,
  }
}

describe('the fork D3 exists to make unavoidable', () => {
  it('renders a raster', () => {
    const result = planArtefact(plan())

    assert.equal(result.kind, 'render')
    assert.equal(result.kind === 'render' ? result.format : null, 'tiff')
    assert.equal(result.kind === 'render' ? result.dpi : null, 300)
  })

  it('renders a vector', () => {
    const result = planArtefact(plan({ artefactType: 'print_vector' }))

    assert.equal(result.kind, 'render')
    assert.equal(result.kind === 'render' ? result.format : null, 'pdf')
  })

  it('opens a task for embroidery — never a render job', () => {
    const result = planArtefact(plan({ artefactType: 'embroidery_stitch' }))

    assert.equal(result.kind, 'digitising_task')
    assert.deepEqual(
      result.kind === 'digitising_task' ? result.acceptedFormats : null,
      ['dst', 'pes', 'exp'],
    )
  })

  it('binds the task to the proof it must be digitised from', () => {
    const result = planArtefact(plan({ artefactType: 'embroidery_stitch', sourceProofId: 'prf_9' }))

    // A stitch file digitised from anything other than the approved proof is a
    // stitch file of artwork nobody approved.
    assert.equal(result.kind === 'digitising_task' ? result.sourceProofId : null, 'prf_9')
  })

  it('agrees with isMachineGenerable', () => {
    for (const type of ['print_raster', 'print_vector', 'embroidery_stitch'] as const) {
      const expected = isMachineGenerable(type) ? 'render' : 'digitising_task'
      assert.equal(planArtefact(plan({ artefactType: type })).kind, expected)
    }
  })
})

describe('formats', () => {
  it('accepts an explicit format from the type\'s allow-list', () => {
    const result = planArtefact(plan({ format: 'png' }))
    assert.equal(result.kind === 'render' ? result.format : null, 'png')
  })

  it('refuses a format from another type rather than falling back', () => {
    // Silently handing back a PDF hides the caller's bug until a print house
    // rejects the file.
    assert.throws(() => planArtefact(plan({ format: 'pdf' })), ProofingDataError)
  })

  it('lists three embroidery formats, because the machine decides and we do not', () => {
    assert.equal(ARTEFACT_FORMATS.embroidery_stitch.length, 3)
  })

  it('refuses a render plan with a nonsensical DPI', () => {
    assert.throws(() => planArtefact(plan({ dpi: 0 })), ProofingDataError)
    assert.throws(() => planArtefact(plan({ dpi: 300.5 })), ProofingDataError)
  })

  it('does not require a DPI for a digitising task', () => {
    assert.doesNotThrow(() => planArtefact(plan({ artefactType: 'embroidery_stitch', dpi: 0 })))
  })
})

describe('the digitising task machine', () => {
  it('has an entry for every status, so a new one cannot be added silently', () => {
    for (const status of ALL_DIGITISING_STATUSES) {
      assert.ok(status in DIGITISING_TRANSITIONS, `${status} has no transition row`)
    }
  })

  it('walks the ordinary path', () => {
    assert.ok(canMoveDigitising(DIGITISING_STATUSES.UNASSIGNED, DIGITISING_STATUSES.AWAITING_SUPPLIER))
    assert.ok(canMoveDigitising(DIGITISING_STATUSES.AWAITING_SUPPLIER, DIGITISING_STATUSES.SUBMITTED))
    assert.ok(canMoveDigitising(DIGITISING_STATUSES.SUBMITTED, DIGITISING_STATUSES.ACCEPTED))
  })

  it('allows unlimited resubmission — this is a supplier, not a customer', () => {
    // Deliberately unbounded, unlike §37.3's three customer rounds. Capping a
    // supplier's attempts leaves an order with no production path.
    assert.ok(canMoveDigitising(DIGITISING_STATUSES.SUBMITTED, DIGITISING_STATUSES.REJECTED))
    assert.ok(canMoveDigitising(DIGITISING_STATUSES.REJECTED, DIGITISING_STATUSES.SUBMITTED))
  })

  it('makes accepted and abandoned terminal', () => {
    assert.deepEqual(DIGITISING_TRANSITIONS[DIGITISING_STATUSES.ACCEPTED], [])
    assert.deepEqual(DIGITISING_TRANSITIONS[DIGITISING_STATUSES.ABANDONED], [])
  })

  it('refuses to jump from unassigned straight to accepted', () => {
    assert.equal(
      canMoveDigitising(DIGITISING_STATUSES.UNASSIGNED, DIGITISING_STATUSES.ACCEPTED),
      false,
    )
  })

  it('lets any live status be abandoned when the order is cancelled underneath it', () => {
    for (const status of [
      DIGITISING_STATUSES.UNASSIGNED,
      DIGITISING_STATUSES.AWAITING_SUPPLIER,
      DIGITISING_STATUSES.SUBMITTED,
      DIGITISING_STATUSES.REJECTED,
    ]) {
      assert.ok(canMoveDigitising(status, DIGITISING_STATUSES.ABANDONED), status)
    }
  })
})

describe('decideArtefactWrite', () => {
  it('starts at version 1', () => {
    const decision = decideArtefactWrite({
      artefactType: 'print_raster',
      existing: [],
      productionStarted: false,
      origin: 'render',
    })

    assert.deepEqual(decision, { ok: true, version: 1 })
  })

  it('increments rather than overwriting, so the first attempt stays retrievable', () => {
    const decision = decideArtefactWrite({
      artefactType: 'print_raster',
      existing: [
        { version: 1, type: 'print_raster', storageKey: 'a' },
        { version: 2, type: 'print_raster', storageKey: 'b' },
      ],
      productionStarted: false,
      origin: 'render',
    })

    assert.deepEqual(decision, { ok: true, version: 3 })
  })

  it('refuses once production has locked the file', () => {
    const decision = decideArtefactWrite({
      artefactType: 'print_raster',
      existing: [{ version: 1, type: 'print_raster', storageKey: 'a' }],
      productionStarted: true,
      origin: 'render',
    })

    assert.equal(decision.ok, false)
    assert.equal(
      decision.ok === false ? decision.code : null,
      ARTEFACT_REFUSAL_CODES.LOCKED_BY_PRODUCTION,
    )
  })

  it('refuses an uploaded raster — an upload has no provable link to the approved proof', () => {
    const decision = decideArtefactWrite({
      artefactType: 'print_raster',
      existing: [],
      productionStarted: false,
      origin: 'upload',
    })

    assert.equal(decision.ok === false ? decision.code : null, ARTEFACT_REFUSAL_CODES.WRONG_ORIGIN)
  })

  it('refuses a rendered stitch file, which is D3 stated as a type error', () => {
    const decision = decideArtefactWrite({
      artefactType: 'embroidery_stitch',
      existing: [],
      productionStarted: false,
      origin: 'render',
    })

    assert.equal(decision.ok === false ? decision.code : null, ARTEFACT_REFUSAL_CODES.WRONG_ORIGIN)
  })

  it('accepts an uploaded stitch file', () => {
    assert.deepEqual(
      decideArtefactWrite({
        artefactType: 'embroidery_stitch',
        existing: [],
        productionStarted: false,
        origin: 'upload',
      }),
      { ok: true, version: 1 },
    )
  })

  it('refuses a line that is suddenly a different kind of thing', () => {
    const decision = decideArtefactWrite({
      artefactType: 'embroidery_stitch',
      existing: [{ version: 1, type: 'print_raster', storageKey: 'a' }],
      productionStarted: false,
      origin: 'upload',
    })

    assert.equal(decision.ok === false ? decision.code : null, ARTEFACT_REFUSAL_CODES.TYPE_MISMATCH)
  })

  it('reports the type mismatch before the production lock', () => {
    // Both are true here. The mismatch is the more useful message: "the template
    // changed under a placed order" is actionable; "locked" is not.
    const decision = decideArtefactWrite({
      artefactType: 'print_vector',
      existing: [{ version: 1, type: 'print_raster', storageKey: 'a' }],
      productionStarted: true,
      origin: 'render',
    })

    assert.equal(decision.ok === false ? decision.code : null, ARTEFACT_REFUSAL_CODES.TYPE_MISMATCH)
  })
})
