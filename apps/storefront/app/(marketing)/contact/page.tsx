import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { FAQ_GROUPS } from '@/lib/content/faq.ts';

/**
 * `/contact` — §9.2's "Contact / FAQ", the contact half.
 *
 * "Support and trust. Form, WhatsApp link, shipping and returns policy, FAQ
 * accordion."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A DELIBERATE DEVIATION: THERE IS NO FORM HERE, AND THERE SHOULD NOT BE ONE YET
 *
 * §9.2 lists a form first. There is nowhere for a submission to go: §23's
 * messaging tier and the `notification_log` it writes to are roadmap **E10**, and
 * no store endpoint accepts a support message.
 *
 * A contact form that posts to a route which discards the message is the worst
 * outcome available on this page. It shows "thank you, we will be in touch" to a
 * customer who will not be contacted — and the people most likely to use it are
 * the ones with a problem, so the failure lands on exactly the customers who
 * cannot afford it. §6.1's rule against manufactured claims covers a
 * confirmation message as much as a scarcity badge.
 *
 * So the page ships the channels that genuinely reach a person today, and it
 * ships them with §23.1's response expectations attached rather than as bare
 * links — "message us" with no indication of when anyone replies is the version
 * that makes a customer message three times.
 *
 * The form arrives with E10, at which point it becomes the primary route and
 * these stay as the fast ones.
 *
 * WHY THE FAQ IS SUMMARISED RATHER THAN REPEATED
 *
 * §9.2 asks for the accordion on this page too. Rendering the whole of it twice
 * would be two pages competing for the same queries (§25.3) and two copies to
 * keep in step. The three questions that most often turn out to be what someone
 * was about to write in are linked instead.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Contact / FAQ
 * @see §23.1 Channel strategy — WhatsApp is primary in this market
 * @see IMPLEMENTATION_ROADMAP.md E10 — the messaging tier
 */

export const metadata: Metadata = {
  title: 'Contact us',
  description:
    'Message The Muse Studio on Instagram or by email. Order questions, proof changes, delivery dates and bulk enquiries — answered by the people who make the candles.',
  alternates: { canonical: '/contact' },
};

const LINK =
  'rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep';

/** The three questions most often asked in a first message. */
const COMMON = FAQ_GROUPS.flatMap((group) => group.entries).filter((entry) =>
  ['when', 'proof', 'cancel'].includes(entry.id),
);

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Talk to us</h1>
      <p className="mt-3 font-body text-body-lg text-text-body">
        There is no call centre. Messages reach the people who make the pieces, so a reply can take a
        little while.
      </p>

      <section aria-labelledby="channels" className="mt-10">
        <h2 id="channels" className="sr-only">
          How to reach us
        </h2>

        <div className="flex flex-col gap-4">
          {CONTACT_CHANNELS.whatsapp.href !== undefined ? (
            <div className="rounded-md border border-border-strong bg-surface-card p-5">
              <h3 className="font-display text-heading-sm text-text-heading">
                {CONTACT_CHANNELS.whatsapp.label} — fastest
              </h3>
              <p className="mt-2 font-body text-body-sm text-text-muted">
                {CONTACT_CHANNELS.whatsapp.availability}
              </p>
              <a
                href={CONTACT_CHANNELS.whatsapp.href}
                className="mt-4 inline-block rounded-md outline-none"
              >
                <Button variant="primary">{CONTACT_CHANNELS.whatsapp.action}</Button>
              </a>
            </div>
          ) : null}

          <div className="rounded-md border border-border-strong bg-surface-card p-5">
            <h3 className="font-display text-heading-sm text-text-heading">
              {CONTACT_CHANNELS.instagram.label} {CONTACT_CHANNELS.instagram.handle}
            </h3>
            <p className="mt-2 font-body text-body-sm text-text-muted">
              {CONTACT_CHANNELS.instagram.availability}
            </p>
            <a
              href={CONTACT_CHANNELS.instagram.href}
              className="mt-4 inline-block rounded-md outline-none"
            >
              <Button variant="primary">{CONTACT_CHANNELS.instagram.action}</Button>
            </a>
          </div>

          <div
            className={
              CONTACT_CHANNELS.whatsapp.href === undefined
                ? 'rounded-md border border-border-strong bg-surface-card p-5'
                : 'rounded-md border border-border-subtle bg-surface-card p-5'
            }
          >
            <h3 className="font-display text-heading-sm text-text-heading">
              {CONTACT_CHANNELS.email.label}
            </h3>
            <p className="mt-2 font-body text-body-sm text-text-muted">
              {CONTACT_CHANNELS.email.availability} Best for anything with an attachment — a
              photograph of a damaged parcel, or artwork for a bulk order.
            </p>
            <p className="mt-3 font-body text-body-md">
              <a href={CONTACT_CHANNELS.email.href} className={LINK}>
                {CONTACT_CHANNELS.email.address}
              </a>
            </p>
          </div>

          <div className="rounded-md border border-border-subtle bg-surface-card p-5">
            <h3 className="font-display text-heading-sm text-text-heading">
              {CONTACT_CHANNELS.postal.label}
            </h3>
            {/*
              §30.4 requires a published business address. `<address>` is the
              right element and `not-italic` because the browser default italic
              makes a postal address harder to read, not more formal.
            */}
            <address className="mt-2 not-italic font-body text-body-sm text-text-body">
              {CONTACT_CHANNELS.postal.lines.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
            <p className="mt-2 font-body text-body-sm text-text-muted">
              {CONTACT_CHANNELS.postal.note}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="before" className="mt-12">
        <h2 id="before" className="font-display text-heading-md text-text-heading">
          Three things people usually write in about
        </h2>
        <dl className="mt-4 flex flex-col gap-5">
          {COMMON.map((entry) => (
            <div key={entry.id}>
              <dt className="font-body text-body-md font-medium text-text-heading">
                {entry.question}
              </dt>
              <dd className="mt-1 font-body text-body-sm text-text-body">
                {entry.answer}{' '}
                {entry.link === undefined ? null : (
                  <a href={entry.link.href} className={LINK}>
                    {entry.link.label}
                  </a>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 font-body text-body-sm text-text-muted">
          <a href="/faq" className={LINK}>
            The full FAQ
          </a>{' '}
          ·{' '}
          <a href="/shipping" className={LINK}>
            Shipping and delivery
          </a>{' '}
          ·{' '}
          <a href="/refunds" className={LINK}>
            Cancellations and refunds
          </a>
        </p>
      </section>
    </div>
  );
}
