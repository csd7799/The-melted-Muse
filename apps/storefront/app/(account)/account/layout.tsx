import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { PHASE_1_ACCOUNT_ROWS } from '@/features/account/sections.ts';
import { accountPath } from '@/lib/url/routes.ts';

/**
 * The account shell (§18.3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE NAVIGATION IS THE §18.3 TABLE, FILTERED TO PHASE 1
 *
 * Not a hand-written list of four links. `sections.ts` holds §18.3's rows with
 * their phases and `sections.test.ts` gates them, so a Phase 2 row cannot appear
 * in this menu by being typed here, and a Phase 1 row cannot be forgotten.
 *
 * `robots` IS SET ON THE LAYOUT, WHICH COVERS EVERY PAGE UNDER IT
 *
 * §25.1's robots.txt blocks `/account`, and a directive in the layout means a
 * new account page inherits `noindex` rather than needing to remember it. That
 * matters more here than anywhere else in the site: these pages carry a
 * customer's addresses and their orders, and the one that forgets is the one
 * that ends up in a search result.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.3 Customer account
 * @see §25.1 robots.txt blocks account pages
 */

export const metadata: Metadata = {
  title: { default: 'Your account', template: '%s · Your account' },
  robots: { index: false, follow: false },
};

const LINK =
  'flex min-h-[var(--tmm-target-recommended)] items-center rounded-md px-3 ' +
  'font-body text-body-md text-text-body ' +
  'hover:bg-border-subtle hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

export default function AccountLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="lg:grid lg:grid-cols-[16rem_1fr] lg:gap-10">
        <nav aria-label="Your account" className="mb-8 lg:mb-0">
          <h2 className="font-display text-heading-sm text-text-heading">Your account</h2>
          <ul className="mt-3 flex flex-col">
            <li>
              <a href={accountPath()} className={LINK}>
                Overview
              </a>
            </li>
            {PHASE_1_ACCOUNT_ROWS.map((row) => (
              <li key={row.id}>
                <a href={row.href ?? accountPath()} className={LINK}>
                  {row.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="lg:min-w-0">{children}</div>
      </div>
    </div>
  );
}
