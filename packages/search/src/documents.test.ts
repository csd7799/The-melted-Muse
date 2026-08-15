import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  PRODUCT_INDEX_SETTINGS,
  requiresReindex,
  toProductDocument,
  type IndexableProduct,
} from './documents.ts'
import { SearchInputError } from './types.ts'

const AMBER_OUD: IndexableProduct = {
  id: 'prod_01',
  handle: 'amber-oud-soy-candle',
  title: 'Amber Oud Soy Candle',
  subtitle: 'Hand-poured, 200g',
  description: 'A warm, woody pour with amber and oud.',
  scent_notes: ['amber', 'oud', 'vanilla'],
  fragrance_family: 'woody',
  categories: ['candles'],
  tags: [
    { dimension: 'occasion', value: 'diwali' },
    { dimension: 'recipient', value: 'partner' },
    { dimension: 'mood', value: 'warm' },
    { dimension: 'attribute', value: 'personalisable' },
  ],
  option_values: [
    { option: 'Colour', value: 'Amber' },
    { option: 'Size', value: '200 g' },
    { option: 'Colour', value: 'Amber' },
  ],
  price_minor: 149_900,
  in_stock: true,
  personalisable: true,
  is_bundle: false,
  is_hero: true,
  rating_average: 4.7,
  rating_count: 23,
  published_at: '2026-07-01T00:00:00.000Z',
}

describe('toProductDocument', () => {
  const document = toProductDocument(AMBER_OUD)

  it('splits tags into one field per §21.2 dimension', () => {
    assert.deepEqual(document.occasion, ['diwali'])
    assert.deepEqual(document.recipient, ['partner'])
    assert.deepEqual(document.mood, ['warm'])
  })

  it('derives the price band at index time, so the facet can carry a count', () => {
    assert.equal(document.price_band, '1000-2000')
    assert.equal(document.price_minor, 149_900)
  })

  it('de-duplicates and lower-cases option values', () => {
    assert.deepEqual(document.colour, ['amber'])
    assert.deepEqual(document.size, ['200 g'])
  })

  it('carries the fragrance family, which is the term with search volume (§6.4a)', () => {
    assert.equal(document.fragrance_family, 'woody')
  })

  it('refuses to project an unpublished product — that is a catalogue leak', () => {
    assert.throws(
      () => toProductDocument({ ...AMBER_OUD, published_at: null }),
      (error: unknown) => error instanceof SearchInputError && /Unpublishing removes/.test(error.message),
    )
  })
})

describe('requiresReindex — the stock rule that keeps a festive week cheap', () => {
  it('does nothing when nothing the index stores has changed', () => {
    assert.equal(requiresReindex(AMBER_OUD, { ...AMBER_OUD }), 'none')
  })

  it('upserts a newly published product', () => {
    assert.equal(requiresReindex(null, AMBER_OUD), 'upsert')
    assert.equal(requiresReindex({ ...AMBER_OUD, published_at: null }, AMBER_OUD), 'upsert')
  })

  it('deletes on unpublish rather than updating a document that must not exist', () => {
    assert.equal(requiresReindex(AMBER_OUD, { ...AMBER_OUD, published_at: null }), 'delete')
    assert.equal(requiresReindex(AMBER_OUD, null), 'delete')
  })

  it('does nothing for a stock movement that does not cross zero', () => {
    // 40 units sold on a festive morning. `in_stock` is still true, so the
    // document is unchanged and the index is not written to forty times.
    assert.equal(requiresReindex(AMBER_OUD, { ...AMBER_OUD, in_stock: true }), 'none')
  })

  it('upserts when stock crosses zero in either direction', () => {
    assert.equal(requiresReindex(AMBER_OUD, { ...AMBER_OUD, in_stock: false }), 'upsert')
    assert.equal(
      requiresReindex({ ...AMBER_OUD, in_stock: false }, AMBER_OUD),
      'upsert',
    )
  })

  it('upserts on a price change, because price_minor is sortable', () => {
    assert.equal(requiresReindex(AMBER_OUD, { ...AMBER_OUD, price_minor: 159_900 }), 'upsert')
  })

  it('upserts on a tag edit', () => {
    assert.equal(
      requiresReindex(AMBER_OUD, {
        ...AMBER_OUD,
        tags: [...AMBER_OUD.tags, { dimension: 'occasion', value: 'birthday' }],
      }),
      'upsert',
    )
  })

  it('ignores tag reordering — the same tags in another order is the same document', () => {
    assert.equal(
      requiresReindex(AMBER_OUD, { ...AMBER_OUD, tags: [...AMBER_OUD.tags].reverse() }),
      'none',
    )
  })

  it('does nothing when a product that was never published stays unpublished', () => {
    const draft = { ...AMBER_OUD, published_at: null }
    assert.equal(requiresReindex(draft, draft), 'none')
  })
})

describe('PRODUCT_INDEX_SETTINGS — the ranking is the attribute order', () => {
  it('ranks the title above the description', () => {
    const attributes = PRODUCT_INDEX_SETTINGS.searchableAttributes
    assert.ok(attributes.indexOf('title') < attributes.indexOf('description'))
  })

  it('ranks fragrance_family above description, per §6.4a', () => {
    const attributes = PRODUCT_INDEX_SETTINGS.searchableAttributes
    assert.ok(attributes.indexOf('fragrance_family') < attributes.indexOf('description'))
  })

  it('never fuzzy-matches the handle, because a handle is a URL', () => {
    assert.deepEqual(PRODUCT_INDEX_SETTINGS.typoTolerance.disableOnAttributes, ['handle'])
  })

  it('sorts out-of-stock down rather than hiding it (§11.3)', () => {
    assert.equal(PRODUCT_INDEX_SETTINGS.rankingRules.at(-1), 'in_stock:desc')
  })

  it('does not stop "gift", the most-typed word on a gifting store', () => {
    assert.ok(!PRODUCT_INDEX_SETTINGS.stopWords.includes('gift'))
  })

  it('makes every facet filterable — an unfilterable facet is a rail that errors', () => {
    for (const facet of ['occasion', 'price_band', 'in_stock', 'personalisable']) {
      assert.ok(
        (PRODUCT_INDEX_SETTINGS.filterableAttributes as readonly string[]).includes(facet),
        `${facet} is not filterable`,
      )
    }
  })
})
