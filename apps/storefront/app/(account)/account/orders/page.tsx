import type { Metadata } from 'next';

import { SignedOut } from '@/features/account/signed-out.tsx';

/**
 * `/account/orders` — §18.3's first Phase 1 row.
 *
 * "Order history and tracking — live courier status, invoice download, reorder
 * in one tap."
 *
 * All three depend on E7's customer session and E8's order surface, so the page
 * is its signed-out state today. It exists as a route because the footer links
 * to it as "Track your order" and because §25.1 blocks `/account/*` in
 * robots.txt — a link into a 404 is a worse first impression than a link into an
 * honest "not yet".
 */
export const metadata: Metadata = { title: 'Orders' };

export default function AccountOrdersPage() {
  return (
    <div>
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Orders and tracking</h1>
      <div className="mt-8">
        <SignedOut wanted="Your order history, courier tracking and invoices" />
      </div>
      <p className="mt-8 max-w-[60ch] font-body text-body-sm text-text-muted">
        Every order sends a confirmation email with a link that works without signing in, and a
        tracking link follows the moment the parcel is handed to the courier.
      </p>
    </div>
  );
}
