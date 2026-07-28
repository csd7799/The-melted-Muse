import { typeStyle } from '@tmm/design-tokens';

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
