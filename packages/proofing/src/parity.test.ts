/**
 * The Melted Muse — proofing ↔ its siblings
 *
 * `@tmm/proofing` names D3's artefact types, §37.3's round bound, §43.3's chase
 * count, §21.4's capabilities and the shape of a design — and deliberately
 * depends on none of the packages that own them (see `package.json`). That is
 * only safe while they agree, and **every way they can stop agreeing is silent**:
 *
 *   - a fourth artefact type is added to the constraint engine → this package
 *     never plans for it, and `CAPABILITY_OF_ARTEFACT` has no pool for it, so a
 *     product line quietly has no production path;
 *   - `MAX_PROOF_ROUNDS` changes in the machine → `planBatch` holds at a
 *     different round than §37.3 escalates at, so either the batch screen holds
 *     work that was fine or it sends the proof that needed a phone call;
 *   - `REQUIRED_CHASE_ATTEMPTS` changes → `buildChaseSchedule` books a number of
 *     chases the machine will not accept, and every non-responding order wedges
 *     in `proof_sent` until somebody notices by hand (C1);
 *   - a capability is added to the delivery promise → capacity is consumed
 *     against a pool the promise engine never reads, so the date on the PDP
 *     stops being the date the workshop can keep (§21.4);
 *   - a field is added to `Design` or `PersonalisationArea` → the snapshot
 *     silently stops being a complete copy, which is the one thing it exists to
 *     be (§28.2).
 *
 * This file fails on all five. It is the only place in the package that reaches
 * outside it, and it does so from source by relative path, so the dependency is
 * a test-time one — the same posture `@tmm/operations` takes.
 *
 * Run:
 *   node --test --experimental-strip-types packages/proofing/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Each sibling is imported at the **module that declares the name**, not at its
 * `index.ts` barrel. A barrel re-exports its whole package, so importing one
 * would drag every unrelated module of that package into this test's graph — and
 * a parity check that fails because a neighbouring file is mid-edit is a check
 * people learn to ignore.
 */
import { CAPABILITIES as PROMISE_CAPABILITIES } from '../../delivery-promise/src/types.ts'
import {
  MAX_PROOF_ROUNDS as MACHINE_MAX_ROUNDS,
  REQUIRED_CHASE_ATTEMPTS as MACHINE_REQUIRED_CHASES,
} from '../../order-lifecycle/src/context.ts'
import {
  ARTEFACT_TYPES as CORE_ARTEFACT_TYPES,
  TEMPLATE_STATUSES as CORE_TEMPLATE_STATUSES,
  type AreaValue as CoreAreaValue,
  type Design as CoreDesign,
  type PersonalisationArea as CoreArea,
  type PersonalisationTemplate as CoreTemplate,
} from '../../personalisation-core/src/types.ts'
import { CAPABILITY_OF_ARTEFACT } from './capacity.ts'
import { ARTEFACT_FORMATS } from './artefact.ts'
import { CHASE_SCHEDULE_HOURS } from './non-response.ts'
import { REQUIRED_OUTPUT_SPACE } from './print-spec.ts'
import {
  ALL_ARTEFACT_TYPES,
  ALL_CAPABILITIES,
  ARTEFACT_TYPES,
  MAX_PROOF_ROUNDS,
  REQUIRED_CHASE_ATTEMPTS,
  TEMPLATE_STATUSES,
  type AreaValue,
  type ArtefactType,
  type Design,
  type PersonalisationArea,
  type PersonalisationTemplate,
} from './types.ts'

describe('D3 — the artefact types match the constraint engine', () => {
  it('has the same set, in the same shape', () => {
    assert.deepEqual(ARTEFACT_TYPES, CORE_ARTEFACT_TYPES)
  })

  it('gives every artefact type a capacity pool', () => {
    // A type with no pool consumes no capacity, so the delivery promise never
    // constrains it and the workshop is over-booked without a single warning.
    for (const type of ALL_ARTEFACT_TYPES) {
      assert.ok(
        type in CAPABILITY_OF_ARTEFACT,
        `\`${type}\` has no capacity pool — §21.4's gating would not apply to it.`,
      )
    }
  })

  it('gives every artefact type at least one file format', () => {
    for (const type of ALL_ARTEFACT_TYPES) {
      assert.ok((ARTEFACT_FORMATS[type]?.length ?? 0) > 0, `\`${type}\` has no permitted format.`)
    }
  })

  it('gives every artefact type a required output colour space', () => {
    for (const type of ALL_ARTEFACT_TYPES) {
      assert.ok(type in REQUIRED_OUTPUT_SPACE, `\`${type}\` has no output colour space.`)
    }
  })
})

describe('E5.11 — the template statuses match', () => {
  it('has the same set', () => {
    assert.deepEqual(TEMPLATE_STATUSES, CORE_TEMPLATE_STATUSES)
  })
})

describe('§37.3 and §43.3 — the bounds match the machine that enforces them', () => {
  it('bounds proof rounds at the same number', () => {
    assert.equal(
      MAX_PROOF_ROUNDS,
      MACHINE_MAX_ROUNDS,
      'The batch screen would hold at a different round than the machine escalates at.',
    )
  })

  it('requires the same number of chases', () => {
    assert.equal(
      REQUIRED_CHASE_ATTEMPTS,
      MACHINE_REQUIRED_CHASES,
      'The scheduler and the guard would disagree, and a non-responding order would wedge in ' +
        '`proof_sent` with nothing retrying it.',
    )
  })

  it('books exactly as many chases as the guard requires', () => {
    assert.equal(CHASE_SCHEDULE_HOURS.length, MACHINE_REQUIRED_CHASES)
  })
})

describe('§21.4 — the capacity pools match the delivery promise', () => {
  it('has the same three capabilities', () => {
    // This package writes the rows @tmm/delivery-promise reads. A capability
    // here that is not there is capacity consumed against a pool no date is
    // computed from.
    assert.deepEqual([...ALL_CAPABILITIES].sort(), [...Object.values(PROMISE_CAPABILITIES)].sort())
  })
})

describe('§28.2 — the snapshot sees the whole design', () => {
  /**
   * Type-level assertions, checked by `tsc` rather than at runtime.
   *
   * Assignability is asserted in **both directions** on purpose. One direction
   * catches a field being added to the constraint engine that the snapshot then
   * silently omits; the other catches this package inventing a field the engine
   * does not have, which would make the snapshot un-fillable from real data.
   *
   * They are `const` declarations rather than bare type aliases because
   * `erasableSyntaxOnly` is on and an unused alias is stripped — an assertion
   * that vanishes at compile time is not an assertion.
   */
  const _areaOut: CoreArea = null as unknown as PersonalisationArea
  const _areaIn: PersonalisationArea = null as unknown as CoreArea
  const _valueOut: CoreAreaValue = null as unknown as AreaValue
  const _valueIn: AreaValue = null as unknown as CoreAreaValue
  const _designOut: CoreDesign = null as unknown as Design
  const _designIn: Design = null as unknown as CoreDesign
  const _templateOut: CoreTemplate = null as unknown as PersonalisationTemplate
  const _templateIn: PersonalisationTemplate = null as unknown as CoreTemplate

  it('mirrors the constraint engine\'s types in both directions', () => {
    // The compiler has already made the point above; this asserts the file ran.
    assert.equal(
      [_areaOut, _areaIn, _valueOut, _valueIn, _designOut, _designIn, _templateOut, _templateIn]
        .length,
      8,
    )
  })

  it('accepts a real template from the constraint engine at runtime', () => {
    const fromCore: CoreTemplate = {
      id: 'tpl_1',
      productId: 'prod_1',
      artefactType: CORE_ARTEFACT_TYPES.PRINT_RASTER,
      status: CORE_TEMPLATE_STATUSES.PUBLISHED,
      requiredDpi: 300,
      areas: [
        {
          id: 'a1',
          name: 'Name',
          type: 'text',
          priceDeltaMinor: 0,
          maxCharacters: 20,
          allowedCharset: 'latin_basic',
          allowedFonts: [],
          allowedColours: [],
        },
      ],
    }

    const asLocal: PersonalisationTemplate = fromCore
    const type: ArtefactType = asLocal.artefactType

    assert.equal(type, 'print_raster')
  })
})
