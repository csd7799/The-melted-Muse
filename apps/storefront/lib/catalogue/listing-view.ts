/**
 * The data contract for every page that is a grid of products (§9.2, roadmap E3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE SHAPE FOR SHOP, CATEGORY, SUBCATEGORY AND COLLECTION
 *
 * §9.2's page inventory lists four of them with four different purposes — browse
 * the catalogue, browse a category, browse a curated edit, browse a subcategory —
 * and one body: "faceted filters, sort, grid, pagination". They differ in what
 * decides membership and in the copy above the grid, and in nothing else.
 *
 * Four view models would mean four grids, four facet panels and four pagination
 * implementations, of which three would fall behind. So there is one, and
 * `kind` records which page the customer is on for the cases where it genuinely
 * matters: the breadcrumb trail, the structured data, and whether an empty
 * result is a merchandising problem or a filter the customer can loosen.
 *
 * FACET COUNTS COME FROM THE SERVER, NOT FROM THE PAGE
 *
 * A facet list showing options that lead nowhere is worse than no facet list: it
 * invites a click and answers with an empty grid. Counts are therefore part of
 * the payload rather than derived from `products`, because `products` is one
 * page of twenty-four and the count is over the whole result set. Deriving them
 * from the visible page is the standard way a filter reports "3" and returns 60.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2   Page inventory
 * @see §13.1  Facets
 * @see §11.3  Merchandising rules within a page
 * @see §25.3  "A short block of original copy on every category and collection page"
 */

import type { Currency } from '@tmm/ui/money';

import type { PriceBandId, SortId, TagFacetId } from '../../features/catalogue/facets.ts';

import type { ProductImage, ProductSummary, TagLink } from './product-view.ts';

/**
 * Which listing page this is.
 *
 * `gift` covers §9.3's `/gifts/{occasion}` and `/gifts/for/{recipient}`. They
 * are one kind because they are one mechanism — a tag dimension and a value —
 * and two kinds would be two code paths for the difference between "birthday"
 * and "for her", which is a difference in the data and nowhere else.
 */
export type ListingKind = 'shop' | 'category' | 'collection' | 'gift';

/**
 * One facet option with the number of products that carry it, **within the
 * current result set minus that facet's own contribution**.
 *
 * The exclusion is what makes a multi-select facet usable. If "Birthday" is
 * ticked, the count beside "Anniversary" must be "how many if I also tick this",
 * not "how many that are already birthday". Counted the naive way, every other
 * option in the group reads zero the moment one is selected, and the group
 * becomes a radio button that lies about being a checkbox.
 */
export interface FacetCount {
  readonly value: string;
  readonly count: number;
  /** Already applied. The panel renders it checked without re-deriving state. */
  readonly selected: boolean;
}

export interface ListingFacetCounts {
  readonly occasion: readonly FacetCount[];
  readonly recipient: readonly FacetCount[];
  readonly mood: readonly FacetCount[];
  readonly price: readonly FacetCount[];
  /** Single-value groups, counted the same way so the panel has one shape. */
  readonly personalisable: FacetCount | undefined;
  readonly inStock: FacetCount | undefined;
}

export type FacetGroupId = TagFacetId | 'price';

export interface ListingView {
  readonly kind: ListingKind;

  /** The `<h1>`. "Candles", "Bestsellers", "All products". */
  readonly title: string;

  /**
   * §25.3 — "a short block of original copy on every category and collection
   * page. A page that is only a product grid has nothing to rank on."
   *
   * Optional because it is authored, and an absent paragraph is visible in the
   * admin as a page that has not been finished. Inventing one here would hide
   * exactly the gap §25.3 is asking us to notice.
   */
  readonly intro?: string;

  /** §9.2's "category banner" / "editorial banner". */
  readonly banner?: ProductImage;

  /** Ancestry, nearest last, excluding the page itself. Drives BreadcrumbList. */
  readonly breadcrumbs: readonly TagLink[];

  /** One page of results, already sorted and paginated by the server (§27.2). */
  readonly products: readonly ProductSummary[];

  /** The whole result set, not this page. Drives pagination and "24 of 137". */
  readonly totalCount: number;

  readonly facetCounts: ListingFacetCounts;

  /**
   * §11.3 — "cross-link collections. A 'Birthday gifts' page should link to
   * 'Gifts under ₹1,000' and 'Personalised gifts'."
   *
   * §25.3 calls the same thing "automated internal linking ... so authority
   * flows and nothing is orphaned". Curated upstream; the page renders what it
   * is given, in order.
   */
  readonly crossLinks: readonly TagLink[];

  /**
   * §9.2's subcategory row and §11.1's "curated collections" band — the
   * narrower pages one level down from this one.
   */
  readonly childLinks: readonly TagLink[];

  readonly currency: Currency;

  /** For `<title>` and `<meta name="description">` (§25.3). Authored, with a default. */
  readonly metaTitle: string;
  readonly metaDescription: string;
}

/** What the page asks for. Everything the server needs to answer, and nothing else. */
export interface ListingRequest {
  readonly kind: ListingKind;
  /** `undefined` for `/shop`. */
  readonly category?: string;
  readonly subcategory?: string;
  readonly collection?: string;
  /**
   * The tag that *defines* the page, for `kind: 'gift'`.
   *
   * Deliberately separate from the `occasion`/`recipient` facet arrays below,
   * which are the tags the customer *chose*. Merging them would make the
   * occasion page's own tag look like an applied filter — so the facet panel
   * would offer to remove it, and removing it would land the customer on a page
   * about nothing.
   */
  readonly scopeTag?: {
    readonly dimension: 'occasion' | 'recipient';
    readonly value: string;
  };
  readonly occasion?: readonly string[];
  readonly recipient?: readonly string[];
  readonly mood?: readonly string[];
  readonly price?: PriceBandId;
  readonly personalisable?: true;
  readonly inStock?: true;
  readonly sort: SortId;
  readonly page: number;
  readonly pageSize: number;
}
