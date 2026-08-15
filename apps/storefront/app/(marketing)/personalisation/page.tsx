import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';

import { policyBySlug } from '@/lib/content/policies.ts';
import { collectionPath } from '@/lib/url/routes.ts';

/**
 * `/personalisation` — "how personalisation works", the explainer §9.1's menu
 * points at and the homepage's differentiator section links to.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * AN EXPLAINER, NOT THE POLICY — AND THE DIFFERENCE IS DELIBERATE
 *
 * `/personalisation-policy` is the binding document (§9.2's policy row, §30.4).
 * This is the page that persuades: what the process feels like, why the proof
 * step exists, and what it costs a customer in time.
 *
 * Splitting them is a decision rather than duplication. A policy has to be
 * precise and is therefore dull; a page that answers "will this actually look
 * good" has to show the process. Merging them produces a document that does
 * neither, and §25.3 wants each page to have something of its own to rank on.
 *
 * The two are linked in both directions and the policy is the one that governs —
 * so the numbers here (three rounds, two working days) are stated once, in
 * `policies.ts`, and read from it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14   Personalisation
 * @see §9.1  Primary navigation — "how personalisation works"
 * @see §25.3 One thing per page to rank on
 */

export const metadata: Metadata = {
  title: 'How personalisation works',
  description:
    'Add a name to a hand-poured candle, see a photograph of it before we make it, and approve or change it. Three rounds of changes, nothing made until you say yes.',
  alternates: { canonical: '/personalisation' },
};

const STEPS: readonly { readonly heading: string; readonly body: string }[] = [
  {
    heading: '1. Type it, and see it',
    body: 'Choose your scent and size, then type the name or message. The preview shows it on a photograph of the actual jar, at the actual size — so a name that is too long to look right is obvious before you order rather than after.',
  },
  {
    heading: '2. We send you a proof',
    body: 'Within two working days you get a photograph of your design on the real product, by email and on WhatsApp. It is not a render: it is the label, printed, on the jar it is going on.',
  },
  {
    heading: '3. You approve — or you do not',
    body: 'Nothing is poured until you say yes. If something is wrong, say so and we will send another; you get up to three rounds. The link works without a login, because it usually arrives on a phone.',
  },
  {
    heading: '4. Then we make it',
    body: 'Production starts from your approval, and your delivery date is counted from there. One person checks the finished jar against the proof you approved before it is boxed.',
  },
];

export default function PersonalisationPage() {
  const policy = policyBySlug('personalisation-policy');

  return (
    <div className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-md text-text-heading">
        You see it before we make it
      </h1>
      <p className="mt-3 font-body text-body-lg text-text-body">
        Personalising something is the point at which most gifts go wrong — a name misspelled, a
        photograph printed too small, a font nobody chose. So we do not make anything until you have
        looked at it.
      </p>

      <ol className="mt-10 flex flex-col gap-8">
        {STEPS.map((step) => (
          <li key={step.heading}>
            <h2 className="font-display text-heading-md text-text-heading">{step.heading}</h2>
            <p className="mt-2 font-body text-body-md text-text-body">{step.body}</p>
          </li>
        ))}
      </ol>

      <section className="mt-12 rounded-md border border-border-subtle bg-surface-card p-5">
        <h2 className="font-display text-heading-sm text-text-heading">What we cannot print</h2>
        <p className="mt-2 font-body text-body-md text-text-body">
          Emoji, because they do not exist in the fonts we license for commercial print and a
          substitute would be a different character from the one you typed. Photographs below the
          resolution the print size needs — the page tells you immediately rather than letting you
          find out from the proof. And anything that infringes somebody else’s trade mark, which we
          will refund in full rather than argue about.
        </p>
        <p className="mt-3 font-body text-body-sm text-text-muted">
          The binding version of all of this is the{' '}
          <a
            href="/personalisation-policy"
            className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            {policy?.title.toLowerCase() ?? 'personalisation policy'}
          </a>
          .
        </p>
      </section>

      <div className="mt-10">
        <a href={collectionPath('personalised-candles')} className="rounded-md outline-none">
          <Button variant="primary" size="lg">
            Personalise a candle
          </Button>
        </a>
      </div>
    </div>
  );
}
