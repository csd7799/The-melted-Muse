import type { MetadataRoute } from 'next';

import { CRAWL_DISALLOW } from '@tmm/seo';

import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * `robots.txt` — §25.1.
 *
 * The rules come from `@tmm/seo` rather than being written here, so the disallow
 * list and the `noindex` directives `robotsFor` assigns cannot drift apart. They do
 * different jobs and both are needed: `Disallow` stops the crawl, `noindex` removes
 * a page already in the index — and a disallowed page can never be re-crawled to
 * *see* its noindex.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A NON-PRODUCTION ENVIRONMENT BLOCKS EVERYTHING
 *
 * §17.1 gives every branch an environment, and a crawlable staging build puts a
 * byte-identical copy of the whole catalogue in the index under a hostname whose
 * canonical tags point elsewhere.
 *
 * The check is on the **configured origin**, not on an inferred one: a deploy with
 * an unexpected hostname is exactly the deploy that would leak, so the rule is
 * "indexable only when this deployment says it is production", not "indexable
 * unless the hostname looks like staging".
 * ─────────────────────────────────────────────────────────────────────────────
 */
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin().replace(/\/+$/u, '');
  const indexable = origin === 'https://themeltedmuse.in';

  if (!indexable) {
    return {
      rules: { userAgent: '*', disallow: '/' },
    };
  }

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [...CRAWL_DISALLOW],
    },
    /**
     * The **index**, not `sitemap.xml`. §25.1 asks for segments so that Search
     * Console reports coverage per content type — "every journal post is
     * unindexed" is a Tuesday-afternoon fix, and "62 URLs are not indexed" is not.
     */
    sitemap: `${origin}/sitemap_index.xml`,
  };
}
