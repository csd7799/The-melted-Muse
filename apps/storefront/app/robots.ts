import type { MetadataRoute } from 'next';

import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * `robots.txt`, generated rather than written.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS DISALLOWED, AND WHY EACH ONE IS HERE
 *
 * Not a boilerplate block list. Every entry below is a route this application
 * actually serves, and each is excluded for a reason that would cost something
 * if it were crawled:
 *
 *   `/cart`, `/checkout` — per-session pages. They render a different thing for
 *      every visitor and nothing about them is a search result. Crawling them
 *      also creates carts, which puts rows in the database on behalf of a robot.
 *
 *   `/order/` — an order confirmation names a customer, an address and a total.
 *      It is protected server-side, but a `robots.txt` that omits it is a
 *      standing invitation to try, and the URL itself leaks the order id into
 *      crawl logs.
 *
 *   `/api/` — no endpoint here is a page.
 *
 * `/products/` is deliberately absent from that list: product pages are the
 * point.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS NOT AN ACCESS CONTROL
 *
 * `robots.txt` is a request that well-behaved crawlers honour, and it is public,
 * so it also advertises every path it names. Authorization for the order route
 * lives server-side and stays there. This file exists to stop Google indexing
 * pages that would be useless or duplicated in results — nothing more.
 *
 * @see §24 — canonical URLs and crawl behaviour
 * @see §25.2 — sitemap, and the structured data the PDP emits
 */
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/cart', '/checkout', '/order/', '/api/'],
    },

    /*
     * Absolute, and built from the same `siteOrigin()` the canonical tags and
     * the JSON-LD use. A relative sitemap path in robots.txt is legal but is
     * resolved against whatever host served the file, which on a preview
     * deployment points a crawler at the preview's own sitemap while every
     * canonical tag on those pages names production.
     */
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
