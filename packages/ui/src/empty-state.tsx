/**
 * The Melted Muse — Empty state (§5.4)
 *
 * "Empty cart, empty wishlist, no search results — each with a route back into
 *  the catalogue."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROUTE BACK IS THE COMPONENT
 *
 * §5.4 could have said "empty cart, empty wishlist, no search results" and
 * stopped. It did not: every one of them carries *"a route back into the
 * catalogue"*. That clause is the entire reason this is a shared component
 * rather than three bits of centred text — an empty state without an exit is a
 * dead end on a page the customer reached by trying to buy something.
 *
 * So `action` is REQUIRED, not optional. A caller cannot render a dead end
 * without editing this file, which is where the decision would be visible.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §33.1 WCAG 2.2 AA — headings, landmarks, focus
 * @see §20.1 An abandoned cart is the most expensive page on the site
 */

import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

export interface EmptyStateProps {
  /**
   * The heading. Rendered as an `<h2>` by default — see `headingLevel`.
   *
   * Written as a statement of fact, not an apology: "Your cart is empty", never
   * "Oops! Nothing here". §33.2's principle — say what happened and what to do
   * about it — applies to an empty state as much as to a validation error.
   */
  readonly title: string;
  /** One sentence of context. Optional; the title often says enough. */
  readonly description?: ReactNode;
  /**
   * The route back into the catalogue. REQUIRED — see the header note.
   *
   * Typically a `<Button variant="primary">` wrapping a link. Passed as a node
   * rather than an href so the caller keeps control of routing; this package
   * knows nothing about Next.js and must not learn.
   */
  readonly action: ReactNode;
  /**
   * A secondary route — "Browse gift hampers" beside "Continue shopping".
   * Optional, because a second choice is sometimes a worse one.
   */
  readonly secondaryAction?: ReactNode;
  /**
   * Decorative illustration or glyph. Always `aria-hidden` — an empty state's
   * meaning is in its words, and an announced illustration is noise.
   */
  readonly illustration?: ReactNode;
  /**
   * Heading level, so the component slots into the page's outline correctly.
   *
   * §33.1 requires a coherent heading order. An empty cart inside a page whose
   * `<h1>` is "Your cart" needs an `<h2>`; the same component used as the whole
   * page's content may need the `<h1>`. Hard-coding either would break the other,
   * and a skipped level is a real screen-reader defect rather than a nicety.
   */
  readonly headingLevel?: 1 | 2 | 3;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const WRAPPER = cx(
  'flex flex-col items-center justify-center text-center',
  'gap-4 px-6 py-16',
);

/** Compose the wrapper classes. Exported so the mapping is inspectable. */
export function emptyStateClasses(extra?: string): string {
  return cx(WRAPPER, extra);
}

export function EmptyState({
  title,
  description,
  action,
  secondaryAction,
  illustration,
  headingLevel = 2,
  class: extraClass,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;

  return (
    <div className={emptyStateClasses(extraClass)}>
      {illustration ? (
        <span aria-hidden="true" className="text-text-muted">
          {illustration}
        </span>
      ) : null}

      <Heading className="font-display text-heading-md text-text-heading">{title}</Heading>

      {description ? (
        /* The measure is capped on the prose rather than on the wrapper, so the
           action below stays centred on the full width. `max-w-prose` is a
           Tailwind default rather than an arbitrary value — a stated character
           count here would be a size authored in a component (§5.3). */
        <p className="max-w-prose font-body text-body-md text-text-muted">{description}</p>
      ) : null}

      {/*
        The route back. §5.4 requires it, so it is not conditional — if a caller
        passes nothing the gap is visible in review rather than silently shipped.
      */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        {action}
        {secondaryAction}
      </div>
    </div>
  );
}
