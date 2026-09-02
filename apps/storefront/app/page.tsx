import type { Metadata } from 'next';

import { typeStyle } from '@tmm/design-tokens';

/**
 * The homepage was the one route inheriting the layout's defaults without saying
 * anything of its own, and the two things it was missing both matter here.
 *
 * **The canonical.** `/` is the URL most often reached by a variant — a trailing
 * slash, a `?utm_source` on every campaign link, a bare domain typed without the
 * `www`. Without a canonical tag those are separate URLs competing with each
 * other for the same page. Every other route in this app states one; this was
 * the gap.
 *
 * **The title.** The layout's `template` appends the brand to child titles, so a
 * page setting `title: 'Home'` would render "Home · The Melted Muse" — the brand
 * twice over on the one page whose title is purely the brand. `absolute` opts out
 * of the template rather than fighting it, which is why the value below reads as
 * a complete title and the PDP's does not.
 *
 * No Open Graph image yet: §25.2 wants one, and pointing at a file that does not
 * exist produces a broken preview card, which is worse than the domain-name card
 * a shared link falls back to. It lands with the brand photography.
 */
export const metadata: Metadata = {
  title: { absolute: 'The Melted Muse — Personalised Gifts, Hand-Poured in India' },
  description:
    'Hand-poured candles, custom teddy bears, personalised t-shirts and gift hampers — made to order in India, personalised with a name in your own words.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    title: 'The Melted Muse — Personalised Gifts, Hand-Poured in India',
    description:
      'Hand-poured candles, custom teddy bears, personalised t-shirts and gift hampers — made to order in India.',
  },
};

/**
 * Placeholder home page.
 *
 * Exists to prove the token pipeline end to end — TypeScript tokens → CSS custom
 * properties → Tailwind v4 theme → a rendered utility class. The §5.4 component
 * library (roadmap E1) replaces everything below.
 *
 * No motion here on purpose: §5.3a forbids animating the LCP element, and on
 * this page the heading is it.
 */
export default function HomePage() {
  const display = typeStyle('display.xl');

  return (
    <div className="mx-auto flex min-h-dvh max-w-[75ch] flex-col justify-center gap-6 px-6">
      <h1
        className="font-display text-text-heading"
        style={{ fontSize: display.fontSize, lineHeight: display.lineHeight }}
      >
        The Melted Muse
      </h1>

      <p className="text-body-lg text-text-body">
        Hand-poured candles, custom teddy bears, personalised t-shirts and gift hampers — made to
        order in India.
      </p>

      <p className="text-body-sm text-text-muted">
        Storefront scaffold. The design system is wired; the §5.4 component library is next.
      </p>
    </div>
  );
}
