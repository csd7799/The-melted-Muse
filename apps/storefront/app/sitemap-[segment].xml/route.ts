import { SITEMAP_SEGMENTS, paginateSegment, renderSitemap, type SitemapUrl } from '@tmm/seo';

import { POLICIES } from '@/lib/content/policies.ts';
import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * `GET /sitemap-{segment}.xml` — one file per content type (§25.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * `lastmod` IS OMITTED RATHER THAN INVENTED
 *
 * The temptation is to stamp every entry with the build time. Doing so tells Google
 * the entire catalogue changed on every deploy, Google learns to ignore the field,
 * and the signal is then gone for the pages that genuinely did change.
 *
 * So `lastmod` appears only where the backend supplies a real modification time.
 * `@tmm/seo`'s `renderSitemap` omits the element entirely when it is absent — it
 * does not emit an empty one.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * An unknown segment is a **404**, not an empty sitemap. An empty file for
 * `sitemap-nonsense.xml` would be submitted to Search Console by somebody and then
 * reported as a coverage problem forever.
 */

export const revalidate = 3_600;

const KNOWN = new Set<string>(Object.values(SITEMAP_SEGMENTS));

/**
 * The segment comes from the URL, not from `params`, and that is forced.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * `sitemap-[segment].xml` IS NOT A DYNAMIC ROUTE TO NEXT
 *
 * A dynamic segment is a directory whose *entire* name is `[param]`. This one is
 * `sitemap-` + `[segment]` + `.xml`, so Next treats the whole thing as a literal
 * folder name and types `params` as `{}`. Declaring it as
 * `{ params: Promise<{ segment: string }> }` therefore fails the route-type
 * validator and **broke `next build` for the whole repository** — the compile
 * succeeded and the type check did not, which is why it survived review.
 *
 * The filename shape is not negotiable: §25.1 asks for segmented sitemaps and
 * `sitemap-products.xml` is the conventional URL that Search Console and every
 * other crawler expect. So the URL keeps its shape and the handler reads the
 * segment out of the path it was actually called on.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function segmentFrom(url: string): string | undefined {
  const last = new URL(url).pathname.split('/').pop() ?? '';
  return /^sitemap-(.+)\.xml$/u.exec(last)?.[1];
}

export async function GET(request: Request): Promise<Response> {
  const segment = segmentFrom(request.url);

  if (segment === undefined || !KNOWN.has(segment)) {
    return new Response('Not found', { status: 404 });
  }

  const urls = await urlsFor(segment);

  // Paginated even though a launch catalogue is hundreds of URLs: the protocol
  // rejects a file over 50,000 entries outright rather than truncating it, and the
  // failure would arrive as "Google stopped reading our sitemap" long after the
  // commit that caused it.
  const [first] = paginateSegment(segment as never, urls);

  return new Response(renderSitemap(first ?? { name: segment, urls: [] }), {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}

/**
 * The URLs in one segment.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A TYPED SEAM RATHER THAN A QUERY
 *
 * The same reasoning `lib/catalogue/get-product.ts` sets out for the PDP: the
 * listing endpoints for collections, occasion pages and the journal are E2/E3 and
 * Phase 2 work, and building the sitemap machinery against a seam means the day
 * they land, this function's body changes and nothing else does.
 *
 * What is **not** faked: the product and policy segments read the real store API,
 * because both exist. A segment with no source yet returns an empty list rather
 * than invented URLs — a sitemap listing a page that 404s is worse than one that
 * omits it, because it teaches Google the file is unreliable.
 * ─────────────────────────────────────────────────────────────────────────────
 */
async function urlsFor(segment: string): Promise<readonly SitemapUrl[]> {
  const origin = siteOrigin().replace(/\/+$/u, '');
  const backend = (process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000').replace(
    /\/+$/u,
    '',
  );
  const key = process.env['MEDUSA_PUBLISHABLE_KEY'];
  const headers = key === undefined ? {} : { 'x-publishable-api-key': key };

  if (segment === SITEMAP_SEGMENTS.PRODUCTS) {
    try {
      /*
       * `scope` and `page_size` are what `GET /store/listing` actually takes, and
       * a product carries `slug`. The first draft asked for `?per_page=60` and
       * read `handle` — both plausible, neither the contract — so every request
       * returned products this mapped to nothing, and the segment rendered as a
       * valid, empty, entirely silent sitemap.
       *
       * `page_size` is capped at 96 by the route. A catalogue larger than that
       * needs this to page, which `paginateSegment` below is already shaped for;
       * the ceiling is stated rather than assumed away.
       */
      const response = await fetch(`${backend}/store/listing?scope=shop&page_size=96`, {
        headers,
        next: { revalidate: 3_600 },
      });
      if (!response.ok) return [];

      const body = (await response.json()) as {
        products?: readonly { slug?: string }[];
      };

      /*
       * No `lastmod`. The listing payload carries no modification time, and this
       * file's own rule is that the element is omitted rather than invented —
       * stamping the build time would tell Google the whole catalogue changed on
       * every deploy.
       */
      return (body.products ?? [])
        .filter((product): product is { slug: string } =>
          typeof product.slug === 'string' && product.slug !== '',
        )
        .map((product) => ({ loc: `${origin}/products/${product.slug}` }));
    } catch {
      // A sitemap that 500s teaches a crawler to stop asking. An empty one for a
      // single fetch failure is recovered on the next revalidation.
      return [];
    }
  }

  if (segment === SITEMAP_SEGMENTS.PAGES) {
    /*
     * The real paths, read from the module that owns them.
     *
     * The first draft listed `/policies/{slug}` with a hand-written slug list
     * including `refunds-and-cancellations` and `contact`. E3 publishes the
     * policies at the top level — `/shipping`, `/refunds`, `/privacy`, `/terms`,
     * `/personalisation-policy` — because §9.2 and the footer put them there, so
     * every URL in that list 404'd. This file's own header states the cost: *"a
     * sitemap listing a page that 404s is worse than one that omits it, because
     * it teaches Google the file is unreliable."*
     *
     * Derived from `POLICIES` rather than retyped, so a sixth policy appears here
     * by existing. The marketing pages are listed alongside them because they are
     * indexable, static, and have no other segment.
     */
    const policies = POLICIES.map((policy) => ({ loc: `${origin}/${policy.slug}` }));
    const marketing = ['about', 'contact', 'faq', 'personalisation', 'shop', 'gifts'].map(
      (slug) => ({ loc: `${origin}/${slug}` }),
    );
    return [...marketing, ...policies];
  }

  return [];
}
