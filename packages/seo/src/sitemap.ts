/**
 * §25.1 — **segmented** sitemaps, robots.txt, and the index that ties them.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY SEGMENTED, WHEN ONE FILE WOULD FIT FOR YEARS
 *
 * A launch catalogue is a few hundred URLs and would sit inside a single
 * sitemap.xml comfortably. §25.1 asks for segments anyway, and it is right for a
 * reason that has nothing to do with the 50,000-URL ceiling:
 *
 * **Search Console reports coverage per sitemap.** With one file, "62 URLs are
 * not indexed" is a number with no next action. With `sitemap-products.xml` and
 * `sitemap-journal.xml`, the same number becomes "every journal post is
 * unindexed", which is a Tuesday-afternoon fix. The segmentation exists to make
 * a diagnostic possible, and it has to be there before the problem is.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `lastmod` IS OMITTED RATHER THAN INVENTED. A sitemap that stamps every entry
 * with the build time tells Google the whole catalogue changed on every deploy,
 * and Google learns to ignore the field — which costs the signal for the pages
 * that genuinely did change. If the caller does not know when a page changed, it
 * says nothing.
 */

import { SeoInputError, type SitemapSegment, type SitemapUrl } from './types.ts'

/** The protocol's per-file ceiling. Not a soft limit — a file over it is rejected whole. */
export const MAX_URLS_PER_SITEMAP = 50_000

/** §25.1's segments. One per content type, in the order the index lists them. */
export const SITEMAP_SEGMENTS = {
  PRODUCTS: 'products',
  CATEGORIES: 'categories',
  COLLECTIONS: 'collections',
  OCCASIONS: 'occasions',
  JOURNAL: 'journal',
  PAGES: 'pages',
} as const

export type SitemapSegmentName =
  (typeof SITEMAP_SEGMENTS)[keyof typeof SITEMAP_SEGMENTS]

/**
 * Split one segment's URLs into files that respect the ceiling.
 *
 * A segment that fits keeps its plain name (`sitemap-products.xml`); one that
 * does not becomes `sitemap-products-1.xml`, `-2`, and so on. The plain name is
 * kept for the common case because a URL that changes shape when the catalogue
 * grows past an arbitrary size is a URL somebody has bookmarked in Search
 * Console and will silently stop watching.
 */
export function paginateSegment(
  name: SitemapSegmentName,
  urls: readonly SitemapUrl[],
): readonly SitemapSegment[] {
  if (urls.length <= MAX_URLS_PER_SITEMAP) {
    return [{ name, urls }]
  }

  const pages: SitemapSegment[] = []
  for (let start = 0; start < urls.length; start += MAX_URLS_PER_SITEMAP) {
    pages.push({
      name: `${name}-${String(pages.length + 1)}`,
      urls: urls.slice(start, start + MAX_URLS_PER_SITEMAP),
    })
  }
  return pages
}

/**
 * Render one sitemap file.
 *
 * Entries are emitted in the order given — deterministic output means a
 * regenerated sitemap whose content did not change produces a byte-identical
 * file, which is what makes a diff in CI meaningful.
 *
 * Refuses a relative `loc`. A sitemap is read by a crawler that has no page
 * context, so a relative URL in one is not a degraded entry, it is an ignored
 * one — and it is ignored silently.
 */
export function renderSitemap(segment: SitemapSegment): string {
  const entries = segment.urls
    .map((url) => {
      if (!/^https?:\/\//u.test(url.loc)) {
        throw new SeoInputError(
          `\`${url.loc}\` is not an absolute URL. A crawler reading a sitemap has no page to ` +
            'resolve a relative path against, so the entry is dropped without a warning.',
        )
      }
      const lastmod = url.lastmod === undefined ? '' : `\n    <lastmod>${url.lastmod}</lastmod>`
      return `  <url>\n    <loc>${escapeXml(url.loc)}</loc>${lastmod}\n  </url>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`
}

/** Render `sitemap_index.xml`, listing every segment file. */
export function renderSitemapIndex(
  origin: string,
  segments: readonly SitemapSegment[],
): string {
  const base = origin.replace(/\/+$/u, '')
  const entries = segments
    .map((segment) => `  <sitemap>\n    <loc>${base}/sitemap-${segment.name}.xml</loc>\n  </sitemap>`)
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>\n`
}

/**
 * The five XML entities, escaped.
 *
 * A product slug cannot contain any of them — §9.3 constrains it to lowercase
 * alphanumerics and hyphens — but a *query string* can, and the day somebody
 * adds a legitimately parameterised URL to a sitemap this is the difference
 * between an entry and a parse error that invalidates the whole file.
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&apos;')
}

/* ── robots.txt ───────────────────────────────────────────────────────────── */

/**
 * Paths no crawler should spend budget on.
 *
 * **Disallow is not a security control** and nothing here relies on it being
 * one — `/admin` is behind Cloudflare Access and an authenticated session
 * (§7, §16), and listing it here would only advertise it. What is listed is
 * exactly the set of URLs that are real, public, and worthless to index.
 *
 * `/search` and `/gift-finder/s/` also carry `noindex` from `robotsFor`. Both
 * are needed and they do different jobs: `Disallow` stops the crawl, `noindex`
 * removes a page that was already indexed — and a page that is disallowed can
 * never be re-crawled to *see* its noindex. Belt and braces, in that order.
 */
export const CRAWL_DISALLOW: readonly string[] = Object.freeze([
  '/cart',
  '/checkout',
  '/account',
  '/search',
  '/gift-finder/s/',
  '/api/',
])

/**
 * Render robots.txt.
 *
 * **Staging and preview return a blanket disallow.** §17.1 gives every branch an
 * environment, and a staging build that is crawlable is how a duplicate of the
 * entire catalogue ends up in the index under a hostname nobody controls the
 * canonical of. The flag is explicit rather than inferred from the hostname,
 * because inferring it means the one deploy with an unexpected hostname is the
 * one that leaks.
 */
export function renderRobotsTxt(input: {
  readonly origin: string
  readonly indexable: boolean
}): string {
  const base = input.origin.replace(/\/+$/u, '')

  if (!input.indexable) {
    return [
      '# Non-production environment (§17.1). Nothing here should be indexed:',
      '# it is a byte-identical copy of production under a hostname whose',
      '# canonical tags point somewhere else.',
      'User-agent: *',
      'Disallow: /',
      '',
    ].join('\n')
  }

  return [
    'User-agent: *',
    ...CRAWL_DISALLOW.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${base}/sitemap_index.xml`,
    '',
  ].join('\n')
}
