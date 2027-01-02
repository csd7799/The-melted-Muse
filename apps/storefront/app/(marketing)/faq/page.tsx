import type { Metadata } from 'next';

import { Accordion } from '@tmm/ui/accordion';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { FAQ_GROUPS } from '@/lib/content/faq.ts';

/**
 * `/faq` — §9.2's "Contact / FAQ", the FAQ half.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * AN ACCORDION, WITH EVERY ANSWER IN THE HTML
 *
 * §9.2 asks for an accordion and §25.1 requires the content in the server-
 * rendered payload. Those are compatible — a `<details>`-backed accordion has
 * every answer in the DOM whether or not it is open — and they are not
 * compatible with the version that fetches an answer when a panel is expanded,
 * which is how an FAQ ends up ranking for nothing.
 *
 * `@tmm/ui`'s `Accordion` is the §5.4 component, so the keyboard behaviour and
 * the focus handling are settled once rather than per page.
 *
 * NO `FAQPage` STRUCTURED DATA — §25.2 PUTS IT IN PHASE 2
 *
 * Deliberate rather than forgotten. The markup has to match the rendered answers
 * exactly or it is a manual-action risk, and `lib/content/faq.ts` exists so that
 * when it is added there is one source for both. Adding it now, before there is
 * a generator, would create the second copy the whole arrangement avoids.
 *
 * THE CONTACT ROUTE IS AT THE TOP AS WELL AS THE BOTTOM
 *
 * A customer who does not find their question in the first group should not have
 * to scroll past twelve they do not care about to find a person.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Contact / FAQ
 * @see §25.1 Content in the initial HTML
 * @see §25.2 FAQPage is Phase 2
 */

export const metadata: Metadata = {
  title: 'Frequently asked questions',
  description:
    'Delivery dates, how the proof step works, what can be printed, cancellations and GST invoices — the questions people ask before their first order.',
  alternates: { canonical: '/faq' },
};

const ANSWER_LINK =
  'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md ' +
  'font-body text-body-sm text-text-body underline underline-offset-4 ' +
  'hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep';

export default function FaqPage() {
  return (
    <div className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Questions people ask</h1>
      <p className="mt-3 font-body text-body-lg text-text-body">
        Mostly about dates and about what happens if the name comes out wrong. If yours is not here,{' '}
        {CONTACT_CHANNELS.whatsapp.href !== undefined ? (
          <>
            <a href={CONTACT_CHANNELS.whatsapp.href} className={ANSWER_LINK}>
              message us on WhatsApp
            </a>{' '}
            — {CONTACT_CHANNELS.whatsapp.availability.toLowerCase()}
          </>
        ) : (
          <>
            <a href={CONTACT_CHANNELS.email.href} className={ANSWER_LINK}>
              email {CONTACT_CHANNELS.email.address}
            </a>{' '}
            — {CONTACT_CHANNELS.email.availability.toLowerCase()}
          </>
        )}
      </p>

      {FAQ_GROUPS.map((group) => (
        <section key={group.heading} className="mt-10">
          <h2 className="font-display text-heading-md text-text-heading">{group.heading}</h2>

          <div className="mt-4">
            <Accordion
              headingLevel={3}
              items={group.entries.map((entry) => ({
                // `value` is the panel's DOM id, so it doubles as a deep link
                // target — a support reply can send someone to `/faq#cancel`.
                value: entry.id,
                title: entry.question,
                content: (
                  <>
                    <p className="font-body text-body-md text-text-body">{entry.answer}</p>
                    {entry.link === undefined ? null : (
                      <p className="mt-3">
                        <a href={entry.link.href} className={ANSWER_LINK}>
                          {entry.link.label}
                          <span aria-hidden="true"> →</span>
                        </a>
                      </p>
                    )}
                  </>
                ),
              }))}
            />
          </div>
        </section>
      ))}

      <section className="mt-12 border-t border-border-subtle pt-8">
        <h2 className="font-display text-heading-md text-text-heading">Still stuck?</h2>
        <p className="mt-3 font-body text-body-md text-text-body">
          {CONTACT_CHANNELS.whatsapp.href !== undefined ? (
            <>
              <a href={CONTACT_CHANNELS.whatsapp.href} className={ANSWER_LINK}>
                WhatsApp
              </a>{' '}
              is fastest — {CONTACT_CHANNELS.whatsapp.availability.toLowerCase()} Or write to{' '}
            </>
          ) : (
            <>Write to </>
          )}
          <a href={CONTACT_CHANNELS.email.href} className={ANSWER_LINK}>
            {CONTACT_CHANNELS.email.address}
          </a>
          ; {CONTACT_CHANNELS.email.availability.toLowerCase()}
        </p>
      </section>
    </div>
  );
}
