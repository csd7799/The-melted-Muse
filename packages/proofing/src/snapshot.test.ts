/**
 * E5.1 — the design snapshot.
 *
 * The property under test throughout is the one §28.2 states: **editing a
 * template must never rewrite history.** So the suite is mostly about what the
 * snapshot refuses to reference and what it notices afterwards.
 *
 * Run:
 *   node --test --experimental-strip-types packages/proofing/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { asset, design, printSpec, snapshotInput, template } from './fixtures.test-support.ts'
import {
  canonicalise,
  contentHash,
  hashableContent,
  snapshotDrift,
  takeSnapshot,
} from './snapshot.ts'
import { ProofingDataError } from './types.ts'

describe('takeSnapshot — it copies', () => {
  it('carries the print specification rather than the template id alone', () => {
    const snapshot = takeSnapshot(snapshotInput())

    assert.equal(snapshot.printSpec.artefactType, 'print_raster')
    assert.equal(snapshot.printSpec.requiredDpi, 300)
    assert.equal(snapshot.printSpec.colourProfile, 'FOGRA39')
    assert.equal(snapshot.printSpec.bleedMm, 3)
    assert.equal(snapshot.printSpec.safeMarginMm, 5)
  })

  it('carries whole area definitions, not ids', () => {
    const snapshot = takeSnapshot(snapshotInput())
    const [first] = snapshot.areas

    assert.equal(snapshot.areas.length, 2)
    assert.equal(first?.type, 'text')
    assert.equal(first?.type === 'text' ? first.maxCharacters : null, 20)
  })

  it('is not a live view of the template it was taken from', () => {
    // The whole mechanism in one assertion. A caller that keeps editing its own
    // template object must not be able to reach into a snapshot already taken.
    const areas = template.areas.map((area) => ({ ...area }))
    const mutable = { ...template, areas }
    const snapshot = takeSnapshot(snapshotInput({ template: mutable }))

    const editable = areas[0] as { maxCharacters: number }
    editable.maxCharacters = 999

    const frozen = snapshot.areas[0]
    assert.equal(frozen?.type === 'text' ? frozen.maxCharacters : null, 20)
  })

  it('records the template status at the time, so a later retirement is legible', () => {
    const retired = { ...template, status: 'retired' as const }
    assert.equal(takeSnapshot(snapshotInput({ template: retired })).templateStatus, 'retired')
  })
})

describe('takeSnapshot — it refuses rather than repairs', () => {
  it('refuses a design configured against a different template', () => {
    const stray = { ...design, templateId: 'tpl_other' }

    assert.throws(
      () => takeSnapshot(snapshotInput({ design: stray })),
      (error: unknown) =>
        error instanceof ProofingDataError && /tpl_other/.test((error as Error).message),
    )
  })

  it('refuses a value for an area the template does not define', () => {
    const extra = {
      ...design,
      values: {
        ...design.values,
        area_gone: { type: 'text' as const, text: 'x', font: 'Inter', colour: 'amber' },
      },
    }

    // Dropping the orphan would print a gift with a line silently missing —
    // which is exactly the outcome that is worse than a refusal.
    assert.throws(
      () => takeSnapshot(snapshotInput({ design: extra })),
      (error: unknown) =>
        error instanceof ProofingDataError && /area_gone/.test((error as Error).message),
    )
  })

  it('refuses to point at an asset it was not given a copy of', () => {
    assert.throws(
      () => takeSnapshot(snapshotInput({ assets: [] })),
      (error: unknown) =>
        error instanceof ProofingDataError && /ast_1/.test((error as Error).message),
    )
  })

  it('accepts a template with an area the design left empty', () => {
    // The reverse of the orphan case, and it is legal: an optional second line
    // nobody filled in is a template with more areas than values.
    const partial = {
      ...design,
      values: { area_name: design.values['area_name'] as never },
    }
    assert.doesNotThrow(() => takeSnapshot(snapshotInput({ design: partial })))
  })
})

describe('canonicalise', () => {
  it('does not depend on key insertion order', () => {
    assert.equal(canonicalise({ a: 1, b: 2 }), canonicalise({ b: 2, a: 1 }))
  })

  it('preserves array order, because area order is the tab order (§33.2)', () => {
    assert.notEqual(canonicalise([1, 2]), canonicalise([2, 1]))
  })

  it('drops undefined members rather than emitting them', () => {
    assert.equal(canonicalise({ a: 1, b: undefined }), '{"a":1}')
  })

  it('handles null, which typeof reports as an object', () => {
    assert.equal(canonicalise(null), 'null')
    assert.equal(canonicalise({ a: null }), '{"a":null}')
  })
})

describe('contentHash', () => {
  it('excludes takenAt, so a retry after a crash produces the same key', () => {
    const first = takeSnapshot(snapshotInput())
    const later = takeSnapshot(snapshotInput({ takenAt: '2026-11-02T09:01:00.000Z' }))

    assert.equal(contentHash(first), contentHash(later))
    assert.notEqual(first.takenAt, later.takenAt)
    assert.ok(!hashableContent(first).includes('takenAt'))
  })

  it('changes when the customer\'s text changes', () => {
    const original = takeSnapshot(snapshotInput())
    const edited = takeSnapshot(
      snapshotInput({
        design: {
          ...design,
          values: {
            ...design.values,
            area_name: { type: 'text', text: 'Ayesha', font: 'Cormorant', colour: 'espresso' },
          },
        },
      }),
    )

    assert.notEqual(contentHash(original), contentHash(edited))
  })

  it('changes when only the colour profile changes', () => {
    const original = takeSnapshot(snapshotInput())
    const uncoated = takeSnapshot(
      snapshotInput({ printSpec: { ...printSpec, colourProfile: 'FOGRA47' } }),
    )

    // Same artwork, different separation. A hash that missed this would let a
    // FOGRA47 order reuse a FOGRA39 file.
    assert.notEqual(contentHash(original), contentHash(uncoated))
  })

  it('is sixteen hex characters — 64 bits, not 32', () => {
    assert.match(contentHash(takeSnapshot(snapshotInput())), /^[0-9a-f]{16}$/)
  })

  it('distinguishes strings that differ only above the low byte', () => {
    // The reason the hash folds both bytes of each UTF-16 unit. 'A' is 0x0041
    // and 'ā' is 0x0101; a low-byte-only hash would fold 0x41 against 0x01 and
    // could collide Devanagari with Latin.
    const named = (text: string): string =>
      contentHash(
        takeSnapshot(
          snapshotInput({
            design: {
              ...design,
              values: {
                ...design.values,
                area_name: { type: 'text', text, font: 'Cormorant', colour: 'espresso' },
              },
            },
          }),
        ),
      )

    assert.notEqual(named('Aa'), named('Āa'))
    assert.notEqual(named('अनु'), named('अनू'))
  })
})

describe('snapshotDrift', () => {
  const snapshot = takeSnapshot(snapshotInput())

  it('reports nothing when the template has not moved', () => {
    assert.deepEqual(snapshotDrift(snapshot, { template, printSpec }), [])
  })

  it('names the print field that changed', () => {
    const drift = snapshotDrift(snapshot, {
      template,
      printSpec: { ...printSpec, safeMarginMm: 8 },
    })
    assert.deepEqual(drift, ['printSpec.safeMarginMm'])
  })

  it('names an area whose constraints were edited', () => {
    const edited = {
      ...template,
      areas: template.areas.map((area) =>
        area.id === 'area_name' && area.type === 'text' ? { ...area, maxCharacters: 12 } : area,
      ),
    }

    assert.deepEqual(snapshotDrift(snapshot, { template: edited, printSpec }), ['areas.area_name'])
  })

  it('distinguishes an area removed from one added', () => {
    const without = { ...template, areas: template.areas.filter((a) => a.id !== 'area_photo') }
    const drift = snapshotDrift(snapshot, { template: without, printSpec })

    assert.deepEqual(drift, ['areas.area_photo (removed from the template)'])
  })

  it('reports the DPI moving under a placed order', () => {
    // The case that makes an order print soft: the template was raised to 600
    // after this design was configured at 300.
    const raised = { ...template, requiredDpi: 600 }
    assert.deepEqual(snapshotDrift(snapshot, { template: raised, printSpec }), [
      'printSpec.requiredDpi',
    ])
  })
})

describe('the snapshot carries the original as well as the derivative', () => {
  it('keeps originalKey, because §43.5 says a remake never depends on a derived asset', () => {
    const snapshot = takeSnapshot(snapshotInput())
    assert.equal(snapshot.assets[0]?.originalKey, asset.originalKey)
    assert.equal(snapshot.assets[0]?.printMasterKey, asset.printMasterKey)
  })
})
