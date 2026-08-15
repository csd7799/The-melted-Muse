import { NextResponse, type NextRequest } from 'next/server';

import { resolveRedirect, withQuery, type Redirect } from '@tmm/seo';

/**
 * §9.3's stored 301s, applied.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A REDIRECT LIVES HERE AND NOT IN `next.config.ts`
 *
 * Next has a `redirects()` config that does exactly this. It is the wrong tool
 * for §9.3, and the reason is one clause: "stored in the database and **managed
 * from the admin panel**".
 *
 * A config-file redirect needs an engineer and a deployment. The person who
 * renames a product is the owner, in the admin, on a Tuesday evening — and a
 * redirect that requires a deployment is one that does not get created. The 404
 * it would have prevented is then found in Search Console six weeks later, by
 * which time the rankings have moved.
 *
 * So the rules come from the database and the middleware applies them.
 *
 * THE RESOLUTION ITSELF IS `@tmm/seo`'s, NOT THIS FILE'S
 *
 * E3 shipped a second resolver at `lib/redirects/resolve.ts` while E9 was
 * building `packages/seo/src/redirects.ts`, and for a while both existed. That
 * is the failure this repository names repeatedly — *a rule with two
 * implementations has two behaviours* — and it is worse here than in most
 * places, because the admin validates a redirect at write time with
 * `assertStorable` and the middleware serves it at read time. Those two using
 * different loop detection means the admin can store a rule the middleware will
 * refuse to follow.
 *
 * The package won because it is the pure, testable home and because its rules
 * are better reasoned: it takes the **weakest** status in a chain (a `301 → 302`
 * resolves as 302, so collapsing a chain never makes a reversible decision
 * irreversible), and it reports a loop as a named path rather than as an absent
 * answer. Two things moved *into* it rather than being lost: `withQuery`, and
 * case-insensitive matching.
 *
 * THE TABLE IS HELD IN MEMORY, WITH A TTL
 *
 * Middleware runs before every request that is not a static asset. Asking the
 * backend per request would put a network round trip in front of every page view
 * on the site, to answer "no redirect" for essentially all of them — a redirect
 * table matches only URLs that no longer exist, so its hit rate is near zero by
 * construction.
 *
 * The whole table is therefore fetched at most once every five minutes and held
 * in a module-scope variable. That is a per-instance cache with all the caveats
 * one carries: a newly-created redirect starts working within five minutes, and
 * two instances may disagree for those five minutes. Both are acceptable for a
 * rename; neither would be for a price.
 *
 * A FAILED FETCH SERVES THE PREVIOUS TABLE, OR NONE
 *
 * If the backend is unreachable the middleware keeps whatever it last had and
 * carries on. It must never throw: an exception here takes down **every** route
 * on the site, including the ones that need no redirect at all. A stale redirect
 * table is a much smaller problem than a storefront that returns 500 because a
 * lookup for a URL nobody requested failed.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.3  URL structure — slug immutability
 * @see §25.1 Technical SEO — 301 for permanent moves, no chains
 * @see packages/seo/src/redirects.ts — the rules, tested without a request
 */

/** Five minutes. See the header note on what this window costs. */
const TTL_MS = 5 * 60 * 1000;

let cachedRules: readonly Redirect[] = [];
let cachedAt = 0;
/** In-flight fetch, so a burst of concurrent requests makes one call, not fifty. */
let inFlight: Promise<void> | undefined;

function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

async function refresh(now: number): Promise<void> {
  const { url, key } = backend();

  try {
    const response = await fetch(`${url}/store/redirects`, {
      headers: key === undefined ? {} : { 'x-publishable-api-key': key },
      /*
       * `no-store` because the TTL above is the cache. Layering Next's data cache
       * under a manual TTL gives two windows that expire independently, and the
       * observable behaviour becomes "sometimes it takes ten minutes".
       */
      cache: 'no-store',
      /*
       * A short timeout, because this runs in front of a page load. Two seconds
       * is generous for a same-region call and short enough that a hung backend
       * costs a visitor two seconds once every five minutes rather than on every
       * request.
       */
      signal: AbortSignal.timeout(2000),
    });

    if (!response.ok) return;

    const body = (await response.json()) as { redirects?: readonly Redirect[] };
    cachedRules = body.redirects ?? [];
    cachedAt = now;
  } catch {
    /*
     * Swallowed on purpose, and this is the one place in the storefront where
     * that is right. Every other fetch failure surfaces, because the data *is*
     * the page. Here the data is an exception table for URLs that no longer
     * exist, and failing the request would 500 the entire site over it.
     *
     * `cachedAt` is deliberately left alone, so the next request retries rather
     * than waiting out a TTL that was never satisfied.
     */
  } finally {
    inFlight = undefined;
  }
}

async function rules(): Promise<readonly Redirect[]> {
  const now = Date.now();

  if (now - cachedAt < TTL_MS && cachedRules.length > 0) return cachedRules;

  inFlight ??= refresh(now);
  await inFlight;

  return cachedRules;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  const resolution = resolveRedirect(pathname, await rules());

  /*
   * `loop` is served as no redirect, not as an error. A cyclic table is our data
   * being wrong, and the customer's page still exists — serving it beats an
   * endless bounce or a 500. The admin's health check is where a loop is meant
   * to be found, and `assertStorable` is what should have stopped it being
   * created; this is the last line rather than the first.
   */
  if (resolution.kind !== 'redirect') return NextResponse.next();

  // `/old-slug?utm_source=whatsapp` must land on `/new-slug?utm_source=whatsapp`.
  const destination = withQuery(resolution.to, search);

  return NextResponse.redirect(
    new URL(destination, request.nextUrl.origin),
    /*
     * The status from the table, not a hard-coded 301. §25.1 says "301 for
     * permanent moves"; §11.2's retired seasonal collection pointed at a
     * placeholder for eleven months of the year is the case 302 exists for, and
     * a 301 there would be cached by browsers forever.
     */
    resolution.status,
  );
}

/**
 * Where this runs.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EXCLUDING THE STATIC PATHS IS NOT AN OPTIMISATION, IT IS CORRECTNESS
 *
 * `/_next/*` carries the build's own JavaScript and CSS. A redirect table row
 * that happened to match one of those paths would break the site rather than
 * move a page — and more practically, running this on every chunk request
 * multiplies the middleware's cost by the number of assets on a page for no
 * possible benefit.
 *
 * `/api/*` is the storefront's own BFF (§4.1 — revalidation, OG images, CSP
 * reports). Those are endpoints, not pages; §9.3 governs pages.
 *
 * The file-extension clause catches `favicon.ico`, `robots.txt`, `sitemap.xml`
 * and the product photography in `/public`. §9.3's slugs carry no file
 * extension by rule, so a path with a dot in its last segment is never a page
 * this table describes.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const config = {
  matcher: ['/((?!_next/|api/|.*\\.[^/]+$).*)'],
};
