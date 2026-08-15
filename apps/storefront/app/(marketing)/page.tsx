import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { EntryGrid, type EntryTile } from '@/features/catalogue/entry-grid.tsx';
import { EMPTY_FACETS, TAG_FACETS } from '@/features/catalogue/facets.ts';
import { AnnouncementBar } from '@/features/home/sections/announcement.tsx';
import { CraftStory } from '@/features/home/sections/craft-story.tsx';
import { GiftFinderEntry } from '@/features/home/sections/gift-finder-entry.tsx';
import { Hero } from '@/features/home/sections/hero.tsx';
import { HomeSection } from '@/features/home/sections/home-section.tsx';
import { Newsletter } from '@/features/home/sections/newsletter.tsx';
import { PersonalisedGifts } from '@/features/home/sections/personalised-gifts.tsx';
import { ProductRailSection } from '@/features/home/sections/product-rail-section.tsx';
import { HomeReviews } from '@/features/home/sections/reviews.tsx';
import { sectionsFor, type Phase1SectionId } from '@/features/home/section-order.ts';
import { getListing, listingRequest } from '@/lib/catalogue/get-listing.ts';
import type { ListingView } from '@/lib/catalogue/listing-view.ts';
import { homeOrder } from '@/lib/flags.ts';
import {
  organizationGraph,
  serialiseJsonLd,
  websiteGraph,
} from '@/lib/seo/structured-data.ts';
import { collectionPath, occasionPath, shopPath } from '@/lib/url/routes.ts';
import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * The homepage (§10, roadmap E3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PAGE RENDERS BY MAPPING A SECTION LIST, NOT BY LISTING JSX IN ORDER
 *
 * The same arrangement the PDP uses for §12.1's zones, and for the same reason:
 * §10.2's "maximum eleven sections in Phase 1" and §10.1a's two orderings are
 * both properties of a list, and a page that spells its sections out in sequence
 * cannot be checked against either. `section-order.ts` holds the list,
 * `section-order.test.ts` gates it, and this file maps it — so the three cannot
 * disagree, because there is only one order.
 *
 * `Record<SectionId, ReactNode>` restricted to the rendered ids means TypeScript
 * fails the build if a section is added to the order and not rendered here.
 *
 * A SECTION WITH NOTHING TO SHOW RETURNS `null` AND IS DROPPED
 *
 * Reviews are the live case: there is no review data until E10, and §6.5 and
 * §25.2 both forbid inventing some. So the section renders nothing and the page
 * removes it, rather than framing an empty box — the same rule the PDP applies
 * to its unmodelled zones. The order is filtered, never re-sorted.
 *
 * TWO FETCHES, IN PARALLEL, ON THE SERVER
 *
 * Bestsellers and the featured collection are the only two sections with
 * product data. They are resolved together rather than in sequence: §29.1
 * budgets this page's LCP, and two awaited fetches one after the other is a
 * round trip added to the page that decides whether a first-time visitor stays.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §10.1  Section order and phasing
 * @see §10.1a The revised order — both ship, behind a flag (I9)
 * @see §10.2  Homepage rules
 * @see §25.2  WebSite + SearchAction — the homepage only
 */

export const metadata: Metadata = {
  /*
   * `absolute` so the brand is not appended twice. The root layout's template is
   * "%s · The Melted Muse", and the default title already ends with the brand —
   * without this the homepage reads "… The Melted Muse · The Melted Muse".
   */
  title: {
    absolute: 'The Melted Muse — Personalised Candles, Hand-Poured in Pune',
  },
  description:
    'Hand-poured soy candles with a name on the label, custom teddy bears and personalised gifts. Made to order in Pune, approved by you before we pour, delivered across India.',
  alternates: { canonical: '/' },
};

/**
 * One rail's worth of products from a collection.
 *
 * Failure is swallowed to `undefined` and the section removes itself. This is
 * the one place in the storefront where that is right rather than the dishonest
 * fallback `get-listing.ts` warns against: the homepage is not *about* any one
 * collection, so a missing rail costs a merchandising slot. The PDP and the
 * listing pages throw instead, because there the missing data *is* the page.
 */
async function rail(slug: string): Promise<ListingView | undefined> {
  try {
    return await getListing(
      listingRequest({ kind: 'collection', collection: slug, facets: EMPTY_FACETS }),
    );
  } catch {
    return undefined;
  }
}

/** §10.1 section 4 — "shop by occasion". The vocabulary, not a second list. */
const OCCASION_TILES: readonly EntryTile[] = (
  TAG_FACETS.find((group) => group.id === 'occasion')?.options ?? []
)
  .slice(0, 8)
  .map((option) => ({ label: option.label, href: occasionPath(option.value) }));

/**
 * §10.1 section 5 — "shop by mood or scent. Calming, cosy, fresh, romantic.
 * Serves the self-buyer, who browses by feeling rather than by need."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THESE LINK TO A FILTERED `/shop`, AND THAT IS A COMPROMISE WORTH NAMING
 *
 * A filtered view canonicalises away from itself (§25.1), so a homepage section
 * pointing at one spends its internal links on a page that disclaims itself.
 * Linking to real collections would be better.
 *
 * There are none to link to. §11.2's mood rows — "Self-care edit", "Cosy &
 * warm", "Fresh & light" — are Phase 2, and each *groups several* §21.2 values
 * rather than mapping one-to-one: "Cosy & warm" is `mood ∈ {warm, gourmand,
 * woody}`. So there is no `/collections/warm` to point at, and inventing one
 * would be creating a merchandising decision (§21.2: "adding a value here
 * creates a facet, a potential landing page and an email segment") from a
 * homepage tile.
 *
 * The filtered link works today and is honest about what it is. When §11.2's
 * three mood collections are published, these tiles point at them and this note
 * comes out.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const MOOD_TILES: readonly EntryTile[] = (
  TAG_FACETS.find((group) => group.id === 'mood')?.options ?? []
).map((option) => ({ label: option.label, href: `${shopPath()}?mood=${option.value}` }));

export default async function HomePage() {
  const order = homeOrder();
  const origin = siteOrigin();

  const [bestsellers, featured] = await Promise.all([
    rail('bestsellers'),
    /*
     * §10.1a: the featured collection "now leads with the hero collection
     * (§11.2a) outside festive periods". The hero collection is the personalised
     * candle, so that is the slug outside a festive window; swapping it for
     * Diwali eight to ten weeks ahead (§11.2) is a one-word change here until
     * the admin owns it.
     */
    rail('personalised-candles'),
  ]);

  const sections: Record<Phase1SectionId, ReactNode> = {
    announcement: <AnnouncementBar />,
    hero: <Hero />,
    'craft-story': <CraftStory />,
    bestsellers:
      bestsellers === undefined ? null : (
        <ProductRailSection
          id="bestsellers"
          heading="What people are buying this month"
          standfirst="Ranked by real orders over the last thirty days, not by hand."
          action={{ label: 'See all bestsellers', href: collectionPath('bestsellers') }}
          products={bestsellers.products.slice(0, 8)}
          currency={bestsellers.currency}
        />
      ),
    'shop-by-occasion': (
      <HomeSection
        id="shop-by-occasion"
        heading="Shop by occasion"
        standfirst="How a gift shopper actually thinks — start with what it is for."
        action={{ label: 'All occasions', href: '/gifts' }}
      >
        <EntryGrid tiles={OCCASION_TILES} label="Shop by occasion" />
      </HomeSection>
    ),
    'shop-by-mood': (
      <HomeSection
        id="shop-by-mood"
        heading="Shop by mood and scent"
        standfirst="For the visitor buying for themselves, who browses by feeling rather than by need."
      >
        <EntryGrid tiles={MOOD_TILES} label="Shop by mood and scent" columns={4} />
      </HomeSection>
    ),
    'personalised-gifts': <PersonalisedGifts />,
    'gift-finder': <GiftFinderEntry />,
    'featured-collection':
      featured === undefined ? null : (
        <ProductRailSection
          id="featured-collection"
          heading={featured.title}
          {...(featured.intro === undefined ? {} : { standfirst: featured.intro })}
          action={{ label: 'See the collection', href: collectionPath('personalised-candles') }}
          products={featured.products.slice(0, 4)}
          currency={featured.currency}
        />
      ),
    /*
     * Empty until E10. §6.5 and §25.2 both forbid inventing testimony, so the
     * section removes itself rather than being filled — see `reviews.tsx`.
     */
    reviews: <HomeReviews reviews={[]} />,
    newsletter: <Newsletter />,
  };

  const rendered = sectionsFor(order).filter((id) => sections[id] !== null);

  return (
    <>
      {/*
        §25.2's two site-level types. `WebSite` + `SearchAction` is scoped to the
        homepage on purpose: emitting it on every page tells a crawler the site
        contains hundreds of websites, which is the single most common way this
        type is applied wrongly. `Organization` is emitted here rather than in the
        root layout for the same reason it is referenced by `@id` — one canonical
        definition, and every other page's markup can point at it later without
        repeating it.
      */}
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger -- JSON.stringify output with
        // `<` escaped by serialiseJsonLd.
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd([organizationGraph(origin), websiteGraph(origin)]),
        }}
      />

      {rendered.map((id) => (
        <div key={id}>{sections[id]}</div>
      ))}
    </>
  );
}
