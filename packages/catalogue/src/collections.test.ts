/**
 * §11.2 — automatic collections, and §11.3 — the sort within them.
 *
 * These rules decide what a customer sees on eleven of the site's most-visited
 * pages, and they fail silently: a wrong boundary does not throw, it just quietly
 * omits a product for sixty days. So the tests are almost entirely boundaries.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  LAUNCH_COLLECTIONS,
  defaultCollectionSort,
  evaluateCollectionRule,
  membersOf,
  rankBestsellers,
  type CollectionRule,
} from './collections.ts'
import {
  CatalogueDataError,
  TAG_DIMENSIONS,
  type CatalogueProduct,
  type TagDimension,
} from './types.ts'
import { TAG_VOCABULARY, assertKnownTag, isKnownTag } from './tags.ts'

const TODAY = '2026-07-29'

function product(overrides: Partial<CatalogueProduct> = {}): CatalogueProduct {
  return {
    id: 'prod_base',
    price_minor: 75_000,
    in_stock: true,
    personalisable: false,
    is_bundle: false,
    is_hero: false,
    published_at: '2026-01-01',
    tags: [],
    units_sold_in_window: 0,
    ...overrides,
  }
}

describe('§11.2 — price bands', () => {
  const under500: CollectionRule = {
    type: 'price_band',
    max_price_minor: 50_000,
    requires_in_stock: true,
  }

  it('includes a product priced exactly at the band', () => {
    // "price ≤ 500" is inclusive. ₹500.00 exactly belongs in "Gifts under ₹500",
    // and a customer who searched that phrase would say so.
    assert.equal(evaluateCollectionRule(under500, product({ price_minor: 50_000 }), TODAY), true)
  })

  it('excludes a product one paisa over', () => {
    assert.equal(evaluateCollectionRule(under500, product({ price_minor: 50_001 }), TODAY), false)
  })

  it('excludes an out-of-stock product, because §11.2 puts that in the rule', () => {
    // A page called "Gifts under ₹500" whose first row is sold out teaches the
    // customer the site is unreliable.
    assert.equal(
      evaluateCollectionRule(under500, product({ price_minor: 40_000, in_stock: false }), TODAY),
      false,
    )
  })

  it('reads the lowest variant price, so a range straddling the band still qualifies', () => {
    // CatalogueProduct.price_minor is documented as the lowest variant price.
    // A candle from ₹450 belongs in "under ₹500" even if its large jar is ₹900.
    assert.equal(evaluateCollectionRule(under500, product({ price_minor: 45_000 }), TODAY), true)
  })
})

describe('§11.2 — new arrivals', () => {
  const rule: CollectionRule = { type: 'new_arrivals', within_days: 60 }

  it('includes a product published today', () => {
    assert.equal(evaluateCollectionRule(rule, product({ published_at: TODAY }), TODAY), true)
  })

  it('includes a product published exactly 60 days ago', () => {
    assert.equal(
      evaluateCollectionRule(rule, product({ published_at: '2026-05-30' }), TODAY),
      true,
    )
  })

  it('excludes a product published 61 days ago', () => {
    assert.equal(
      evaluateCollectionRule(rule, product({ published_at: '2026-05-29' }), TODAY),
      false,
    )
  })

  it('excludes a product that has never been published', () => {
    // Never published is unfinished, not new.
    assert.equal(evaluateCollectionRule(rule, product({ published_at: null }), TODAY), false)
  })

  it('excludes a product scheduled to publish in the future without throwing', () => {
    // §11.2 builds seasonal collections "8–10 weeks ahead". A future publish date
    // is normal preparation, not corrupt data.
    assert.equal(
      evaluateCollectionRule(rule, product({ published_at: '2026-09-01' }), TODAY),
      false,
    )
  })

  it('computes the window in UTC, so the answer does not depend on the machine', () => {
    // The same call, evaluated either side of a date line, must agree. Parsing at
    // local midnight is how a collection gains a product in Mumbai and loses it
    // in Virginia.
    const boundary = product({ published_at: '2026-05-30' })
    assert.equal(evaluateCollectionRule(rule, boundary, '2026-07-29'), true)
    assert.equal(evaluateCollectionRule(rule, boundary, '2026-07-30'), false)
  })

  it('rejects a malformed date rather than silently excluding the product', () => {
    assert.throws(
      () => evaluateCollectionRule(rule, product({ published_at: '29-07-2026' }), TODAY),
      CatalogueDataError,
    )
  })
})

describe('§11.2 — attribute and tag rules', () => {
  it('selects personalisable products', () => {
    const rule: CollectionRule = { type: 'attribute', attribute: 'personalisable' }
    assert.equal(evaluateCollectionRule(rule, product({ personalisable: true }), TODAY), true)
    assert.equal(evaluateCollectionRule(rule, product({ personalisable: false }), TODAY), false)
  })

  it('selects bundles', () => {
    const rule: CollectionRule = { type: 'attribute', attribute: 'bundle' }
    assert.equal(evaluateCollectionRule(rule, product({ is_bundle: true }), TODAY), true)
    assert.equal(evaluateCollectionRule(rule, product({ is_bundle: false }), TODAY), false)
  })

  it('matches a tag in the right dimension', () => {
    const rule: CollectionRule = {
      type: 'tag',
      dimension: TAG_DIMENSIONS.OCCASION,
      values: ['birthday'],
    }
    assert.equal(
      evaluateCollectionRule(
        rule,
        product({ tags: [{ dimension: TAG_DIMENSIONS.OCCASION, value: 'birthday' }] }),
        TODAY,
      ),
      true,
    )
  })

  it('does not match the same value in a different dimension', () => {
    // The dimension is half the tag. `attribute = bundle` and a hypothetical
    // `occasion = bundle` are not the same statement, and a value-only match
    // would quietly merge two facets.
    const rule: CollectionRule = {
      type: 'tag',
      dimension: TAG_DIMENSIONS.ATTRIBUTE,
      values: ['bundle'],
    }
    assert.equal(
      evaluateCollectionRule(
        rule,
        product({ tags: [{ dimension: TAG_DIMENSIONS.OCCASION, value: 'bundle' }] }),
        TODAY,
      ),
      false,
    )
  })

  it('matches ANY of a value list, which is what "Gifts for parents" needs', () => {
    const rule: CollectionRule = {
      type: 'tag',
      dimension: TAG_DIMENSIONS.RECIPIENT,
      values: ['mother', 'father'],
    }
    assert.equal(
      evaluateCollectionRule(
        rule,
        product({ tags: [{ dimension: TAG_DIMENSIONS.RECIPIENT, value: 'father' }] }),
        TODAY,
      ),
      true,
    )
  })
})

describe('§11.2 / §11.2a — bestsellers', () => {
  const rule = { type: 'bestsellers', window_days: 30, limit: 3 } as const

  it('refuses to be evaluated as a per-product predicate', () => {
    // Returning false would produce an empty Bestsellers page and no explanation.
    assert.throws(() => evaluateCollectionRule(rule, product(), TODAY), CatalogueDataError)
  })

  it('ranks by units sold in the window', () => {
    const ranked = rankBestsellers(rule, [
      product({ id: 'a', units_sold_in_window: 5 }),
      product({ id: 'b', units_sold_in_window: 40 }),
      product({ id: 'c', units_sold_in_window: 12 }),
    ])

    assert.deepEqual(
      ranked.map((entry) => entry.id),
      ['b', 'c', 'a'],
    )
  })

  it('pins the hero first regardless of the week’s data (§11.2a)', () => {
    const ranked = rankBestsellers(rule, [
      product({ id: 'tshirt', units_sold_in_window: 400 }),
      product({ id: 'hero-candle', units_sold_in_window: 9, is_hero: true }),
      product({ id: 'teddy', units_sold_in_window: 60 }),
    ])

    assert.equal(ranked[0]?.id, 'hero-candle')
  })

  it('excludes out-of-stock products entirely rather than demoting them', () => {
    // A bestseller list is a recommendation; recommending something unbuyable is
    // worse than a shorter list. Contrast with defaultCollectionSort below.
    const ranked = rankBestsellers(rule, [
      product({ id: 'sold-out', units_sold_in_window: 900, in_stock: false }),
      product({ id: 'available', units_sold_in_window: 4 }),
    ])

    assert.deepEqual(
      ranked.map((entry) => entry.id),
      ['available'],
    )
  })

  it('honours the limit', () => {
    const many = Array.from({ length: 10 }, (_, index) =>
      product({ id: `p${index}`, units_sold_in_window: index }),
    )
    assert.equal(rankBestsellers(rule, many).length, 3)
  })

  it('is stable when two products tie', () => {
    // Two products swapping places on every render make the grid flicker and any
    // screenshot-based QA useless.
    const tied = [
      product({ id: 'b', units_sold_in_window: 7 }),
      product({ id: 'a', units_sold_in_window: 7 }),
    ]
    assert.deepEqual(
      rankBestsellers(rule, tied).map((entry) => entry.id),
      ['a', 'b'],
    )
  })

  it('refuses a limit of zero', () => {
    assert.throws(
      () => rankBestsellers({ type: 'bestsellers', window_days: 30, limit: 0 }, [product()]),
      CatalogueDataError,
    )
  })

  it('is reachable through membersOf, which dispatches to the ranking', () => {
    const members = membersOf(rule, [product({ id: 'x', units_sold_in_window: 1 })], TODAY)
    assert.deepEqual(
      members.map((entry) => entry.id),
      ['x'],
    )
  })
})

describe('§11.3 — the default sort', () => {
  it('pushes out-of-stock items to the end rather than hiding them', () => {
    // "Pushed, not hidden" is the load-bearing word: a hidden product loses its
    // search authority and its back-in-stock capture (§21.4).
    const sorted = defaultCollectionSort([
      product({ id: 'gone', units_sold_in_window: 100, in_stock: false }),
      product({ id: 'here', units_sold_in_window: 1 }),
    ])

    assert.deepEqual(
      sorted.map((entry) => entry.id),
      ['here', 'gone'],
    )
  })

  it('leads with the hero among in-stock products', () => {
    const sorted = defaultCollectionSort([
      product({ id: 'popular', units_sold_in_window: 500 }),
      product({ id: 'hero', units_sold_in_window: 3, is_hero: true }),
    ])

    assert.equal(sorted[0]?.id, 'hero')
  })

  it('does not promote an out-of-stock hero above an available product', () => {
    // Availability outranks the pin. A sold-out hero at the top of every grid is
    // the one arrangement worse than not pinning it at all.
    const sorted = defaultCollectionSort([
      product({ id: 'available', units_sold_in_window: 0 }),
      product({ id: 'hero', units_sold_in_window: 900, is_hero: true, in_stock: false }),
    ])

    assert.deepEqual(
      sorted.map((entry) => entry.id),
      ['available', 'hero'],
    )
  })

  it('does not mutate its input', () => {
    const input = [product({ id: 'b' }), product({ id: 'a', is_hero: true })]
    const snapshot = input.map((entry) => entry.id)
    defaultCollectionSort(input)
    assert.deepEqual(
      input.map((entry) => entry.id),
      snapshot,
    )
  })
})

describe('§11.2 — the launch set as shipped', () => {
  it('has unique slugs, which §9.3 makes permanent', () => {
    const slugs = LAUNCH_COLLECTIONS.map((collection) => collection.slug)
    assert.equal(new Set(slugs).size, slugs.length)
  })

  it('carries every Phase 1 automatic collection §11.2 names', () => {
    const phaseOne = LAUNCH_COLLECTIONS.filter((collection) => collection.phase === 1).map(
      (collection) => collection.slug,
    )

    assert.deepEqual(phaseOne.sort(), [
      'anniversary-gifts',
      'bestsellers',
      'birthday-gifts',
      'gift-bundles',
      'gifts-under-1000',
      'gifts-under-2000',
      'gifts-under-500',
      'new-arrivals',
      'personalised-gifts',
    ])
  })

  it('states every price band in paise, never rupees', () => {
    // The ERD's cross-cutting money rule. A band of `500` here would put every
    // product priced above ₹5 outside "Gifts under ₹500".
    for (const collection of LAUNCH_COLLECTIONS) {
      if (collection.rule.type !== 'price_band') continue
      assert.equal(collection.rule.max_price_minor % 100, 0)
      assert.ok(collection.rule.max_price_minor >= 50_000)
    }
  })

  it('only references tag values that exist in §21.2 vocabulary', () => {
    // A collection whose rule names a tag nobody can apply is a permanently
    // empty page, and it fails silently.
    for (const collection of LAUNCH_COLLECTIONS) {
      if (collection.rule.type !== 'tag') continue
      for (const value of collection.rule.values) {
        assert.ok(
          isKnownTag({ dimension: collection.rule.dimension, value }),
          `${collection.slug} references unknown tag ${collection.rule.dimension}=${value}`,
        )
      }
    }
  })
})

describe('§21.2 — the tag vocabulary is closed', () => {
  it('accepts every value the specification prints', () => {
    for (const [dimension, values] of Object.entries(TAG_VOCABULARY)) {
      for (const value of values) {
        assertKnownTag({ dimension: dimension as TagDimension, value })
      }
    }
  })

  it('rejects a near-miss rather than storing it', () => {
    // "Birthday", "birthday" and "bday" within a month is exactly what a closed
    // vocabulary prevents.
    assert.throws(
      () => assertKnownTag({ dimension: TAG_DIMENSIONS.OCCASION, value: 'Birthday' }),
      CatalogueDataError,
    )
    assert.throws(
      () => assertKnownTag({ dimension: TAG_DIMENSIONS.OCCASION, value: 'bday' }),
      CatalogueDataError,
    )
  })

  it('rejects a dimension outside §21.2 four', () => {
    assert.throws(
      () => assertKnownTag({ dimension: 'colour' as TagDimension, value: 'blue' }),
      CatalogueDataError,
    )
  })

  it('names the permitted values in the error, so the fix is in the message', () => {
    assert.throws(
      () => assertKnownTag({ dimension: TAG_DIMENSIONS.RECIPIENT, value: 'boss' }),
      /partner, mother, father/,
    )
  })
})
