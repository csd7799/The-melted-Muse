import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CRAWL_DISALLOW,
  MAX_URLS_PER_SITEMAP,
  SITEMAP_SEGMENTS,
  paginateSegment,
  renderRobotsTxt,
  renderSitemap,
  renderSitemapIndex,
} from './sitemap.ts'
import { SeoInputError } from './types.ts'

describe('paginateSegment — the plain name survives while it can', () => {
  it('keeps one file, plainly named, for a catalogue that fits', () => {
    const segments = paginateSegment(SITEMAP_SEGMENTS.PRODUCTS, [
      { loc: 'https://themeltedmuse.in/products/amber-oud' },
    ])

    assert.equal(segments.length, 1)
    assert.equal(segments[0]?.name, 'products')
  })

  it('splits at the protocol ceiling and numbers the parts', () => {
    const urls = Array.from({ length: MAX_URLS_PER_SITEMAP + 5 }, (_, index) => ({
      loc: `https://themeltedmuse.in/products/p-${String(index)}`,
    }))

    const segments = paginateSegment(SITEMAP_SEGMENTS.PRODUCTS, urls)

    assert.equal(segments.length, 2)
    assert.equal(segments[0]?.name, 'products-1')
    assert.equal(segments[0]?.urls.length, MAX_URLS_PER_SITEMAP)
    assert.equal(segments[1]?.urls.length, 5)
  })
})

describe('renderSitemap', () => {
  it('omits lastmod rather than inventing one', () => {
    const xml = renderSitemap({
      name: 'products',
      urls: [{ loc: 'https://themeltedmuse.in/products/amber-oud' }],
    })

    assert.ok(!xml.includes('lastmod'))
  })

  it('emits lastmod when the caller genuinely knows it', () => {
    const xml = renderSitemap({
      name: 'products',
      urls: [
        { loc: 'https://themeltedmuse.in/products/amber-oud', lastmod: '2026-07-01T00:00:00.000Z' },
      ],
    })

    assert.ok(xml.includes('<lastmod>2026-07-01T00:00:00.000Z</lastmod>'))
  })

  it('refuses a relative URL, which a crawler would drop without a warning', () => {
    assert.throws(
      () => renderSitemap({ name: 'products', urls: [{ loc: '/products/amber-oud' }] }),
      SeoInputError,
    )
  })

  it('escapes the XML entities a query string can carry', () => {
    const xml = renderSitemap({
      name: 'pages',
      urls: [{ loc: 'https://themeltedmuse.in/gifts?occasion=diwali&recipient=mother' }],
    })

    assert.ok(xml.includes('&amp;'))
    assert.ok(!/[^&]&(?!amp;|lt;|gt;|quot;|apos;)/u.test(xml))
  })

  it('is byte-stable for unchanged input, so a CI diff means something', () => {
    const segment = {
      name: 'products',
      urls: [
        { loc: 'https://themeltedmuse.in/products/b' },
        { loc: 'https://themeltedmuse.in/products/a' },
      ],
    }

    assert.equal(renderSitemap(segment), renderSitemap(segment))
  })
})

describe('renderSitemapIndex', () => {
  it('lists every segment file under the origin', () => {
    const xml = renderSitemapIndex('https://themeltedmuse.in/', [
      { name: 'products', urls: [] },
      { name: 'journal', urls: [] },
    ])

    assert.ok(xml.includes('https://themeltedmuse.in/sitemap-products.xml'))
    assert.ok(xml.includes('https://themeltedmuse.in/sitemap-journal.xml'))
    assert.ok(!xml.includes('.in//sitemap'), 'a trailing slash must not double up')
  })
})

describe('renderRobotsTxt', () => {
  const production = renderRobotsTxt({ origin: 'https://themeltedmuse.in', indexable: true })

  it('points at the sitemap index', () => {
    assert.ok(production.includes('Sitemap: https://themeltedmuse.in/sitemap_index.xml'))
  })

  it('disallows the paths that are public and worthless to index', () => {
    for (const path of CRAWL_DISALLOW) {
      assert.ok(production.includes(`Disallow: ${path}`), `${path} is missing`)
    }
  })

  it('does not advertise the admin, which is protected rather than hidden', () => {
    assert.ok(!production.includes('/admin'))
  })

  it('blocks everything on a non-production environment', () => {
    const staging = renderRobotsTxt({ origin: 'https://staging.themeltedmuse.in', indexable: false })

    assert.ok(staging.includes('Disallow: /'))
    assert.ok(!staging.includes('Sitemap:'), 'a blocked environment must not advertise a sitemap')
  })
})
