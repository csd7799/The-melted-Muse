import { ACCOUNT_ROWS, PHASE_1_ACCOUNT_ROWS } from '@/features/account/sections.ts';
import { SignedOut } from '@/features/account/signed-out.tsx';

/**
 * `/account` — the overview (§18.3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE OVERVIEW IS NOT A DASHBOARD
 *
 * §18.3's table has no "overview" row, and inventing one full of statistics
 * would be the version of this page that exists because other sites have one.
 * What it does is name the four Phase 1 rows with the sentence §18.3 gives each,
 * so a customer arriving here knows what the account is for before clicking.
 *
 * The deferred rows are shown too, marked as such. That is a deliberate choice
 * about honesty rather than a placeholder: a customer looking for a wishlist
 * finds out in one glance that it does not exist, instead of hunting through
 * four pages for it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export default function AccountOverviewPage() {
  const deferred = ACCOUNT_ROWS.filter((row) => row.phase === 2);

  return (
    <div>
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Your account</h1>

      <div className="mt-8">
        <SignedOut wanted="Your orders, proofs, addresses and saved designs" />
      </div>

      <section aria-labelledby="what-lives-here" className="mt-12">
        <h2 id="what-lives-here" className="font-display text-heading-md text-text-heading">
          What will live here
        </h2>
        <dl className="mt-4 flex flex-col gap-4">
          {PHASE_1_ACCOUNT_ROWS.map((row) => (
            <div key={row.id}>
              <dt className="font-body text-body-md font-medium text-text-heading">
                <a
                  href={row.href}
                  className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                >
                  {row.label}
                </a>
              </dt>
              <dd className="font-body text-body-sm text-text-muted">{row.note}</dd>
            </div>
          ))}
        </dl>
      </section>

      {deferred.length === 0 ? null : (
        <section aria-labelledby="later" className="mt-10 border-t border-border-subtle pt-6">
          <h2 id="later" className="font-display text-heading-sm text-text-heading">
            Coming later
          </h2>
          <ul className="mt-3 flex flex-col gap-1 font-body text-body-sm text-text-muted">
            {deferred.map((row) => (
              <li key={row.id}>{row.label}</li>
            ))}
          </ul>
          {/*
            §18.3's one prohibition, stated to the customer rather than only to
            us: "saved payment methods — not stored by us under any
            circumstances." A customer who wonders why is owed the reason, and it
            is a reason that builds trust rather than costing it.
          */}
          <p className="mt-4 max-w-[60ch] font-body text-body-sm text-text-muted">
            We will never store your card. Card details stay with our payment provider, tokenised —
            we could not show them to you here even if we wanted to.
          </p>
        </section>
      )}
    </div>
  );
}
