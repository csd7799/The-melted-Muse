'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { getCartCount } from '@/lib/cart/actions.ts';

/**
 * The header's cart link and its count (§9.1, §18.1, roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A LINK FIRST, A COUNT SECOND
 *
 * The anchor renders immediately and works with no JavaScript at all. The number
 * arrives after hydration, from a server action — `getCartCount`'s own note
 * explains why it is fetched rather than server-rendered: reading the cart
 * cookie in the root layout would opt every route out of static rendering,
 * including the PDP that §25.1 requires to be cached.
 *
 * That ordering is the accessibility answer as well as the performance one. The
 * count is a status, not a control; a customer who never receives it can still
 * reach their cart, which is the thing that must not depend on a fetch.
 *
 * THE COUNT IS ANNOUNCED ONCE, INSIDE THE LINK'S NAME
 *
 * Not as a separate `aria-live` region. A live region would announce "1 item, 2
 * items" over whatever the customer is reading each time they add something,
 * which is precisely the pattern that makes people turn a screen reader's
 * verbosity down. The number is part of the link's accessible name instead, so
 * it is there when they go looking for it — and the toast in the Add to cart
 * zone is what confirms the action at the moment it happens.
 *
 * WHY IT REFETCHES ON `pathname`
 *
 * Adding to the cart calls `revalidatePath('/', 'layout')`, which re-renders the
 * server components — but this is a client component holding its own state, so
 * it does not participate in that. Refetching on navigation keeps it honest at
 * the points a customer would notice it being wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const LINK =
  'relative inline-flex min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)] ' +
  'items-center justify-center gap-2 rounded-md px-3 ' +
  'font-body text-body-md text-text-body ' +
  'hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

export function CartBadge() {
  const [count, setCount] = useState<number | undefined>(undefined);
  const pathname = usePathname();

  useEffect(() => {
    let current = true;

    getCartCount()
      .then((value) => {
        // The guard is the point: a customer who navigates away mid-flight would
        // otherwise get a setState on an unmounted component, and — worse — a
        // slow first response could land after a fast second one and show a
        // stale count.
        if (current) setCount(value);
      })
      .catch(() => {
        // Deliberately silent. The badge is decoration on a working link; an
        // error toast because a count did not load would be noise about
        // something the customer did not ask for.
      });

    return () => {
      current = false;
    };
  }, [pathname]);

  const label =
    count === undefined
      ? 'Cart'
      : count === 0
        ? 'Cart, empty'
        : `Cart, ${String(count)} ${count === 1 ? 'item' : 'items'}`;

  return (
    <a href="/cart" className={LINK} aria-label={label}>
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
        <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.55L21 8H6" />
        <circle cx="10" cy="20" r="1" />
        <circle cx="18" cy="20" r="1" />
      </svg>

      {/*
        The word, not only the icon. §5.5's "never signal with colour alone"
        generalises to controls: a bare trolley glyph is learned rather than
        universal, and this is the same reasoning the Menu button already uses.
      */}
      <span aria-hidden="true">Cart</span>

      {count === undefined || count === 0 ? null : (
        <span
          aria-hidden="true"
          className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-amber-deep px-1.5 font-body text-body-sm text-surface-page"
        >
          {count}
        </span>
      )}
    </a>
  );
}
