import type { NextConfig } from 'next';

import { SECURITY_HEADERS } from './lib/security/headers.ts';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ON THE DUPLICATE-REACT PROBLEM, AND WHY IT IS NOT SOLVED HERE
 *
 * `apps/backend` (Medusa) needs React 18 for its admin dashboard; this app needs
 * React 19. Two Reacts in one render produce mismatched element `$$typeof`
 * symbols and every prerender dies with the famously unhelpful "Minified React
 * error #31".
 *
 * The obvious fix — aliasing `react`/`react-dom` here to this app's own copy —
 * **does not work, and fails in a way that looks like a different bug.** A
 * webpack or Turbopack alias is global: it captures Next's own internal imports
 * too, and Next's server bundle must resolve React to its vendored
 * `react-server` build rather than to the app's copy. Alias it and the server
 * dispatcher is null, so every page dies at prerender with
 * `Cannot read properties of null (reading 'useContext')` — pointing at Next's
 * devtools rather than at the alias that caused it.
 *
 * It is fixed one level up instead, where the duplicate actually originates:
 * React 19 is declared in the root `package.json` so npm hoists *it* to the
 * root — where `next` also lives, so Next and the app share one copy — and the
 * backend's `^18.3.1` nests under `apps/backend` for Medusa. See the `//react`
 * note in the root `package.json` and OQ9 in `docs/archive/OPEN_QUESTIONS.md`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The Melted Muse — storefront configuration.
 *
 * @see TECHNICAL_ARCHITECTURE.md §3.1 — Next.js App Router, server-rendered
 * @see §25.1 — product data must be in the initial HTML payload
 * @see §29.2 — Core Web Vitals budgets (C6: the budgets are in §29, not §28)
 */
const nextConfig: NextConfig = {
  /**
   * `@tmm/design-tokens` ships TypeScript source rather than a build output —
   * that is what keeps the token layer buildless for the domain packages and
   * readable in review. Next has to compile it like first-party code.
   */
  transpilePackages: ['@tmm/delivery-promise', '@tmm/design-tokens', '@tmm/ui'],

  /**
   * §29.1's CLS budget depends on every image slot having a fixed aspect ratio
   * (§5.6). AVIF and WebP are ordered by preference, not by fallback.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * THE SEED'S PLACEHOLDER HOST, IN DEVELOPMENT ONLY
   *
   * `next/image` refuses any remote host not listed here, and it refuses it by
   * THROWING during render rather than by falling back — so one unlisted host on
   * one shot means the whole page is a 500, not a page with a broken image.
   *
   * E0.9's seed writes its five §7.1 shots against
   * `placeholder.themeltedmuse.local`, a host that deliberately does not resolve
   * (there is no photography yet — that is an owner task, and the E2 publish
   * gate is blocked on it). With no entry here, every seeded PDP 500s in a
   * browser. S1's record says the PDP "renders on a real PDP" and it verified
   * that against `GET /store/product-page/:handle` returning 200 — which it
   * does. The API was fine; the page was not, and only a browser could say so.
   *
   * Development only, on purpose. In production this host must stay refused: it
   * is a name that cannot resolve, so allowing it there would convert a loud
   * seed-data mistake into a silently broken image on a live product page.
   * ───────────────────────────────────────────────────────────────────────────
   */
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns:
      process.env.NODE_ENV === 'development'
        ? [{ protocol: 'https', hostname: 'placeholder.themeltedmuse.local' }]
        : [],
  },

  /**
   * A build must not pass while types are broken. Next allows suppressing both;
   * stating them explicitly means enabling a suppression later is a visible,
   * reviewable diff rather than an absent default.
   */
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },

  /** §30.1 — do not advertise the framework version to a scanner. */
  poweredByHeader: false,

  /**
   * §16's header row, on every response.
   *
   * The source list is in `lib/security/headers.ts` with the reasoning for each
   * one; only the wiring lives here. The Content Security Policy is deliberately
   * absent from this list — it carries a per-request nonce and is set in
   * `middleware.ts`, which is the only place a request exists.
   *
   * The `/:path*` source is what makes this differ from the middleware in the
   * way that matters: it matches static assets under `/_next/`, which the
   * middleware matcher excludes. Those responses need `nosniff` too.
   */
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS.map(({ key, value }) => ({ key, value })),
      },
    ];
  },

  /** Segmented sitemaps keep their conventional filenames; see the route for why. */
  async rewrites() {
    return [{ source: '/sitemap-:segment.xml', destination: '/sitemaps/:segment' }];
  },

  /** Deterministic trailing-slash behaviour, so canonical URLs are stable (§24). */
  trailingSlash: false,
};

export default nextConfig;
