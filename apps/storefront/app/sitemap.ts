import type { MetadataRoute } from 'next';

import { getPublishedSlugs } from '@/lib/catalogue/get-product.ts';
import { canonicalUrl, productPath } from '@/lib/url/routes.ts';
import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * `sitemap.xml`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT LISTS NO PRODUCTS TODAY, AND THAT IS THE HONEST OUTPUT
 *
 * `getPublishedSlugs()` returns nothing outside fixture mode, because no endpoint
 * enumerates the published catalogue — `GET /store/product-page/:handle` answers
 * for one product and nothing lists the set. That is the same gap that stops the
 * PDP being prerendered at build time, and it is recorded there too.
 *
 * The alternative was to hard-code the nine slugs the fixture happens to hold.
 * That produces a sitemap that looks complete and silently rots: a product
 * unpublished under §7.1's publish gate stays in the file, and Search Console
 * reports a 404 on a URL we told it to crawl. A short honest sitemap costs a few
 * weeks of product discovery; a wrong one costs trust in the file.
 *
 * So this reads the same function the PDP's `generateStaticParams` reads. The day
 * the published-slug endpoint lands, products appear here with no change to this
 * file — which is the reason it calls a function that currently returns `[]`
 * rather than skipping the loop.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS EXCLUDED, AND WHY IT MATCHES robots.ts
 *
 * `/cart`, `/checkout` and `/order/:id` are absent. A sitemap is a statement that
 * a URL is worth indexing; `robots.ts` disallows those three, and a file that
 * submits what the other forbids is the most common way a site tells Google two
 * different things about the same page.
 *
 * @see §25.2 — sitemap and structured data
 * @see §9.3 — the URL rules `canonicalUrl` implements
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  const slugs = await getPublishedSlugs();

  /*
   * `lastModified` is deliberately omitted rather than set to "now".
   *
   * A build-time timestamp says every page changed at deploy, on every deploy.
   * Google's documentation is explicit that it ignores the value when it does
   * not match observed reality, and an always-current date is the fastest way to
   * make it stop being believed. Omitted, the field carries no false claim. It
   * becomes worth setting when products carry a real `updated_at` to read.
   */
  const home: MetadataRoute.Sitemap = [
    { url: canonicalUrl(origin, '/'), changeFrequency: 'weekly', priority: 1 },
  ];

  const products: MetadataRoute.Sitemap = slugs.map((slug) => ({
    url: canonicalUrl(origin, productPath(slug)),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  return [...home, ...products];
}
