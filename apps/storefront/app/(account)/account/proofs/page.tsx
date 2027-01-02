import type { Metadata } from 'next';

import { SignedOut } from '@/features/account/signed-out.tsx';

/**
 * `/account/proofs` — §18.3: "the account is the **primary place** a customer
 * approves a design (§14.5)."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE PAGE WHOSE ABSENCE COSTS NOTHING, AND THE REASON IS DECISION D6
 *
 * §18.3 makes this the primary approval surface, which would normally make it
 * the most urgent page in the account. It is not, because approval was
 * deliberately designed never to require one: DECISIONS.md **D6** — "proof
 * approval links carry no session: signed, single-purpose, expiring tokens, one
 * order, one action, revoked on use", and §14.5 sends them by email *and*
 * WhatsApp.
 *
 * That decision exists because the link "arrives by WhatsApp on a phone the
 * customer has never logged in on, and putting it behind a login would cost the
 * approval rate the whole pipeline depends on". So the account is the primary
 * *place*, and the token is the primary *path* — and the path is the one that is
 * built (`/proof/[token]`, E5.6).
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const metadata: Metadata = { title: 'Proofs' };

export default function AccountProofsPage() {
  return (
    <div>
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Proofs to approve</h1>
      <div className="mt-8">
        <SignedOut wanted="Proofs waiting for your approval" />
      </div>
      <p className="mt-8 max-w-[60ch] font-body text-body-sm text-text-muted">
        You never need an account to approve a proof. The link we send by email and WhatsApp opens
        it directly, works once, and expires — which is deliberate, because it arrives on whichever
        phone you happen to be holding.
      </p>
    </div>
  );
}
