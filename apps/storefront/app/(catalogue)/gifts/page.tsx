import type { Metadata } from 'next';

import { EntryGrid, type EntryTile } from '@/features/catalogue/entry-grid.tsx';
import { TAG_FACETS } from '@/features/catalogue/facets.ts';
import { collectionPath, occasionPath, recipientPath, shopPath } from '@/lib/url/routes.ts';

/**
 * `/gifts` — "shop by occasion", the hub §9.1's primary navigation points at.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A HUB, NOT A GRID OF PRODUCTS
 *
 * §11 opens with the argument this page is built on: "a visitor who lands on a
 * grid of forty candles has to do the work of deciding, and most will not.
 * Collections do that work for them." A gift hub showing every giftable product
 * would be `/shop` with a different heading — it would hand the undecided
 * visitor the exact pile §11 says loses them.
 *
 * So it is a set of doorways. §10.1a gives the homepage a compressed version of
 * this in sections 5 and 6; this is the full one, for the visitor who arrived
 * from the menu rather than from the top of the homepage.
 *
 * The occasions are read from the facet vocabulary rather than listed here, so
 * a new occasion is one edit in `facets.ts` and appears on the homepage, in the
 * facet panel and on this page at once — instead of in two of the three.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const metadata: Metadata = {
  title: 'Gifts by occasion',
  description:
    'Hand-poured candles and personalised gifts, chosen by the occasion you are buying for — birthdays, anniversaries, Diwali, housewarmings and more.',
  alternates: { canonical: '/gifts' },
};

const OCCASION_TILES: readonly EntryTile[] = (
  TAG_FACETS.find((group) => group.id === 'occasion')?.options ?? []
).map((option) => ({ label: option.label, href: occasionPath(option.value) }));

/**
 * §11.3 — "cross-link collections."
 *
 * A visitor who has not found their occasion needs somewhere else to go, and the
 * budget collections are the other axis people shop a gift on. Linked as
 * collections rather than as facets for §25.3's reason: they are real pages with
 * their own copy.
 */
const OTHER_WAYS: readonly EntryTile[] = [
  { label: 'Gifts for her', href: recipientPath('her') },
  { label: 'Gifts for him', href: recipientPath('him') },
  { label: 'Gifts under ₹1,000', href: collectionPath('gifts-under-1000') },
  { label: 'Personalised gifts', href: collectionPath('personalised-gifts') },
];

export default function GiftsHubPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="max-w-[65ch]">
        <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Gifts by occasion</h1>
        <p className="mt-3 font-body text-body-lg text-text-body">
          Most people arrive knowing the occasion and nothing else. Start there — each page below is
          a short, edited list rather than the whole shop, and every candle on it can carry a name.
        </p>
      </header>

      <section aria-labelledby="occasions" className="mt-10">
        <h2 id="occasions" className="sr-only">
          Occasions
        </h2>
        <EntryGrid tiles={OCCASION_TILES} label="Shop by occasion" />
      </section>

      <section aria-labelledby="other-ways" className="mt-16 border-t border-border-subtle pt-8">
        <h2 id="other-ways" className="font-display text-heading-md text-text-heading">
          Or narrow it another way
        </h2>
        <div className="mt-4">
          <EntryGrid tiles={OTHER_WAYS} label="Other ways to shop for a gift" columns={4} />
        </div>
        <p className="mt-6 font-body text-body-sm text-text-muted">
          Still deciding?{' '}
          <a
            href={shopPath()}
            className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            Browse everything
          </a>
          .
        </p>
      </section>
    </div>
  );
}
