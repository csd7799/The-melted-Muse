import type { Metadata, Viewport } from 'next';

import { brandColour, fontStack } from '@tmm/design-tokens';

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

        <main id="main">{children}</main>
      </body>
    </html>
  );
}
