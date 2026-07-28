import { createRequire } from 'node:module';
import { dirname } from 'node:path';

import type { NextConfig } from 'next';

const require = createRequire(import.meta.url);

/**
 * Resolve a package to the copy this app owns, not the hoisted one.
 *
 * THE PROBLEM THIS SOLVES
 *
 * `apps/backend` (Medusa) depends on React 18, and npm hoists it to the
 * repository root. `next` hoists there too, so Next's internals resolve
 * `react` upward to 18 while this app's components resolve to the 19 copy
 * nested in `apps/storefront/node_modules`. Two React instances means element
 * `$$typeof` symbols do not match, and every prerender dies with the famously
 * unhelpful "Minified React error #31".
 *
 * Aliasing to this app's own copy makes the resolution explicit rather than
 * dependent on npm's hoisting, which changes whenever an unrelated workspace
 * adds a dependency. The alternative — a root `overrides` forcing one React
 * version repo-wide — would drag Medusa's admin onto React 19 to fix a
 * storefront problem.
 */
function ownCopyOf(packageName: string): string {
  return dirname(require.resolve(`${packageName}/package.json`));
}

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
  transpilePackages: ['@tmm/design-tokens'],

  /**
   * §29.1's CLS budget depends on every image slot having a fixed aspect ratio
   * (§5.6). AVIF and WebP are ordered by preference, not by fallback.
   */
  images: {
    formats: ['image/avif', 'image/webp'],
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

  /** Deterministic trailing-slash behaviour, so canonical URLs are stable (§24). */
  trailingSlash: false,

  /**
   * Both bundlers need the same aliases — `next dev` defaults to Turbopack while
   * `next build` runs webpack, and a duplicate React that only appears in one of
   * them is the worst version of this bug.
   */
  turbopack: {
    resolveAlias: {
      react: ownCopyOf('react'),
      'react-dom': ownCopyOf('react-dom'),
    },
  },

  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      react: ownCopyOf('react'),
      'react-dom': ownCopyOf('react-dom'),
    };
    return config;
  },
};

export default nextConfig;
