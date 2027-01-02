import type { Metadata } from 'next';

import { SignedOut } from '@/features/account/signed-out.tsx';

/**
 * `/account/designs` — §18.3: "saved designs. Reorder a personalised item
 * without rebuilding it — **a strong repeat-purchase driver for this
 * catalogue**."
 *
 * §14.2 already allows a guest design (`design.customer_id` is nullable), and
 * §30.3's retention job purges an unattached one after thirty days. So the
 * interesting behaviour here is not "list the designs" — it is what happens at
 * the boundary of that purge, and a customer who signs in on day thirty-one
 * should be told their draft expired rather than shown an empty list.
 */
export const metadata: Metadata = { title: 'Saved designs' };

export default function AccountDesignsPage() {
  return (
    <div>
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Saved designs</h1>
      <div className="mt-8">
        <SignedOut wanted="The designs you have saved" />
      </div>
      <p className="mt-8 max-w-[60ch] font-body text-body-sm text-text-muted">
        Designs you have not ordered are kept for thirty days and then deleted — your uploads are
        yours, and we do not hold on to them longer than we need to.
      </p>
    </div>
  );
}
