import type { Metadata } from 'next';

import { EntryGrid, type EntryTile } from '@/features/catalogue/entry-grid.tsx';
import { occasionPath, recipientPath, shopPath } from '@/lib/url/routes.ts';

/**
 * `/gifts/for` — "shop by recipient", the second hub §9.1's menu points at.
 *
 * §11.2's closing note puts occasion and recipient side by side as "the two
 * entry points that serve the two personas in §4.5 most directly", so they get
 * two hubs rather than one page with a toggle.
 *
 * The tiles use §9.3's own URL spellings — `/gifts/for/her`, not
 * `/gifts/for/partner`. §21.2's vocabulary is what the admin tags against and
 * "her" is what a customer searches for; the recipient route holds the
 * translation between them, written down in one place.
 */

export const metadata: Metadata = {
  title: 'Gifts by recipient',
  description:
    'Personalised candles and hand-poured gifts chosen by who they are for — a partner, a parent, a friend, a colleague, or yourself.',
  alternates: { canonical: '/gifts/for' },
};

const RECIPIENT_TILES: readonly EntryTile[] = [
  { label: 'For her', href: recipientPath('her'), caption: 'Partner, and the person who has one of everything' },
  { label: 'For him', href: recipientPath('him'), caption: 'Warm and woody rather than sweet' },
  { label: 'For a mother', href: recipientPath('mother') },
  { label: 'For a father', href: recipientPath('father') },
  { label: 'For a friend', href: recipientPath('friend') },
  { label: 'For a sibling', href: recipientPath('sibling') },
  { label: 'For a colleague', href: recipientPath('colleague'), caption: 'Safe scents, neat packaging' },
  { label: 'For yourself', href: recipientPath('self'), caption: 'No occasion required' },
];

export default function RecipientHubPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="max-w-[65ch]">
        <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Gifts by recipient</h1>
        <p className="mt-3 font-body text-body-lg text-text-body">
          The hardest part of a gift is rarely the budget — it is knowing what suits the person. Each
          page below is a short list chosen for one recipient, with the scent notes stated plainly.
        </p>
      </header>

      <section aria-labelledby="recipients" className="mt-10">
        <h2 id="recipients" className="sr-only">
          Recipients
        </h2>
        <EntryGrid tiles={RECIPIENT_TILES} label="Shop by recipient" />
      </section>

      <p className="mt-12 font-body text-body-sm text-text-muted">
        Know the occasion instead?{' '}
        <a
          href="/gifts"
          className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        >
          Shop by occasion
        </a>
        , or{' '}
        <a
          href={occasionPath('just-because')}
          className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        >
          browse the just-because edit
        </a>{' '}
        —{' '}
        <a
          href={shopPath()}
          className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        >
          or see everything
        </a>
        .
      </p>
    </div>
  );
}
