import type { ReactNode } from 'react';

import type { ZoneId } from '../zone-order.ts';

/**
 * The wrapper every §12.1 zone is rendered in.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY EVERY ZONE IS A LANDMARK WITH A HEADING
 *
 * §33.1 asks for a coherent heading structure. A PDP is the page where that
 * matters most and is most often skipped: fifteen zones rendered as anonymous
 * `<div>`s give a screen-reader user one undifferentiated wall between the
 * gallery and the reviews, with no way to jump.
 *
 * So each zone is a `<section>` with an accessible name, and `aria-labelledby`
 * points at a real heading rather than duplicating the text in `aria-label` —
 * a visible heading and an invisible one drift apart, and the invisible one wins
 * silently.
 *
 * `headingHidden` covers the zones whose heading is redundant for a sighted
 * reader — the title block does not need the word "Title block" above it — while
 * keeping the landmark named. `sr-only` and not `hidden`: the latter takes it
 * out of the accessibility tree, which is the entire thing being built here.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.1 zone list · §33.1 heading structure and landmarks
 */
export interface ZoneSectionProps {
  readonly id: ZoneId;
  /** The zone's accessible name. §12.1's own wording unless the UI needs better. */
  readonly heading: string;
  /** Hide the heading visually but keep it for assistive technology. */
  readonly headingHidden?: boolean;
  /**
   * Heading level. Defaults to 2: the product name is the page's single `<h1>`,
   * so every zone sits one level under it (§33.1).
   */
  readonly headingLevel?: 2 | 3;
  readonly class?: string;
  readonly children: ReactNode;
}

export function ZoneSection({
  id,
  heading,
  headingHidden = false,
  headingLevel = 2,
  class: extraClass,
  children,
}: ZoneSectionProps) {
  const Heading = `h${headingLevel}` as const;
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={extraClass === undefined ? 'scroll-mt-8' : `scroll-mt-8 ${extraClass}`}
    >
      <Heading
        id={headingId}
        className={
          headingHidden
            ? 'sr-only'
            : 'mb-4 font-display text-heading-md text-text-heading'
        }
      >
        {heading}
      </Heading>
      {children}
    </section>
  );
}
