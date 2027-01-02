import type { ReactNode } from 'react';

/**
 * The wrapper every homepage section below the hero shares.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE LANDMARK PER SECTION, EACH WITH A NAME
 *
 * §33.1 wants a page a screen-reader user can navigate by region. Eleven
 * `<div>`s give them one long page; eleven `<section>` elements with no
 * accessible name give them eleven identically-announced regions, which is
 * worse. `aria-labelledby` pointing at each section's own heading is what makes
 * the rotor list read like the page's outline.
 *
 * `headingHidden` exists for the sections whose heading is real but redundant on
 * screen — the gift-finder entry, whose three steps say what it is. The heading
 * is still in the DOM and still names the landmark; it is only visually removed.
 * Dropping it instead would produce an unnamed region, which is the thing this
 * component exists to prevent.
 *
 * THE `id` IS THE SECTION ID FROM §10.1's TABLE
 *
 * So `#craft-story` is a real anchor, and §34's per-section click tracking has a
 * stable name to report against — §10.2: "track click-through by section (§34).
 * Any section below 2% engagement after 90 days is a candidate for removal."
 * That measurement needs the section to be identifiable in the DOM, and an
 * `id` derived from the order list is one that cannot drift from it.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface HomeSectionProps {
  readonly id: string;
  readonly heading: string;
  readonly headingHidden?: boolean;
  /** One line under the heading. §6.3's copy formula, not a paragraph. */
  readonly standfirst?: string;
  /** "See all candles →", top-right of the section. */
  readonly action?: { readonly label: string; readonly href: string };
  readonly children: ReactNode;
}

export function HomeSection({
  id,
  heading,
  headingHidden = false,
  standfirst,
  action,
  children,
}: HomeSectionProps) {
  const headingId = `${id}-heading`;

  return (
    <section id={id} aria-labelledby={headingId} className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[55ch]">
          <h2
            id={headingId}
            className={
              headingHidden ? 'sr-only' : 'font-display text-heading-md text-text-heading'
            }
          >
            {heading}
          </h2>
          {standfirst === undefined ? null : (
            <p className="mt-2 font-body text-body-md text-text-muted">{standfirst}</p>
          )}
        </div>

        {action === undefined ? null : (
          <a
            href={action.href}
            className={
              'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md ' +
              'font-body text-body-sm text-text-body underline underline-offset-4 ' +
              'hover:text-text-heading ' +
              'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
              'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page'
            }
          >
            {action.label}
            {/* The arrow is decoration; the label already says where it goes. */}
            <span aria-hidden="true"> →</span>
          </a>
        )}
      </div>

      <div className="mt-6">{children}</div>
    </section>
  );
}
