import type { Metadata } from 'next';

import { SignedOut } from '@/features/account/signed-out.tsx';

/**
 * `/account/addresses` — §18.3: "saved addresses, **including saved gift
 * recipients with their occasions**."
 *
 * The clause after the comma is what makes this a gifting feature rather than a
 * convenience. An address book of places is ordinary; an address book of
 * *people*, each with the occasion they were sent something for, is what §18.3's
 * Phase 2 occasion reminders are built on — so the shape of this page decides
 * whether that row is a feature or a migration.
 */
export const metadata: Metadata = { title: 'Addresses' };

export default function AccountAddressesPage() {
  return (
    <div>
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Saved addresses</h1>
      <div className="mt-8">
        <SignedOut wanted="Your saved addresses and gift recipients" />
      </div>
      <p className="mt-8 max-w-[60ch] font-body text-body-sm text-text-muted">
        Checkout does not need an account — enter an address once and we will use it for that order.
      </p>
    </div>
  );
}
