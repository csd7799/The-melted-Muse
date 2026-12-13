import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { shopPath } from '@/lib/url/routes.ts';

/**
 * What every account page shows when there is no customer session.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THERE IS NO SIGN-IN FORM ON THIS PAGE
 *
 * Customer authentication is roadmap **E7** — `TECHNICAL_ARCHITECTURE.md` §14
 * specifies it (email plus Argon2id password or email OTP, HttpOnly cookie,
 * rotating refresh, breach-list check on set) and none of it is built. A form
 * here would collect a password and post it nowhere, which is worse than no
 * form by a wide margin: it teaches a customer to type their password into a
 * page that does not authenticate.
 *
 * So the page says what the account is for, states plainly that sign-in is not
 * open yet, and gives the two routes that genuinely work today — the links in
 * the order emails, and a message to a person.
 *
 * THE PROOF ROUTE IS THE ONE THAT MATTERS, AND IT NEVER NEEDED THIS PAGE
 *
 * §14.5 and DECISIONS.md D6: proof approval happens through a signed,
 * single-purpose, expiring link that "carries no session" and arrives by email
 * and WhatsApp. §18.3 calls the account "the primary place a customer approves a
 * design", but the token link is the path that works without one — which is why
 * a customer who cannot sign in today is still not blocked from the one action
 * the production pipeline waits on.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.3 Customer account
 * @see §14.5, DECISIONS.md D6 — approval by signed link, no login
 * @see IMPLEMENTATION_ROADMAP.md E7 — customer authentication
 */

export interface SignedOutProps {
  /** What the customer was trying to reach, in their words. */
  readonly wanted: string;
}

export function SignedOut({ wanted }: SignedOutProps) {
  return (
    <EmptyState
      title="Accounts are not open yet"
      description={`${wanted} will live here once sign-in is switched on. Until then, everything you need arrives by email and WhatsApp — including your proof link, which never needs a login.`}
      headingLevel={2}
      action={
        CONTACT_CHANNELS.whatsapp.href !== undefined ? (
          <a href={CONTACT_CHANNELS.whatsapp.href}>
            <Button variant="primary">{CONTACT_CHANNELS.whatsapp.action}</Button>
          </a>
        ) : (
          <a href={CONTACT_CHANNELS.email.href}>
            <Button variant="primary">{CONTACT_CHANNELS.email.action}</Button>
          </a>
        )
      }
      secondaryAction={
        <a href={shopPath()}>
          <Button variant="text">Back to the shop</Button>
        </a>
      }
    />
  );
}
