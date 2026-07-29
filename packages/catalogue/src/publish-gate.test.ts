/**
 * §7.1 — the publish gate.
 *
 * The gate's job is to be un-negotiable during the week nobody has time for it,
 * so the tests are written from the failure modes rather than from the happy
 * path: the shot that is missing, the one that is the right ratio at the wrong
 * size, the one with empty alt text, and the bundle that would sell with no
 * availability behind it.
 *
 * Run: node --test --experimental-strip-types packages/catalogue/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  BLOCKER_CODES,
  MANDATORY_SHOTS,
  MIN_SHORT_EDGE_PX,
  evaluatePublishGate,
  type PublishBlocker,
} from './publish-gate.ts'
import { CatalogueDataError, SHOT_TYPES, type ProductShot } from './types.ts'

/** A gallery that satisfies §7.1 exactly: five shots, right ratios, 2000px floor. */
function compliantGallery(): ProductShot[] {
  return MANDATORY_SHOTS.map((required) => ({
    shot_type: required.shot_type,
    width_px: MIN_SHORT_EDGE_PX,
    height_px: required.aspect_ratio === '4:5' ? (MIN_SHORT_EDGE_PX / 4) * 5 : MIN_SHORT_EDGE_PX,
    alt_text: `A photograph for the ${required.shot_type} slot.`,
  }))
}

function codesOf(blockers: readonly PublishBlocker[]): string[] {
  return blockers.map((blocker) => blocker.code)
}

describe('§7.1 — no product goes live without the first five', () => {
  it('passes a gallery that satisfies every mandatory slot', () => {
    assert.deepEqual(evaluatePublishGate({ shots: compliantGallery() }), { ok: true })
  })

  it('names all five as missing when nothing has been uploaded', () => {
    const result = evaluatePublishGate({ shots: [] })

    assert.equal(result.ok, false)
    assert.equal(result.blockers.length, 5)
    assert.ok(result.blockers.every((blocker) => blocker.code === BLOCKER_CODES.SHOT_MISSING))
    assert.deepEqual(
      result.blockers.map((blocker) => blocker.shot_type),
      MANDATORY_SHOTS.map((required) => required.shot_type),
    )
  })

  it('blocks on each missing shot individually', () => {
    for (const omitted of MANDATORY_SHOTS) {
      const result = evaluatePublishGate({
        shots: compliantGallery().filter((shot) => shot.shot_type !== omitted.shot_type),
      })

      assert.equal(result.ok, false, `${omitted.shot_type} was omitted and the gate passed`)
      assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.SHOT_MISSING])
      assert.equal(result.blockers[0]?.shot_type, omitted.shot_type)
    }
  })

  it('does not accept the optional brand edit in place of a mandatory shot', () => {
    // §7.1's sixth row is "manual — the most brand-defining, the most work". It
    // is not one of the five, and a product with six beautiful brand edits and no
    // scale reference still cannot answer "how big is it".
    const shots = compliantGallery().filter(
      (shot) => shot.shot_type !== SHOT_TYPES.SCALE_REFERENCE,
    )
    shots.push({
      shot_type: SHOT_TYPES.BRAND_EDIT,
      width_px: 3000,
      height_px: 3750,
      alt_text: 'An editorial composition.',
    })

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.SHOT_MISSING])
  })

  it('reports every blocker at once rather than the first', () => {
    // A gate that reveals one problem per attempt turns a five-minute fix into
    // five round trips, and that is how it acquires an override.
    const shots = compliantGallery()
    shots[0] = { ...shots[0]!, width_px: 900, height_px: 1125, alt_text: '   ' }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers).sort(), [
      BLOCKER_CODES.ALT_TEXT_MISSING,
      BLOCKER_CODES.BELOW_MINIMUM_RESOLUTION,
    ])
  })
})

describe('§7.1 — ratio and resolution', () => {
  it('refuses a hero shot that is square rather than 4:5', () => {
    const shots = compliantGallery()
    shots[0] = { ...shots[0]!, width_px: 2400, height_px: 2400 }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.WRONG_ASPECT_RATIO])
    assert.match(result.blockers[0]!.problem, /4:5/)
  })

  it('refuses a clean-product shot that is 4:5 rather than square', () => {
    const shots = compliantGallery()
    const clean = shots.findIndex((shot) => shot.shot_type === SHOT_TYPES.CLEAN_PRODUCT)
    shots[clean] = { ...shots[clean]!, width_px: 2000, height_px: 2500 }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.WRONG_ASPECT_RATIO])
  })

  it('accepts any size at the correct ratio, above the floor', () => {
    // The rule is a ratio and a minimum, not a fixed size. A 4000px hero is fine.
    const shots = compliantGallery()
    shots[0] = { ...shots[0]!, width_px: 4000, height_px: 5000 }

    assert.deepEqual(evaluatePublishGate({ shots }), { ok: true })
  })

  it('applies the 2000px short-edge floor to all five, not only the hero', () => {
    // The deliberate reading documented on MIN_SHORT_EDGE_PX (OQ17). A 1200px
    // texture macro is precisely the shot where resolution is the point.
    for (const required of MANDATORY_SHOTS) {
      const shots = compliantGallery().map((shot) =>
        shot.shot_type === required.shot_type
          ? {
              ...shot,
              width_px: 1200,
              height_px: required.aspect_ratio === '4:5' ? 1500 : 1200,
            }
          : shot,
      )

      const result = evaluatePublishGate({ shots })
      assert.equal(result.ok, false, `${required.shot_type} passed below the floor`)
      assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.BELOW_MINIMUM_RESOLUTION])
    }
  })

  it('measures the floor against the short edge, not the long one', () => {
    // 1600×2000 is a correct 4:5, and its long edge clears 2000 — but the short
    // edge is 1600, which is what the PDP's fixed-ratio slot actually renders.
    const shots = compliantGallery()
    shots[0] = { ...shots[0]!, width_px: 1600, height_px: 2000 }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.BELOW_MINIMUM_RESOLUTION])
  })

  it('validates every image in a slot, not just the first', () => {
    const shots = compliantGallery()
    shots.push({ ...shots[0]!, width_px: 800, height_px: 1000 })

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.BELOW_MINIMUM_RESOLUTION])
  })

  it('treats a zero dimension as broken data rather than as a failed check', () => {
    const shots = compliantGallery()
    shots[0] = { ...shots[0]!, width_px: 0, height_px: 0 }

    assert.throws(() => evaluatePublishGate({ shots }), CatalogueDataError)
  })
})

describe('§33.1 — alt text is part of the gate', () => {
  it('blocks on empty alt text', () => {
    const shots = compliantGallery()
    shots[1] = { ...shots[1]!, alt_text: '' }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.ALT_TEXT_MISSING])
  })

  it('does not accept whitespace as alt text', () => {
    const shots = compliantGallery()
    shots[1] = { ...shots[1]!, alt_text: '\t \n' }

    const result = evaluatePublishGate({ shots })
    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.ALT_TEXT_MISSING])
  })
})

describe('§33.2 — every blocker states the problem and the remedy', () => {
  it('gives both, on every blocker the gate can produce', () => {
    const result = evaluatePublishGate({
      shots: [
        { shot_type: SHOT_TYPES.HERO_LIFESTYLE, width_px: 100, height_px: 100, alt_text: '' },
      ],
      is_bundle: true,
      bundle_component_count: 0,
      bundle_contains_hero: false,
    })

    assert.equal(result.ok, false)
    // Every code the gate defines should be reachable; this fixture triggers them all.
    assert.deepEqual(
      [...new Set(codesOf(result.blockers))].sort(),
      Object.values(BLOCKER_CODES).sort(),
    )
    for (const blocker of result.blockers) {
      assert.ok(blocker.problem.length > 0, `${blocker.code} has no problem statement`)
      assert.ok(blocker.remedy.length > 0, `${blocker.code} has no remedy`)
      assert.notEqual(blocker.problem, blocker.remedy)
    }
  })
})

describe('§21.3 / §11.2a — a bundle carries two extra conditions', () => {
  it('refuses a bundle with no components', () => {
    const result = evaluatePublishGate({
      shots: compliantGallery(),
      is_bundle: true,
      bundle_component_count: 0,
    })

    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.BUNDLE_WITHOUT_COMPONENTS])
  })

  it('refuses a bundle of supporting items with no hero in it', () => {
    const result = evaluatePublishGate({
      shots: compliantGallery(),
      is_bundle: true,
      bundle_component_count: 2,
      bundle_contains_hero: false,
    })

    assert.equal(result.ok, false)
    assert.deepEqual(codesOf(result.blockers), [BLOCKER_CODES.BUNDLE_WITHOUT_HERO])
  })

  it('passes a bundle that pairs the hero with a supporting item', () => {
    assert.deepEqual(
      evaluatePublishGate({
        shots: compliantGallery(),
        is_bundle: true,
        bundle_component_count: 2,
        bundle_contains_hero: true,
      }),
      { ok: true },
    )
  })

  it('does not impose the bundle conditions on an ordinary product', () => {
    assert.deepEqual(
      evaluatePublishGate({ shots: compliantGallery(), bundle_component_count: 0 }),
      { ok: true },
    )
  })

  it('stays silent about the hero when the caller has not resolved the components', () => {
    // Unknown is not the same as absent. A gate that fails on missing information
    // rather than on bad information is a gate people route around.
    assert.deepEqual(
      evaluatePublishGate({
        shots: compliantGallery(),
        is_bundle: true,
        bundle_component_count: 3,
      }),
      { ok: true },
    )
  })
})
