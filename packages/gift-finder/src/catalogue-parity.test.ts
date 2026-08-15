/**
 * The Melted Muse — gift finder ↔ catalogue ↔ search parity
 *
 * §13.2's finder asks four questions whose answers are §21.2 tags, and links its
 * results to §13.1's filtered search. Neither relationship is expressible as a
 * type, and both drift silently:
 *
 *   - **A finder option with no tag value** is a question that can only ever
 *     return nothing — the most expensive empty state in the store, because the
 *     customer answered three questions to reach it.
 *   - **A budget band whose ceiling is not a price-band boundary** makes the
 *     "see everything like this" link on the shortlist show a different set of
 *     products than the shortlist did. Nobody notices, because both pages look
 *     entirely reasonable on their own.
 *
 * This file fails on either. It is the only place in the package that imports
 * `@tmm/catalogue` or `@tmm/search`, and it does so from source by relative
 * path, exactly as `packages/rbac/src/lifecycle-parity.test.ts` does: the
 * dependency is a test-time one, so `package.json` stays at zero dependencies. A
 * gift finder that must load the catalogue rules to draw its first question is a
 * gift finder that cannot be a static page.
 *
 * Run:
 *   node --test --experimental-strip-types packages/gift-finder/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { TAG_VOCABULARY } from '../../catalogue/src/tags.ts'
import { PRICE_BANDS } from '../../search/src/facets.ts'
import { BUDGET_BANDS, STEP_DEFINITIONS, STEPS } from './steps.ts'

describe('every finder option is a §21.2 tag value', () => {
  for (const step of [STEPS.OCCASION, STEPS.RECIPIENT, STEPS.MOOD] as const) {
    it(`\`${step}\`: no option exists that no product can carry`, () => {
      const definition = STEP_DEFINITIONS.find((entry) => entry.step === step)
      assert.ok(definition !== undefined)

      const vocabulary: readonly string[] = TAG_VOCABULARY[step]

      for (const option of definition.options) {
        assert.ok(
          vocabulary.includes(option.value),
          `\`${option.value}\` is offered as a ${step} but is not in §21.2's vocabulary. ` +
            'Answering it can only ever return an empty shortlist.',
        )
      }
    })
  }
})

describe('every budget ceiling is also a price-band boundary', () => {
  it('so the "see everything like this" link shows what the shortlist showed', () => {
    const boundaries = new Set<number>([
      ...PRICE_BANDS.map((band) => band.min_minor),
      ...PRICE_BANDS.flatMap((band) => (band.max_minor === null ? [] : [band.max_minor])),
    ])

    for (const band of BUDGET_BANDS) {
      if (band.max_minor === null) continue
      assert.ok(
        boundaries.has(band.max_minor),
        `The \`${band.value}\` budget ends at ${String(band.max_minor)} paise, which is not a ` +
          '§13.1 price-band boundary. The shortlist and the search it links to would disagree.',
      )
    }
  })
})
