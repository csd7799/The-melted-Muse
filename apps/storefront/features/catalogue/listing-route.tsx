import type { Metadata } from 'next';

import { getListing, listingRequest } from '@/lib/catalogue/get-listing.ts';
import type { ListingKind, ListingView } from '@/lib/catalogue/listing-view.ts';
import { breadcrumbGraph, serialiseJsonLd } from '@/lib/seo/structured-data.ts';
import { canonicalUrl } from '@/lib/url/routes.ts';
import { siteOrigin } from '@/lib/url/site-origin.ts';

import { ListingPage } from './listing-page.tsx';
import {
  isFiltered,
  listingCanonicalPath,
  parseFacets,
  type FacetState,
  type RawSearchParams,
} from './facets.ts';

/**
 * What all four listing routes share (§9.2, §25.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROUTE FILES DECIDE *WHICH PRODUCTS*; THIS DECIDES EVERYTHING ELSE
 *
 * `/shop`, `/{category}`, `/{category}/{subcategory}` and `/collections/{slug}`
 * differ in exactly one respect — what they ask the API for. Their metadata
 * rules, their canonical rules, their robots directives, their structured data
 * and their markup are identical, and §25.1's requirements are the kind that are
 * satisfied on three pages out of four when they are restated four times.
 *
 * So the route files are eight lines each and this is where the rules live.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §25.1 Technical SEO — canonicals, pagination, rendering
 * @see §25.2 Structured data — BreadcrumbList on category and collection pages
 * @see §25.3 On-page SEO — a unique title and description per page
 */

export interface ListingRouteInput {
  readonly kind: ListingKind;
  readonly category?: string;
  readonly subcategory?: string;
  readonly collection?: string;
  /** For `/gifts/{occasion}` and `/gifts/for/{recipient}` — the page's own tag. */
  readonly scopeTag?: { readonly dimension: 'occasion' | 'recipient'; readonly value: string };
  /** The page's own path with no query string — every link is built from it. */
  readonly basePath: string;
  readonly searchParams: RawSearchParams;
}

export interface ResolvedListing {
  readonly view: ListingView;
  readonly state: FacetState;
  readonly basePath: string;
}

/** Fetch and normalise. `undefined` means the page itself does not exist (404). */
export async function resolveListing(
  input: ListingRouteInput,
): Promise<ResolvedListing | undefined> {
  const state = parseFacets(input.searchParams);

  const view = await getListing(
    listingRequest({
      kind: input.kind,
      ...(input.category === undefined ? {} : { category: input.category }),
      ...(input.subcategory === undefined ? {} : { subcategory: input.subcategory }),
      ...(input.collection === undefined ? {} : { collection: input.collection }),
      ...(input.scopeTag === undefined ? {} : { scopeTag: input.scopeTag }),
      facets: state,
    }),
  );

  if (view === undefined) return undefined;
  return { view, state, basePath: input.basePath };
}

/**
 * §25.1's canonical and robots rules, and §25.3's title and description.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A FILTERED VIEW IS `noindex, follow`, AND THE SECOND WORD IS THE IMPORTANT ONE
 *
 * §25.1 requires filtered and sorted views to canonicalise to the base page. A
 * canonical is a *hint*, though, and a facet UI can generate thousands of
 * combinations — enough that a crawler spends its budget on them before it
 * reaches page four of the actual category. `noindex` closes that gap.
 *
 * `follow` is what keeps it safe: the crawler still walks the product links on
 * the filtered page, so nothing is orphaned by the directive. `noindex,nofollow`
 * would make a filtered page a dead end and, over time, un-discover the products
 * that only appear under a narrow filter.
 *
 * **Paginated pages stay indexable.** Page 7 is not a filtered view; it is the
 * only place twenty-four products appear, and `noindex` on it is how the tail of
 * a catalogue leaves the index. It self-canonicalises instead — see
 * `listingCanonicalPath`.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function listingMetadata(resolved: ResolvedListing): Metadata {
  const { view, state, basePath } = resolved;
  const filteredOrSorted = isFiltered(state) || state.sort !== 'featured';

  const canonicalPath = listingCanonicalPath(basePath, state);

  return {
    title: view.metaTitle,
    description: view.metaDescription,
    /*
     * The canonical is emitted as a path; Next resolves it against
     * `metadataBase`. Passing the path rather than a built URL keeps the
     * origin decision in the root layout, where the preview-vs-production rule
     * (§17.1, G12) is already made once.
     */
    alternates: { canonical: canonicalPath },
    robots: filteredOrSorted ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      type: 'website',
      title: view.metaTitle,
      description: view.metaDescription,
      url: canonicalUrl(siteOrigin(), canonicalPath),
      ...(view.banner === undefined ? {} : { images: [{ url: view.banner.src }] }),
    },
  };
}

/**
 * The rendered page: §25.2's `BreadcrumbList`, then the shell.
 *
 * `ItemList` — the schema type for a grid of products — is §25.2's **Phase 2**
 * row and is deliberately not emitted. It is cheap to add and it is not free to
 * maintain: an `ItemList` that disagrees with the visible grid, which it will
 * the first time a facet is applied, is the same manual-action risk §25.2 opens
 * with.
 */
export function ListingRoute({ view, state, basePath }: ResolvedListing) {
  const origin = siteOrigin();

  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger -- JSON.stringify output with
        // `<` escaped by serialiseJsonLd, so authored copy in a crumb label
        // stays data rather than becoming markup.
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd([
            breadcrumbGraph({
              origin,
              ancestors: view.breadcrumbs,
              currentName: view.title,
            }),
          ]),
        }}
      />
      <ListingPage view={view} state={state} basePath={basePath} />
    </>
  );
}
