import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { PHASE_1_ZONES, type Phase1ZoneId } from '@/features/product/zone-order.ts';
import { buyBoxRowCount, zoneClass } from '@/features/product/layout.ts';
import { ProductSelectionProvider } from '@/features/product/selection-context.tsx';
import { Accordions } from '@/features/product/zones/accordions.tsx';
import { AddToCart } from '@/features/product/zones/add-to-cart.tsx';
import { CareAndSafetyZone } from '@/features/product/zones/care-and-safety.tsx';
import { DeliveryEstimate } from '@/features/product/zones/delivery-estimate.tsx';
import { Gallery } from '@/features/product/zones/gallery.tsx';
import { PersonalisationEntry } from '@/features/product/zones/personalisation-entry.tsx';
import { ProductRail } from '@/features/product/zones/product-rail.tsx';
import { Reviews } from '@/features/product/zones/reviews.tsx';
import { Specifications } from '@/features/product/zones/specifications.tsx';
import { Tags } from '@/features/product/zones/tags.tsx';
import { TitleBlock } from '@/features/product/zones/title-block.tsx';
import { TrustRow } from '@/features/product/zones/trust-row.tsx';
import { ValueJustificationZone } from '@/features/product/zones/value-justification.tsx';
import { Variants } from '@/features/product/zones/variants.tsx';
import { getProduct, getPublishedSlugs } from '@/lib/catalogue/get-product.ts';
import type { ProductView } from '@/lib/catalogue/product-view.ts';
import { productPath } from '@/lib/url/routes.ts';
import { siteOrigin } from '@/lib/url/site-origin.ts';

/**
 * The product detail page (§12.1, roadmap E3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PAGE RENDERS BY MAPPING THE ZONE LIST, NOT BY LISTING JSX IN ORDER
 *
 * `PHASE_1_ZONES` is §12.1's table as data, and `zone-order.test.ts` gates it
 * against an independent transcription of that table. Mapping over it is what
 * makes the gate mean something: if the page instead wrote fifteen components in
 * sequence, the test would assert an array nobody renders and the page could
 * drift from it silently.
 *
 * The consequence is that reordering zones is a change to `zone-order.ts`, which
 * fails a test that names §12.1. That is the intended cost.
 *
 * A zone that has nothing to show returns `null` from its own component rather
 * than being conditionally excluded here — the decision belongs with the zone
 * that knows its data, and keeping the map total means every zone is always
 * accounted for.
 *
 * THE DESKTOP LAYOUT MOVES NOTHING IN THE DOM
 *
 * §12.1 specifies content and order, not columns. Gallery-beside-buy-box is a
 * *visual* rearrangement of zones 1–7, and it is done purely with grid
 * placement — see `features/product/layout.ts`. Nothing here reorders JSX,
 * because DOM order is what the zone gate checks, what a screen reader follows
 * and what §33.1's "meaningful sequence" requires.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.1  Layout and content order
 * @see §25.1  Server-rendered; product data in the initial payload
 * @see §25.2  Product+Offer and BreadcrumbList structured data
 * @see §29.2  Core Web Vitals budgets
 */

interface PageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getPublishedSlugs();
  return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (product === undefined) {
    // A 404 must not be indexable, and Next does not infer that from notFound().
    return { title: 'Product not found', robots: { index: false, follow: false } };
  }

  return {
    // The layout's template appends the brand, so this is the product alone.
    title: product.name,
    description: product.description.slice(0, 155),
    // Built by `productPath` rather than interpolated, so §9.3's rules — no
    // category segment, lowercase, hyphenated, no extension — are enforced by
    // the function that owns them rather than restated at each call site.
    alternates: { canonical: productPath(product.slug) },
    openGraph: {
      type: 'website',
      title: product.name,
      description: product.description.slice(0, 155),
      images: product.gallery[0] === undefined ? [] : [{ url: product.gallery[0].src }],
    },
  };
}

/**
 * §25.2's Phase 1 structured data for this page: Product + Offer, and
 * BreadcrumbList.
 *
 * Built from the same view model the page renders, never hand-written — the
 * classic failure here is markup that says ₹1,299 and in stock while the page
 * says ₹1,349 and sold out, which is a manual-action risk rather than a cosmetic
 * one.
 */
function structuredData(product: ProductView, origin: string): string {
  const availability =
    product.availability === 'outOfStock'
      ? 'https://schema.org/OutOfStock'
      : product.availability === 'madeToOrder'
        ? // `PreOrder`, NOT `MadeToOrder`. schema.org's `ItemAvailability`
          // enumeration does not contain `MadeToOrder` — the term exists in the
          // vocabulary as a `BusinessFunction`, which is why it reads correctly
          // and validates as nothing. An unrecognised availability makes Google
          // drop the whole Offer, so the product loses its price and stock
          // annotation in the result rather than showing the wrong one, which is
          // exactly the kind of failure nobody notices for a month.
          //
          // `PreOrder` is the right member and matches §12.2's framing: a
          // personalised item is buyable today and made afterwards — "a promise,
          // not a warning". `OutOfStock` would suppress it from shopping
          // surfaces entirely, which for a made-to-order catalogue is the worst
          // available answer.
          'https://schema.org/PreOrder'
        : 'https://schema.org/InStock';

  const graph: unknown[] = [
    {
      '@type': 'Product',
      name: product.name,
      description: product.description,
      sku: product.sku,
      brand: { '@type': 'Brand', name: product.brand },
      image: product.gallery.map((image) => `${origin}${image.src}`),
      offers: {
        '@type': 'Offer',
        // Schema.org wants a decimal major-unit price; the view model holds
        // paise. Divided once, here, at the boundary.
        price: (product.amountMinor / 100).toFixed(2),
        priceCurrency: product.currency,
        availability,
        url: `${origin}${productPath(product.slug)}`,
      },
      ...(product.reviewSummary.count === 0
        ? {}
        : {
            aggregateRating: {
              '@type': 'AggregateRating',
              ratingValue: product.reviewSummary.average,
              reviewCount: product.reviewSummary.count,
            },
          }),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        ...product.breadcrumbs.map((crumb, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: crumb.label,
          item: `${origin}${crumb.href}`,
        })),
        {
          '@type': 'ListItem',
          position: product.breadcrumbs.length + 1,
          name: product.name,
        },
      ],
    },
  ];

  /*
   * `<` is escaped on the way out, and this is not defensive tidiness.
   *
   * This string goes into `dangerouslySetInnerHTML` inside a `<script>` element,
   * and it carries `product.description` — authored content from the admin
   * panel. A description containing the literal text `</script>` closes the tag
   * early, and everything after it is parsed as markup rather than as JSON. That
   * is stored XSS, delivered through the one field on the page most likely to be
   * pasted in from a supplier's copy.
   *
   * `<` is a legal JSON escape, so the payload still parses as the same
   * object for a consumer; it simply cannot terminate the element.
   */
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(
    /</g,
    '\\u003c',
  );
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (product === undefined) {
    notFound();
  }

  /*
   * Every Phase 1 zone, keyed by id. `Record<ZoneId, ...>` restricted to the
   * Phase 1 ids means TypeScript fails the build if a zone is added to
   * `zone-order.ts` and not rendered here — the two cannot drift apart, which is
   * the guarantee the mapped render depends on.
   */
  const zones: Record<Phase1ZoneId, ReactNode> = {
    gallery: (
      <Gallery
        images={product.gallery}
        productName={product.name}
        {...(product.videoSrc === undefined ? {} : { videoSrc: product.videoSrc })}
      />
    ),
    'title-block': (
      <TitleBlock
        name={product.name}
        amountMinor={product.amountMinor}
        currency={product.currency}
        reviewSummary={product.reviewSummary}
        {...(product.compareAtMinor === undefined
          ? {}
          : { compareAtMinor: product.compareAtMinor })}
      />
    ),
    variants: <Variants groups={product.variantGroups} />,
    'personalisation-entry':
      product.personalisation === undefined ? null : (
        <PersonalisationEntry
          offer={product.personalisation}
          currency={product.currency}
          productName={product.name}
        />
      ),
    'delivery-estimate': (
      <DeliveryEstimate
        // E6: the backend decides the date from this variant's stock state, its
        // product's lead time and capability, and the capacity calendar (§21.4).
        // The page passes what it is being asked about, not a lead time it
        // computed — a product-level number cannot tell a stocked candle from a
        // made-to-order one.
        {...(product.headlineVariantId === undefined
          ? {}
          : { variantId: product.headlineVariantId })}
        // A personalised line waits for a proof to be approved before the
        // workshop can start (§14.5), and §37.1's clock for that does not pause
        // at the weekend. The allowance itself is a setting the backend owns.
        personalised={product.personalisation !== undefined}
      />
    ),
    'trust-row': <TrustRow />,
    'add-to-cart': (
      <AddToCart
        productSlug={product.slug}
        productName={product.name}
        availability={product.availability}
        groups={product.variantGroups}
        {...(product.stockRemaining === undefined
          ? {}
          : { stockRemaining: product.stockRemaining })}
      />
    ),
    'mood-and-room-tags': (
      <Tags
        mood={product.tags.mood}
        occasion={product.tags.occasion}
        recipient={product.tags.recipient}
        attribute={product.tags.attribute}
      />
    ),
    'scent-detail': <Specifications specifications={product.specifications} />,
    // Absent until the catalogue models it — the zone is skipped rather than
    // framed around nothing. See the note on `ProductView.value`.
    'why-it-costs-what-it-costs':
      product.value === undefined ? null : <ValueJustificationZone value={product.value} />,
    'pairs-well-with': (
      <ProductRail
        id="pairs-well-with"
        heading="Pairs well with"
        products={product.pairsWith}
        currency={product.currency}
      />
    ),
    'care-and-safety': product.care === undefined ? null : <CareAndSafetyZone care={product.care} />,
    accordions: (
      <Accordions
        description={product.description}
        {...(product.shippingAndReturns === undefined
          ? {}
          : { shippingAndReturns: product.shippingAndReturns })}
        {...(product.personalisationPolicy === undefined
          ? {}
          : { personalisationPolicy: product.personalisationPolicy })}
        {...(product.materials === undefined ? {} : { materials: product.materials })}
      />
    ),
    reviews: (
      <Reviews
        summary={product.reviewSummary}
        reviews={product.reviews}
        productName={product.name}
      />
    ),
    'related-products': (
      <ProductRail
        id="related-products"
        heading="You might also like"
        products={product.related}
        currency={product.currency}
      />
    ),
  };

  /*
   * Zones with nothing to show are dropped here rather than wrapped in an empty
   * cell. Two reasons, and the second is the load-bearing one:
   *
   *   - an empty grid cell still consumes a `gap`, so five unmodelled zones
   *     would render as five gaps down the page;
   *   - the gallery's row span is counted from what actually renders, so an
   *     empty buy-box cell would push the span one row too far and leave the
   *     gallery hanging into the full-width section.
   *
   * The order is untouched: `PHASE_1_ZONES` is filtered, never sorted.
   */
  const rendered = PHASE_1_ZONES.filter((zone) => zones[zone.id] !== null);
  const buyBoxRows = buyBoxRowCount(rendered.map((zone) => zone.id));

  return (
    <>
      {/*
        JSON-LD rather than microdata: it keeps the markup out of the render
        tree, so a layout change cannot break the structured data and vice versa.
      */}
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger -- JSON.stringify output with
        // `<` escaped by structuredData, so an admin-authored description
        // containing `</script>` stays data rather than becoming markup.
        dangerouslySetInnerHTML={{ __html: structuredData(product, siteOrigin()) }}
      />

      {/*
        75ch is the readable measure for one column of prose and is far too
        narrow for two. It widens only where the second column appears, so the
        single-column layout keeps its line length (§5.2) and the desktop layout
        gets the room the gallery needs.

        `pb-24` on small screens clears the sticky add-to-cart bar, which is
        `sm:hidden` — without it the last zone sits underneath the button.
      */}
      <div className="mx-auto flex max-w-[75ch] flex-col gap-10 px-4 py-8 pb-24 sm:pb-8 lg:max-w-6xl">
        {/*
          The breadcrumb trail is above the h1 and outside the zone list: §12.1's
          zones describe the product, and the trail describes where the product
          sits. It is also what makes the BreadcrumbList markup above visible
          rather than metadata-only (§25.2).
        */}
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-2 font-body text-body-sm text-text-muted">
            {product.breadcrumbs.map((crumb) => (
              <li key={crumb.href} className="flex items-center gap-2">
                <a
                  href={crumb.href}
                  className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                >
                  {crumb.label}
                </a>
                <span aria-hidden="true">/</span>
              </li>
            ))}
            <li aria-current="page" className="text-text-body">
              {product.name}
            </li>
          </ol>
        </nav>

        {/*
          The provider is a client component wrapping server-rendered children.
          The zones stay on the server; only the selection state crosses into the
          client bundle (§29.2).
        */}
        <ProductSelectionProvider groups={product.variantGroups}>
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-x-12">
            {rendered.map((zone) => (
              <div key={zone.id} className={zoneClass(zone.id, buyBoxRows)}>
                {zones[zone.id]}
              </div>
            ))}
          </div>
        </ProductSelectionProvider>
      </div>
    </>
  );
}
