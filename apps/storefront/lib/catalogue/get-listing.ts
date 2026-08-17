import type { FacetState } from '../../features/catalogue/facets.ts';
import { PAGE_SIZE } from '../../features/catalogue/facets.ts';

import type { ListingKind, ListingRequest, ListingView } from './listing-view.ts';
import { staticCatalogueEnabled, staticListing } from './static-catalogue.ts';

/**
 * The listing pages' data source (§9.2, roadmap E3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE FILTERING HAPPENS ON THE SERVER, AND THAT IS NOT NEGOTIABLE
 *
 * The tempting shape is: fetch every published product once, cache it, and let
 * the page filter and sort in memory. It is less code, it makes facet counts
 * trivial, and it is wrong for three reasons that all arrive at once.
 *
 *   - §25.1 requires the products in the initial HTML. A page holding the whole
 *     catalogue in memory still has to serialise the slice it renders, but it
 *     has also spent the memory and the transfer on twenty-three-twenty-fourths
 *     of a catalogue nobody asked for, on every request, on every instance.
 *   - §27.2 puts price and stock decisions on the server. "Which products are in
 *     stock" is a stock decision, and a cached in-memory copy is stale by
 *     definition — during a festive rush, by minutes.
 *   - §11.3's default sort blends bestseller rank, which is order data. The
 *     storefront has no business reading it and no way to.
 *
 * So this asks the backend a question and renders the answer. `GET /store/listing`
 * is the endpoint; `apps/backend/src/api/store/listing/route.ts` is where the
 * rules from `@tmm/catalogue` are actually applied.
 *
 * NO FIXTURE FALLBACK ON FAILURE — the same rule `get-product.ts` states. A
 * backend that is down must not render a plausible shop page with invented
 * stock. A 500 is the correct outcome; a shop that quietly shows the wrong
 * fourteen products is not.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §25.1 — server-rendered, product data in the initial payload
 * @see §27.4 — ISR; stock and price never baked into a long-lived page
 */

/**
 * Where the backend lives, and the key that gets past its store guard.
 *
 * Read at call time rather than at module load, for the reason `get-product.ts`
 * gives: Next inlines module-scope `process.env` reads into the build, which
 * bakes a build-machine URL into an artefact meant to deploy to two
 * environments.
 */
function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

/** Turn URL state plus a page identity into the question the API answers. */
export function listingRequest(input: {
  readonly kind: ListingKind;
  readonly category?: string;
  readonly subcategory?: string;
  readonly collection?: string;
  readonly scopeTag?: ListingRequest['scopeTag'];
  readonly facets: FacetState;
}): ListingRequest {
  const { facets } = input;
  return {
    kind: input.kind,
    ...(input.category === undefined ? {} : { category: input.category }),
    ...(input.subcategory === undefined ? {} : { subcategory: input.subcategory }),
    ...(input.collection === undefined ? {} : { collection: input.collection }),
    ...(input.scopeTag === undefined ? {} : { scopeTag: input.scopeTag }),
    ...(facets.occasion.length === 0 ? {} : { occasion: facets.occasion }),
    ...(facets.recipient.length === 0 ? {} : { recipient: facets.recipient }),
    ...(facets.mood.length === 0 ? {} : { mood: facets.mood }),
    ...(facets.price === undefined ? {} : { price: facets.price }),
    ...(facets.personalisable === undefined ? {} : { personalisable: true as const }),
    ...(facets.inStock === undefined ? {} : { inStock: true as const }),
    sort: facets.sort,
    page: facets.page,
    pageSize: PAGE_SIZE,
  };
}

/** The request as a query string, with array facets comma-joined as the API expects. */
function toQuery(request: ListingRequest): string {
  const params = new URLSearchParams();
  params.set('scope', request.kind);

  const set = (key: string, value: string | undefined): void => {
    if (value !== undefined) params.set(key, value);
  };
  const setList = (key: string, values: readonly string[] | undefined): void => {
    if (values !== undefined && values.length > 0) params.set(key, values.join(','));
  };

  set('category', request.category);
  set('subcategory', request.subcategory);
  set('collection', request.collection);
  if (request.scopeTag !== undefined) {
    params.set('scope_dimension', request.scopeTag.dimension);
    params.set('scope_value', request.scopeTag.value);
  }
  setList('occasion', request.occasion);
  setList('recipient', request.recipient);
  setList('mood', request.mood);
  set('price', request.price);
  if (request.personalisable === true) params.set('personalisable', 'true');
  if (request.inStock === true) params.set('in_stock', 'true');
  params.set('sort', request.sort);
  params.set('page', String(request.page));
  params.set('page_size', String(request.pageSize));

  return params.toString();
}

/**
 * The cache tag a listing response is filed under.
 *
 * Coarse on purpose: one tag per *page identity*, not per facet combination. A
 * product going out of stock must invalidate every filtered view of the category
 * it is in, and a tag per query string would leave the eleven filtered variants
 * of `/candles` serving a sold-out product until their own revalidation window
 * expired. Coarse tags over-invalidate; fine tags under-invalidate, and only one
 * of those two failures is visible to a customer.
 */
function cacheTag(request: ListingRequest): string {
  if (request.kind === 'collection') return `collection:${request.collection ?? ''}`;
  if (request.kind === 'gift') {
    return `gift:${request.scopeTag?.dimension ?? ''}:${request.scopeTag?.value ?? ''}`;
  }
  if (request.kind === 'category') {
    return `category:${request.category ?? ''}${
      request.subcategory === undefined ? '' : `/${request.subcategory}`
    }`;
  }
  return 'listing:shop';
}

/**
 * Fetch one listing page.
 *
 * Returns `undefined` when the category or collection does not exist — the
 * backend answers 404 for an unknown *and* for an unpublished one, so a festive
 * collection built eight weeks ahead (§11.2) cannot be enumerated before its
 * campaign. The caller decides what that means; every listing page calls
 * `notFound()`.
 *
 * A filter that matches nothing is **not** a 404. It is a 200 with an empty
 * grid and a way back, because the page exists and the customer is standing on
 * it — see `EmptyState` in the listing shell.
 */
export async function getListing(request: ListingRequest): Promise<ListingView | undefined> {
  /*
   * The real catalogue without a backend — `static-catalogue.ts` says what that
   * means and what it refuses to fake. It answers `/shop` and nothing else, so
   * every other listing route still 404s rather than rendering an empty grid.
   */
  if (staticCatalogueEnabled()) {
    return staticListing(request.kind);
  }

  const { url, key } = backend();

  const response = await fetch(`${url}/store/listing?${toQuery(request)}`, {
    headers: key === undefined ? {} : { 'x-publishable-api-key': key },
    /*
     * Sixty seconds, matching the PDP. §27.4 is explicit that stock and price
     * must never be baked into a long-lived page, and a listing grid shows both
     * on every tile — so the window that is right for one is right for the
     * other. It is a starting point rather than a measured value.
     */
    next: { revalidate: 60, tags: [cacheTag(request)] },
  });

  if (response.status === 404) return undefined;

  if (!response.ok) {
    throw new Error(
      `Listing request failed: ${String(response.status)} ${response.statusText} — ` +
        `${request.kind} ${cacheTag(request)}`,
    );
  }

  return (await response.json()) as ListingView;
}
