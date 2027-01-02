'use client';

import Image from 'next/image';
import { useState } from 'react';

import { Modal } from '@tmm/ui/modal';

import { PRIMARY_NAV } from '@/features/navigation/primary-nav.ts';

/**
 * The site header (§9.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE NAVIGATION, RENDERED TWICE, ANNOUNCED ONCE
 *
 * The desktop menu and the mobile drawer are the same `PRIMARY_NAV` data. Both
 * are in the DOM at every width — that is how a CSS-only breakpoint works — so
 * without care a screen reader meets the whole menu twice and a keyboard user
 * tabs through ten items to reach the page.
 *
 * The drawer's contents only exist while it is open (Radix unmounts a closed
 * dialog), so there is no duplicate to hide. The trigger is `lg:hidden` and the
 * desktop list is `hidden lg:flex`, and `hidden` is the correct tool here
 * precisely because it removes the element from the accessibility tree — the
 * opposite of the rule for a skip link.
 *
 * WHY THE TOP-LEVEL ITEMS ARE LINKS AND NOT DISCLOSURE BUTTONS
 *
 * §19 makes mobile the default, and on touch there is no hover to reveal a
 * submenu. A top-level item that only opens a panel is a dead end for the
 * majority of visitors; every one of these goes somewhere real, and the
 * children are an accelerator rather than the only route in.
 *
 * On desktop the children appear on hover AND on focus-within, so the panel is
 * reachable by keyboard rather than existing only for a mouse (§33.1).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.1 Primary navigation · §9.3 URL structure · §19 mobile-first
 */

const TOP_LEVEL_LINK =
  'inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md px-3 ' +
  'font-body text-body-md text-text-body ' +
  'hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

const PANEL_LINK =
  'block rounded-md px-3 py-2 font-body text-body-sm text-text-body ' +
  'hover:bg-border-subtle hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep';

export function SiteHeader() {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-page/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:py-3">
        {/*
          The logo lockup, linking home. The alt text is the site name, so a
          screen reader and a crawler still get the highest-value string here.
        */}
        <a
          href="/"
          className="shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page"
        >
          <Image
            src="/brand/wordmark.png"
            alt="The Muse Studio"
            width={1201}
            height={195}
            className="h-7 w-auto sm:h-8"
          />
        </a>

        {/* Desktop: the five items, each with a hover/focus panel. */}
        <nav aria-label="Primary" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {PRIMARY_NAV.map((item) => (
              <li key={item.label} className="group relative">
                <a href={item.href} className={TOP_LEVEL_LINK}>
                  {item.label}
                </a>

                {/*
                  `group-focus-within` alongside `group-hover` is what makes this
                  keyboard-reachable. `invisible` rather than `hidden` so the
                  links stay focusable as the user tabs into them — this is the
                  case where removing it from the tree would break the thing.

                  Rendered only when there is something to put in it. An item
                  with no children is a plain link, and an empty panel would open
                  a bordered box holding nothing on hover.
                */}
                {item.children.length > 0 && (
                  <div
                    className={
                      'invisible absolute left-0 top-full z-30 w-60 rounded-md border border-border-subtle bg-surface-card p-2 opacity-0 shadow-raised ' +
                      'transition-opacity duration-[var(--tmm-duration-micro)] ease-movement motion-reduce:transition-none ' +
                      'group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100'
                    }
                  >
                    <ul>
                      {item.children.map((child) => (
                        <li key={child.href}>
                          <a href={child.href} className={PANEL_LINK}>
                            {child.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </nav>

        {/* Actions: Shopping Bag & Mobile Menu */}
        <div className="flex items-center gap-1 sm:gap-2">
          <a
            href="/cart"
            aria-label="Shopping bag"
            className={
              'inline-flex min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)] items-center justify-center gap-2 rounded-md px-3 ' +
              'font-body text-body-md text-text-body ' +
              'hover:text-text-heading ' +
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
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
              <path d="M3 6h18" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <span className="hidden sm:inline">Bag</span>
          </a>

          {/*
            Mobile: a drawer. §19 — "filters, sort, and cart open as bottom
            sheets, not as full-page navigations", and the same reasoning applies
            to the menu: a full-page nav loses the customer's place.
          */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            className={
              'inline-flex min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)] items-center justify-center gap-2 rounded-md px-3 ' +
              'font-body text-body-md text-text-body lg:hidden ' +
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
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            {/* A label, not a bare icon — §5.5 applies to controls as much as to
                status colours, and "hamburger" is learned, not universal. */}
            Menu
          </button>
        </div>
      </div>

      <Modal
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title="Menu"
        description="Browse candles, crochet and hampers, read about the workshop, or get help with an order."
        presentation="drawer"
        closeLabel="Close menu"
      >
        <nav aria-label="Primary">
          <div className="border-b border-border-subtle py-3">
            <a
              href="/cart"
              className="flex items-center justify-between rounded-md px-1 py-2 font-display text-heading-sm text-text-heading outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
            >
              <span>Shopping Bag</span>
              <span className="font-body text-body-sm font-medium text-brand-amber-deep">
                View cart →
              </span>
            </a>
          </div>
          {PRIMARY_NAV.map((item) => (
            <div key={item.label} className="border-b border-border-subtle py-3 last:border-b-0">
              <a
                href={item.href}
                className="block rounded-md px-1 py-2 font-display text-heading-sm text-text-heading outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
              >
                {item.label}
              </a>
              {item.children.length > 0 && (
                <ul className="mt-1">
                  {item.children.map((child) => (
                    <li key={child.href}>
                      <a href={child.href} className={PANEL_LINK}>
                        {child.label}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </nav>
      </Modal>
    </header>
  );
}
