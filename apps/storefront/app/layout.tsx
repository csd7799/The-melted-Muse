import type { Metadata, Viewport } from 'next';

import { brandColour, fontStack } from '@tmm/design-tokens';

import { SiteFooter } from '@/components/site-footer.tsx';
import { SiteHeader } from '@/components/site-header.tsx';
import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * Order matters. The token custom properties must be declared before the
 * `@theme` block in `globals.css` references them with `var()`.
 */
import '@tmm/design-tokens/globals.css';
import './globals.css';

/**
 * The root layout.
 *
 * @see §25.1 — server-rendered HTML, product data in the initial payload
 * @see §29.3 — variable fonts, subset, with metric-matched fallbacks
 * @see §33   — WCAG 2.2 AA
 */

export const metadata: Metadata = {
  /**
   * Without this, Next resolves every relative Open Graph and Twitter image
   * against `http://localhost:3000` and says so in a build warning. The PDP
   * build emits exactly that today, which means a shared product link would
   * carry a preview image nobody outside the build machine can load — and a
   * gifting catalogue is shared by link constantly (§22).
   *
   * Read from the environment so a preview deployment describes itself rather
   * than production (§17.1, G12); the fallback is the real domain rather than
   * localhost, because a misconfigured deploy emitting the live host is a far
   * smaller problem than one emitting an address that resolves nowhere.
   */
  metadataBase: new URL(siteOrigin()),

  /**
   * `template` appends the brand to every child page's title without each page
   * remembering to. §24's canonical-title rule is then a property of the layout
   * rather than a convention thirty page files have to follow.
   */
  title: {
    default: 'The Melted Muse — Personalised Gifts, Hand-Poured in India',
    template: '%s · The Melted Muse',
  },
  description:
    'Hand-poured candles, custom teddy bears, personalised t-shirts and gift hampers — made to order in India.',
  applicationName: 'The Melted Muse',
  referrer: 'strict-origin-when-cross-origin',
  formatDetection: {
    /** Stops iOS Safari turning order numbers and quantities into phone links. */
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  /**
   * NO `maximum-scale` and NO `user-scalable: no`. Both break pinch-zoom, which
   * is a WCAG 2.2 AA failure (1.4.4 Resize Text) and the single most common
   * accessibility defect in mobile commerce. §19 makes mobile the default, not a
   * degraded variant.
   */
  themeColor: brandColour.cream,
};

/**
 * Who the brand is, said once, in the form a search engine reads.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT CLAIMS ONLY WHAT IS TRUE
 *
 * `Organization` markup invites a long list of properties — logo, telephone,
 * postal address, founding date, social profiles, a `ContactPoint` with a
 * customer-service phone number. Every one of those is a claim, and Google
 * checks the ones it can. Filling them from nothing produces rich-result
 * warnings at best and a logo that 404s at worst.
 *
 * So this is short on purpose. `name`, `url` and the language it trades in are
 * facts today. `logo`, `sameAs` and a `ContactPoint` get added the day there is
 * a logo file at a stable path and social accounts that exist — and each is then
 * one line, not a rewrite.
 *
 * It sits in the root layout rather than on the homepage because a crawler can
 * enter the site at any URL. §22 says a gifting catalogue is shared by link
 * constantly, which means the entry page is usually a product, not the front
 * door — and an organisation that only identifies itself on `/` is invisible to
 * every one of those visits.
 */
function organizationJsonLd(origin: string): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'The Melted Muse',
    url: origin,
    description:
      'Hand-poured candles, custom teddy bears, personalised t-shirts and gift hampers — made to order in India.',
    areaServed: 'IN',
  });
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <body
        style={{ fontFamily: fontStack('body') }}
        className="min-h-dvh bg-surface-page text-text-body antialiased"
      >
        {/*
          Rendered in the server payload, not injected by a script, so it is in
          the HTML a crawler receives on the first request (§25.1). `next/script`
          with a `ld+json` type would defer it past that.
        */}
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger -- JSON.stringify output, no user input
          dangerouslySetInnerHTML={{ __html: organizationJsonLd(siteOrigin()) }}
        />

        {/*
          §33.1 — a keyboard user must be able to skip the header. Visually
          hidden until focused; the class list is deliberate rather than a
          utility, because `hidden` would remove it from the tab order entirely.
        */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface-card focus:px-4 focus:py-3 focus:shadow-raised"
        >
          Skip to content
        </a>

        {/*
          The header is what the skip link above skips. Until it existed the link
          was honest but pointless — it jumped past nothing — and §9.1's five-item
          menu is exactly the repeated block §33.1 wants a bypass for.
        */}
        <SiteHeader />

        <main id="main">{children}</main>

        <SiteFooter />
      </body>
    </html>
  );
}
