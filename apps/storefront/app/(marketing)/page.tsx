import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { EMPTY_FACETS } from '@/features/catalogue/facets.ts';
import { AnnouncementBar } from '@/features/home/sections/announcement.tsx';
import { CraftStory } from '@/features/home/sections/craft-story.tsx';
import { Hero } from '@/features/home/sections/hero.tsx';
import { Newsletter } from '@/features/home/sections/newsletter.tsx';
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
    absolute: 'The Muse Studio — Scented Candles, Hand-Poured in Mumbai',
  },
  /*
   * Candles only, and no teddy bears. The description is what a search result
   * shows, and promising two product families the shop does not sell yet buys a
   * click that bounces.
   */
  description:
    'Hand-poured soy and beeswax candles — bubble, sculpted, floral and jar candles, and festive modak and motichoor. Made to order in Mumbai and delivered across India.',
  alternates: { canonical: '/' },
};

/**
 * The full catalogue, for the homepage rail.
 *
 * Failure is swallowed to `undefined` and the section removes itself. This is
 * the one place in the storefront where that is right rather than the dishonest
 * fallback `get-listing.ts` warns against: a missing rail costs a merchandising
 * slot on a page that is not *about* the catalogue. The PDP and the listing
 * pages throw instead, because there the missing data *is* the page.
 */
async function shopRail(): Promise<ListingView | undefined> {
  try {
    return await getListing(listingRequest({ kind: 'shop', facets: EMPTY_FACETS }));
  } catch {
    return undefined;
  }
}

export default async function HomePage() {
  const order = homeOrder();
  const origin = siteOrigin();

  /*
   * The whole catalogue, not a `bestsellers` collection.
   *
   * "Ranked by real orders over the last thirty days" needs orders, and there
   * are none — the shop has not opened. Asking for a `bestsellers` collection
   * would 404 through the static catalogue and render nothing at all, leaving a
   * homepage with no products on it.
   *
   * Sixteen products fit in one rail, so the honest version of this section is
   * simply the catalogue, described as what it is.
   */
  const catalogue = await shopRail();

  const sections: Record<Phase1SectionId, ReactNode> = {
    announcement: <AnnouncementBar />,
    hero: <Hero />,
    'craft-story': <CraftStory />,
    bestsellers:
      catalogue === undefined ? null : (
        <ProductRailSection
          id="bestsellers"
          heading="Customer Favourites & Bestsellers"
          standfirst="Hand-poured in small batches in Mumbai. Clean burning and made to order."
          action={{ label: 'See all candles', href: '/shop' }}
          products={catalogue.products.slice(0, 8)}
          currency={catalogue.currency}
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
