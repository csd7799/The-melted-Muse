'use client';

import { useState, type ReactNode } from 'react';

import { Modal } from '@tmm/ui/modal';

/**
 * §19 — "filters, sort, and cart open as **bottom sheets**, not as full-page
 * navigations."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONLY CLIENT COMPONENT ON A LISTING PAGE, AND IT HOLDS NO FILTER STATE
 *
 * Everything inside this drawer is server-rendered and passed as `children`:
 * the facet links, the counts, the sort links. This component owns exactly one
 * boolean — is the sheet open — and nothing else. That is what keeps §29.2's
 * 150 KB category budget spendable on the page rather than on the filters.
 *
 * The consequence worth stating: activating a filter inside the sheet is a
 * navigation, so the sheet closes because the page changed, not because
 * anything here closed it. There is no state to preserve across that navigation
 * — the URL *is* the state — which is the second dividend of §12's decision to
 * put filters in search params.
 *
 * WHY THE PANEL IS NOT DUPLICATED IN THE DOM
 *
 * Radix unmounts a closed dialog, so the drawer's contents exist only while it
 * is open. The desktop sidebar is `hidden lg:block`, and `hidden` is correct
 * there precisely because it removes the element from the accessibility tree —
 * the same reasoning `SiteHeader` records for the navigation. A screen reader
 * therefore meets one facet panel at every width, never two.
 *
 * `lg:hidden` on the trigger: above `lg` the sidebar is permanently visible and
 * a button that opens a copy of what is already on screen is worse than no
 * button.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface FilterDrawerProps {
  /** How many filters are applied. Shown on the trigger so it is legible closed. */
  readonly appliedCount: number;
  /** The server-rendered facet panel and sort links. */
  readonly children: ReactNode;
}

export function FilterDrawer({ appliedCount, children }: FilterDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        aria-expanded={open}
        className={
          'inline-flex min-h-[var(--tmm-target-recommended)] w-full items-center justify-center gap-2 ' +
          'rounded-md border border-border-strong bg-surface-card px-4 ' +
          'font-body text-body-md text-text-heading ' +
          'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
          'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page'
        }
      >
        <svg
          width={20}
          height={20}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        {/*
          The count is in the button's text rather than in a coloured dot. §5.5:
          never signal with colour alone — and a customer arriving from a shared
          link needs to know three filters are already on before they wonder why
          the grid is short.
        */}
        Filter and sort
        {appliedCount > 0 ? (
          <span className="font-medium">
            ({appliedCount}
            <span className="sr-only"> filters applied</span>)
          </span>
        ) : null}
      </button>

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Filter and sort"
        description="Narrow these products by occasion, recipient, mood and budget."
        presentation="drawer"
        closeLabel="Close filters"
      >
        {children}
      </Modal>
    </div>
  );
}
