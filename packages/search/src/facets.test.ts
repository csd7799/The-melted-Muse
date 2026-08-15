import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ALL_FACETS,
  PRICE_BANDS,
  hasNarrowingFacets,
  meilisearchFilter,
  parseFacetSelection,
  priceBandFor,
} from './facets.ts'
import { SearchInputError } from './types.ts'

describe('priceBandFor — exclusive upper bounds, so the counts add up', () => {
  it('files ₹500 exactly in the second band, not both', () => {
    assert.equal(priceBandFor(49_900), 'under-500')
    assert.equal(priceBandFor(50_000), '500-1000')
  })

  it('covers every band boundary', () => {
    assert.equal(priceBandFor(0), 'under-500')
    assert.equal(priceBandFor(99_999), '500-1000')
    assert.equal(priceBandFor(100_000), '1000-2000')
    assert.equal(priceBandFor(199_999), '1000-2000')
    assert.equal(priceBandFor(200_000), '2000-5000')
    assert.equal(priceBandFor(499_999), '2000-5000')
    assert.equal(priceBandFor(500_000), 'over-5000')
    assert.equal(priceBandFor(9_999_900), 'over-5000')
  })

  it('bands are contiguous with no gap and no overlap', () => {
    for (let index = 1; index < PRICE_BANDS.length; index += 1) {
      const previous = PRICE_BANDS[index - 1]
      const current = PRICE_BANDS[index]
      assert.ok(previous !== undefined && current !== undefined)
      assert.equal(previous.max_minor, current.min_minor)
    }
  })

  it('refuses a decimal — that is the 100× major-unit bug arriving at the indexer', () => {
    assert.throws(
      () => priceBandFor(1499.5),
      (error: unknown) => error instanceof SearchInputError && /paise/.test(error.message),
    )
  })

  it('refuses a negative price rather than filing it under "Under ₹500"', () => {
    assert.throws(() => priceBandFor(-1), SearchInputError)
  })
})

describe('parseFacetSelection — an ignored filter is worse than a refused one', () => {
  it('accepts a comma-separated list and lower-cases it', () => {
    assert.deepEqual(parseFacetSelection({ occasion: 'Birthday,Anniversary' }), {
      occasion: ['birthday', 'anniversary'],
    })
  })

  it('accepts a repeated parameter as an array', () => {
    assert.deepEqual(parseFacetSelection({ recipient: ['mother', 'father'] }), {
      recipient: ['mother', 'father'],
    })
  })

  it('refuses an unknown facet name rather than silently widening the result set', () => {
    assert.throws(
      () => parseFacetSelection({ colour_family: 'red' }),
      (error: unknown) => error instanceof SearchInputError && /is not a facet/.test(error.message),
    )
  })

  it('refuses a value carrying filter syntax', () => {
    assert.throws(
      () => parseFacetSelection({ occasion: 'birthday" OR in_stock = "true' }),
      SearchInputError,
    )
  })

  it('drops empty values rather than filtering on an empty string', () => {
    assert.deepEqual(parseFacetSelection({ occasion: 'birthday,,' }), { occasion: ['birthday'] })
    assert.deepEqual(parseFacetSelection({ occasion: '' }), {})
  })

  it('keeps spaces, because a variant option value has them', () => {
    assert.deepEqual(parseFacetSelection({ size: '50 ml,extra large' }), {
      size: ['50 ml', 'extra large'],
    })
  })
})

describe('meilisearchFilter — AND across facets, OR within one', () => {
  it('ORs the values of a single facet', () => {
    const filter = meilisearchFilter({ occasion: ['birthday', 'anniversary'] })
    assert.equal(filter, '(occasion = "birthday" OR occasion = "anniversary")')
  })

  it('ANDs across facets — the second click narrows, it does not widen', () => {
    const filter = meilisearchFilter({ occasion: ['birthday'], price_band: ['under-500'] })
    assert.equal(filter, 'occasion = "birthday" AND price_band = "under-500"')
  })

  it('emits booleans unquoted, because a quoted "true" matches nothing', () => {
    assert.equal(meilisearchFilter({ personalisable: ['true'] }), 'personalisable = true')
  })

  it('refuses a non-boolean value on a boolean facet', () => {
    assert.throws(() => meilisearchFilter({ in_stock: ['yes'] }), SearchInputError)
  })

  it('is order-stable, so the expression can be part of a cache key', () => {
    const a = meilisearchFilter({ price_band: ['under-500'], occasion: ['birthday'] })
    const b = meilisearchFilter({ occasion: ['birthday'], price_band: ['under-500'] })
    assert.equal(a, b)
  })

  it('refuses an unvalidated value that reached it directly', () => {
    assert.throws(
      () => meilisearchFilter({ occasion: ['birthday" OR 1 = 1'] }),
      (error: unknown) =>
        error instanceof SearchInputError && /parseFacetSelection/.test(error.message),
    )
  })

  it('is empty for an empty selection', () => {
    assert.equal(meilisearchFilter({}), '')
  })
})

describe('hasNarrowingFacets — the first rung of the recovery ladder', () => {
  it('is false for no selection and for an empty value list', () => {
    assert.equal(hasNarrowingFacets({}), false)
    assert.equal(hasNarrowingFacets({ occasion: [] }), false)
  })

  it('is true as soon as one facet carries a value', () => {
    assert.equal(hasNarrowingFacets({ occasion: ['birthday'] }), true)
  })
})

describe('the facet vocabulary is closed', () => {
  it('names §13.1’s facets and nothing else', () => {
    assert.deepEqual([...ALL_FACETS].sort(), [
      'category',
      'colour',
      'in_stock',
      'mood',
      'occasion',
      'personalisable',
      'price_band',
      'recipient',
      'scent_family',
      'size',
    ])
  })
})
