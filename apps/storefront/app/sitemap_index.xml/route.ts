import { SITEMAP_SEGMENTS, renderSitemapIndex } from '@tmm/seo';

import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * `GET /sitemap_index.xml` — §25.1's segmented sitemaps, listed.
 *
 * A route handler rather than Next's `sitemap.ts` convention, because that
 * convention produces **one** file and §25.1 asks for segments. The reason is
 * diagnostic rather than about size: Search Console reports coverage per sitemap,
 * so segmentation is what turns "62 URLs are not indexed" into "every journal post
 * is unindexed". It has to exist before the problem does.
 *
 * The index lists every segment unconditionally, including ones that are currently
 * empty. A segment that appears and disappears as content is published is a URL
 * somebody has submitted to Search Console and will silently stop watching.
 */

/**
 * Revalidated hourly. A sitemap is read by a crawler on its own schedule, so
 * freshness in minutes buys nothing — and regenerating it per request means a
 * crawler can make the database do the work of enumerating the catalogue as often
 * as it likes.
 */
export const revalidate = 3_600;

export function GET(): Response {
  const xml = renderSitemapIndex(
    siteOrigin(),
    Object.values(SITEMAP_SEGMENTS).map((name) => ({ name, urls: [] })),
  );

  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      // Long at the edge, because the content changes on a publish and the
      // storefront revalidates on that webhook (§27.4) rather than on a timer.
      'cache-control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
