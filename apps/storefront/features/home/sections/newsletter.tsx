import { Button } from '@tmm/ui/button';

/*
 * `lib/`, not `features/content/`. §4.1: "`features/a` may **never** import from
 * `features/b` — shared code moves up." The contact channels are read by the
 * home page, the contact page, the FAQ and the checkout's trust row, so they are
 * exactly the shared thing that rule is about.
 */
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';

import { NEWSLETTER } from '../content.ts';

import { HomeSection } from './home-section.tsx';

/**
 * Section 11 — newsletter signup (§10.1).
 *
 * "Email capture with a **specific incentive**, placed after trust has been
 * built rather than before."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE INCENTIVE IS THE SECTION. "SUBSCRIBE TO OUR NEWSLETTER" IS NOT ONE.
 *
 * §10.1's word is "specific", and the offer here is a date rather than a
 * discount: subscribers get the festive drop a week early and the delivery
 * cut-offs in writing. That is something the business can deliver at zero
 * marginal cost, unlike a percentage it would have to fund on every order.
 *
 * WHY THIS IS A CHANNEL LINK AND NOT A FORM — A DELIBERATE DEVIATION
 *
 * §10.1 says "email capture", which means a field and a button. There is
 * nowhere for that address to go: §23's messaging tier and the marketing list
 * are roadmap **E10**, and `consent_record` (§30.3) is specified but not built.
 *
 * A form posting to an endpoint that discards the address is worse than no
 * form. It shows a confirmation for a subscription that does not exist, and it
 * collects personal data with no consent record behind it — which is not a
 * missing feature but a §30.3 problem, since the whole point of that table is
 * that consent is "data, not a boolean" and must carry a timestamp, a source and
 * a version.
 *
 * So the section ships the incentive and two channels that genuinely reach a
 * person today. When E10 lands, this becomes the form §10.1 asks for, the copy
 * stays, and the consent sentence below becomes the recorded `source` text.
 *
 * §30.3 — the sentence a subscriber would be agreeing to is shown here rather
 * than hidden behind a link, because a consent record that cannot say what was
 * agreed to is not a consent record.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §10.1 Section 11
 * @see §30.3 Consent records
 * @see IMPLEMENTATION_ROADMAP.md E10 — the messaging tier this waits on
 */
export function Newsletter() {
  return (
    <HomeSection id="newsletter" heading={NEWSLETTER.heading}>
      <div className="rounded-md border border-border-subtle bg-surface-card p-6 lg:p-8">
        <p className="max-w-[55ch] font-body text-body-md text-text-body">{NEWSLETTER.incentive}</p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {CONTACT_CHANNELS.whatsapp.href !== undefined ? (
            <>
              <a href={CONTACT_CHANNELS.whatsapp.href} className="rounded-md outline-none">
                <Button variant="primary">{CONTACT_CHANNELS.whatsapp.action}</Button>
              </a>
              <a
                href={`mailto:${CONTACT_CHANNELS.email.address}?subject=${encodeURIComponent('Add me to the festive list')}`}
                className={
                  'inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md px-3 ' +
                  'font-body text-body-md text-text-body underline underline-offset-4 ' +
                  'hover:text-text-heading ' +
                  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
                  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-card'
                }
              >
                Or email {CONTACT_CHANNELS.email.address}
              </a>
            </>
          ) : (
            <a
              href={`mailto:${CONTACT_CHANNELS.email.address}?subject=${encodeURIComponent('Add me to the festive list')}`}
              className="rounded-md outline-none"
            >
              <Button variant="primary">Email {CONTACT_CHANNELS.email.address}</Button>
            </a>
          )}
        </div>

        <p className="mt-4 max-w-[55ch] font-body text-body-sm text-text-muted">
          {NEWSLETTER.consentNote}
        </p>
      </div>
    </HomeSection>
  );
}
