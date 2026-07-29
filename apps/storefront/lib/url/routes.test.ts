/**
 * §9.3 — URL structure.
 *
 * "URLs are permanent contracts with Google." A test suite is cheap; a redirect
 * map maintained forever is not. The most important assertion in this file is
 * the one about the category segment: it is the rule that looks wrong and is
 * right, so it is the one most likely to be "fixed" by someone who has not read
 * §9.3.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  RouteError,
  canonicalUrl,
  categoryPath,
  collectionPath,
  isValidSlug,
  journalPath,
  occasionPath,
  productCrumbs,
  productPath,
  recipientPath,
  slugify,
} from './routes.ts'

describe('§9.3 — the patterns', () => {
  it('builds a product URL with no category in it', () => {
    // THE RULE THAT COSTS MONEY IF BROKEN. §9.3: "Product URLs never include the
    // category, so a product can be re-categorised without breaking its link."
    assert.equal(productPath('vanilla-rose-soy-candle'), '/products/vanilla-rose-soy-candle')
    assert.doesNotMatch(productPath('vanilla-rose-soy-candle'), /candles/)
  })

  it('builds the remaining §9.3 patterns', () => {
    assert.equal(categoryPath('candles'), '/candles')
    assert.equal(categoryPath('candles', 'soy-candles'), '/candles/soy-candles')
    assert.equal(collectionPath('diwali-gifting'), '/collections/diwali-gifting')
    assert.equal(occasionPath('anniversary'), '/gifts/anniversary')
    assert.equal(recipientPath('her'), '/gifts/for/her')
    assert.equal(
      journalPath('how-long-do-soy-candles-burn'),
      '/journal/how-long-do-soy-candles-burn',
    )
  })
})

describe('§9.3 — lowercase, hyphenated, no IDs, no dates, no extensions', () => {
  it('accepts a well-formed slug', () => {
    assert.equal(isValidSlug('vanilla-rose-soy-candle'), true)
    assert.equal(isValidSlug('teddy-12in'), true)
  })

  it('rejects uppercase', () => {
    assert.equal(isValidSlug('Vanilla-Rose'), false)
    assert.throws(() => productPath('Vanilla-Rose'), RouteError)
  })

  it('rejects a file extension', () => {
    assert.equal(isValidSlug('candle.html'), false)
  })

  it('rejects underscores and spaces', () => {
    assert.equal(isValidSlug('vanilla_rose'), false)
    assert.equal(isValidSlug('vanilla rose'), false)
  })

  it('rejects leading, trailing and doubled hyphens', () => {
    assert.equal(isValidSlug('-candle'), false)
    assert.equal(isValidSlug('candle-'), false)
    assert.equal(isValidSlug('vanilla--rose'), false)
  })

  it('rejects a path separator, which is also a traversal', () => {
    assert.equal(isValidSlug('../admin'), false)
    assert.equal(isValidSlug('candles/vanilla'), false)
    assert.throws(() => productPath('../../etc/passwd'), RouteError)
  })

  it('rejects an empty slug', () => {
    assert.equal(isValidSlug(''), false)
  })
})

describe('slugify is for suggestions, not for deriving an existing URL', () => {
  it('lowercases and hyphenates', () => {
    assert.equal(slugify('Vanilla Rose Soy Candle'), 'vanilla-rose-soy-candle')
  })

  it('strips accents rather than the letters under them', () => {
    assert.equal(slugify('Café Noir'), 'cafe-noir')
  })

  it('collapses punctuation and trims the edges', () => {
    assert.equal(slugify('  Diwali — Gift Set (2026)!  '), 'diwali-gift-set-2026')
  })

  it('always produces something isValidSlug accepts', () => {
    for (const title of ['Vanilla & Rose', 'Teddy 12"', 'Gift Set #1', 'a---b']) {
      assert.equal(isValidSlug(slugify(title)), true, `${title} produced an invalid slug`)
    }
  })

  it('refuses to invent a slug for a title with nothing usable', () => {
    // §9.3 forbids IDs in slugs, so there is no safe fallback to generate — a
    // fallback here would be the ID rule broken by the function meant to uphold it.
    assert.throws(() => slugify('日本語'), RouteError)
    assert.throws(() => slugify('!!!'), RouteError)
  })
})

describe('§24 — canonical URLs', () => {
  it('drops query parameters, so a filtered view canonicalises to its base page', () => {
    assert.equal(
      canonicalUrl('https://themeltedmuse.com', '/candles?scent=floral&size=large'),
      'https://themeltedmuse.com/candles',
    )
  })

  it('never emits a trailing slash, matching trailingSlash: false', () => {
    assert.equal(canonicalUrl('https://themeltedmuse.com', '/candles/'), 'https://themeltedmuse.com/candles')
    assert.equal(canonicalUrl('https://themeltedmuse.com/', '/'), 'https://themeltedmuse.com')
  })

  it('tolerates a trailing slash on the origin', () => {
    assert.equal(
      canonicalUrl('https://themeltedmuse.com/', '/products/x'),
      'https://themeltedmuse.com/products/x',
    )
  })
})

describe('§25.2 — the crumb trail', () => {
  it('shows the category even though the URL does not contain it', () => {
    // These are different things. The customer needs to know where they are and
    // Google needs the hierarchy; neither requires it in the address (§9.3).
    assert.deepEqual(
      productCrumbs({
        categoryName: 'Candles',
        categorySlug: 'candles',
        productName: 'Vanilla Rose',
        productSlug: 'vanilla-rose',
      }),
      [
        { name: 'Home', path: '/' },
        { name: 'Candles', path: '/candles' },
        { name: 'Vanilla Rose', path: '/products/vanilla-rose' },
      ],
    )
  })

  it('omits the category rather than inventing one', () => {
    assert.deepEqual(
      productCrumbs({ productName: 'Vanilla Rose', productSlug: 'vanilla-rose' }),
      [
        { name: 'Home', path: '/' },
        { name: 'Vanilla Rose', path: '/products/vanilla-rose' },
      ],
    )
  })
})
