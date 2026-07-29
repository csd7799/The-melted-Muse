/**
 * §21.3 — bundles.
 *
 * The specification's own sentence is the acceptance criterion: "when a
 * component runs out the bundle is automatically marked unavailable — this must
 * be automatic, because it will not be caught manually during a festive rush."
 *
 * So the tests here are mostly about the moment stock crosses zero, and about
 * the ratio arithmetic that a per-bundle quantity of two makes non-obvious.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  bundleAsCatalogueProduct,
  bundleLeadTimeDays,
  bundleOmitsHero,
  deriveBundleAvailability,
} from './bundles.ts'
import { CatalogueDataError, type BundleComponent } from './types.ts'

function component(overrides: Partial<BundleComponent> = {}): BundleComponent {
  return {
    variant_id: 'var_candle_small',
    quantity_per_bundle: 1,
    available_quantity: 10,
    lead_time_days: 2,
    ...overrides,
  }
}

describe('§21.3 — availability is derived, never stored', () => {
  it('is in stock while every component is', () => {
    const availability = deriveBundleAvailability([
      component({ variant_id: 'candle', available_quantity: 8 }),
      component({ variant_id: 'teddy', available_quantity: 3 }),
    ])

    assert.equal(availability.in_stock, true)
    assert.equal(availability.max_purchasable, 3)
    assert.deepEqual(availability.limiting_variant_ids, ['teddy'])
  })

  it('goes unavailable the moment ONE component hits zero', () => {
    const availability = deriveBundleAvailability([
      component({ variant_id: 'candle', available_quantity: 500 }),
      component({ variant_id: 'teddy', available_quantity: 0 }),
    ])

    assert.equal(availability.in_stock, false)
    assert.equal(availability.max_purchasable, 0)
    assert.deepEqual(availability.limiting_variant_ids, ['teddy'])
  })

  it('names the limiting component, so the alert is actionable', () => {
    // "Diwali Set is unavailable" is not actionable; "the 12in blue teddy is
    // out" is what §21.4's low-stock alert needs to say.
    const availability = deriveBundleAvailability([
      component({ variant_id: 'candle', available_quantity: 40 }),
      component({ variant_id: 'teddy-12in-blue', available_quantity: 0 }),
      component({ variant_id: 'box', available_quantity: 0 }),
    ])

    assert.deepEqual(availability.limiting_variant_ids, ['teddy-12in-blue', 'box'])
  })

  it('divides by the per-bundle quantity, not by the component count', () => {
    // Four boxes and four candles make four one-candle bundles but only two
    // two-candle ones. Assuming one is how a two-candle gift set oversells.
    const availability = deriveBundleAvailability([
      component({ variant_id: 'candle', quantity_per_bundle: 2, available_quantity: 5 }),
      component({ variant_id: 'box', quantity_per_bundle: 1, available_quantity: 4 }),
    ])

    assert.equal(availability.max_purchasable, 2)
    assert.deepEqual(availability.limiting_variant_ids, ['candle'])
  })

  it('floors rather than rounds — a partial bundle is not a bundle', () => {
    const availability = deriveBundleAvailability([
      component({ quantity_per_bundle: 3, available_quantity: 8 }),
    ])

    assert.equal(availability.max_purchasable, 2)
  })

  it('refuses a bundle with no components rather than calling it in stock', () => {
    assert.throws(() => deriveBundleAvailability([]), CatalogueDataError)
  })

  it('treats negative available stock as a bug to find, not a number to floor', () => {
    // Negative available stock means the reservation path was bypassed. Clamping
    // it to zero here would hide the only evidence of that.
    assert.throws(
      () => deriveBundleAvailability([component({ available_quantity: -1 })]),
      CatalogueDataError,
    )
  })

  it('refuses a component that contributes nothing', () => {
    assert.throws(
      () => deriveBundleAvailability([component({ quantity_per_bundle: 0 })]),
      CatalogueDataError,
    )
  })
})

describe('§21.3 — a bundle inherits the LONGEST lead time', () => {
  it('takes the maximum, not the sum', () => {
    // "A bundle containing a personalised teddy ships on the teddy's schedule."
    assert.equal(
      bundleLeadTimeDays([
        component({ variant_id: 'candle', lead_time_days: 2 }),
        component({ variant_id: 'teddy', lead_time_days: 9 }),
        component({ variant_id: 'box', lead_time_days: 0 }),
      ]),
      9,
    )
  })

  it('lets the bundle its own assembly time participate in the maximum', () => {
    // The box is packed while the teddy is embroidered, not afterwards.
    assert.equal(bundleLeadTimeDays([component({ lead_time_days: 2 })], 4), 4)
    assert.equal(bundleLeadTimeDays([component({ lead_time_days: 6 })], 4), 6)
  })

  it('handles an all-in-stock bundle with no lead time at all', () => {
    assert.equal(bundleLeadTimeDays([component({ lead_time_days: 0 })]), 0)
  })

  it('refuses a bundle with no components', () => {
    assert.throws(() => bundleLeadTimeDays([]), CatalogueDataError)
  })
})

describe('§11.2a — a bundle must contain the hero', () => {
  it('flags a bundle of supporting items', () => {
    assert.equal(
      bundleOmitsHero([{ component_is_hero: false }, { component_is_hero: false }]),
      true,
    )
  })

  it('accepts a bundle that pairs the hero with a supporting item', () => {
    assert.equal(
      bundleOmitsHero([{ component_is_hero: true }, { component_is_hero: false }]),
      false,
    )
  })

  it('says nothing about an empty component list — that is the other blocker', () => {
    assert.equal(bundleOmitsHero([]), false)
  })
})

describe('a bundle appears in collections with derived availability', () => {
  it('drops out of a price band as soon as a component runs out', () => {
    const base = {
      id: 'bundle_diwali',
      price_minor: 149_900,
      personalisable: true,
      is_hero: false,
      published_at: '2026-06-01',
      tags: [],
      units_sold_in_window: 12,
    }

    const stocked = bundleAsCatalogueProduct(base, [
      component({ variant_id: 'candle', available_quantity: 4 }),
      component({ variant_id: 'teddy', available_quantity: 2 }),
    ])
    const depleted = bundleAsCatalogueProduct(base, [
      component({ variant_id: 'candle', available_quantity: 4 }),
      component({ variant_id: 'teddy', available_quantity: 0 }),
    ])

    assert.equal(stocked.in_stock, true)
    assert.equal(stocked.is_bundle, true)
    assert.equal(depleted.in_stock, false)
    assert.equal(depleted.is_bundle, true)
  })
})
