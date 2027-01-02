import type { Policy } from '@/lib/content/policies.ts';
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';

/**
 * The shared rendering for §9.2's policy pages.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CONTENTS LIST AND A DATE, BECAUSE THESE ARE READ UNDER PRESSURE
 *
 * Nobody browses a refund policy. They arrive at it having been charged for
 * something, or having changed their mind, or having received a broken jar — and
 * they are looking for one paragraph. A wall of prose makes them read all of it
 * to find out whether it says what they hope.
 *
 * So each section has a heading, an anchor and an entry in a contents list at
 * the top. The anchors are stable (`policies.ts` owns them, `policies.test.ts`
 * checks they are unique) because a support reply saying "see /refunds#handover"
 * is the fastest resolution available to either side.
 *
 * The date is at the top rather than in fine print at the bottom. A policy
 * without a visible date is one a customer cannot tell has changed since they
 * ordered — which is exactly the question they ask when they disagree with it.
 *
 * A ROUTE TO A PERSON AT THE END
 *
 * §33.2's rule generalised: state the problem and the remedy. Every one of these
 * documents ends with a way to reach somebody, because a policy that answers a
 * question incompletely and offers no follow-up is where a customer decides to
 * dispute the charge instead.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface PolicyPageProps {
  readonly policy: Policy;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function PolicyPage({ policy }: PolicyPageProps) {
  return (
    /*
     * 70ch, not the 6xl the catalogue pages use. §5.2's readable measure is a
     * property of prose, and these are the longest continuous prose on the site.
     */
    <article className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">{policy.title}</h1>
      <p className="mt-3 font-body text-body-lg text-text-body">{policy.summary}</p>
      <p className="mt-2 font-body text-body-sm text-text-muted">
        Last updated{' '}
        <time dateTime={policy.lastUpdated}>
          {DATE_FORMAT.format(new Date(`${policy.lastUpdated}T00:00:00Z`))}
        </time>
      </p>

      {/*
        Rendered only when there is more than one section — a contents list of
        one entry is a link to the paragraph directly underneath it.
      */}
      {policy.sections.length > 1 ? (
        <nav aria-labelledby="contents" className="mt-8 rounded-md bg-border-subtle p-4">
          <h2 id="contents" className="font-display text-heading-sm text-text-heading">
            On this page
          </h2>
          <ol className="mt-2 flex flex-col gap-1">
            {policy.sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md font-body text-body-sm text-text-body underline underline-offset-4 outline-none hover:text-text-heading focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                >
                  {section.heading}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      {policy.sections.map((section) => (
        <section key={section.id} id={section.id} className="mt-10 scroll-mt-8">
          <h2 className="font-display text-heading-md text-text-heading">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 40)} className="mt-3 font-body text-body-md text-text-body">
              {paragraph}
            </p>
          ))}
        </section>
      ))}

      <footer className="mt-12 border-t border-border-subtle pt-6">
        <p className="font-body text-body-md text-text-body">
          If any of this does not answer your question,{' '}
          {CONTACT_CHANNELS.whatsapp.href !== undefined ? (
            <>
              <a
                href={CONTACT_CHANNELS.whatsapp.href}
                className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
              >
                message us on WhatsApp
              </a>{' '}
              or{' '}
            </>
          ) : null}
          write to{' '}
          <a
            href={CONTACT_CHANNELS.email.href}
            className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            {CONTACT_CHANNELS.email.address}
          </a>
          . {CONTACT_CHANNELS.email.availability}
        </p>
      </footer>
    </article>
  );
}
