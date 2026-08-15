/*
 * Relative imports for the same reason `features/navigation/primary-nav.ts`
 * uses them: this file is covered by `node --test`, which reads specifiers
 * literally and has no bundler behind it to resolve the `@/` alias.
 *
 * `@tmm/catalogue` is imported **for types only**, and that is deliberate rather
 * than incidental. The values below are checked against §21.2's closed
 * vocabulary at compile time — a facet naming a tag no product can carry fails
 * `tsc` — while nothing is imported at runtime, so this module and its test run
 * on a checkout with no `dist/` and no install. A runtime import would trade a
 * compile-time guarantee for a build step in the one test job that deliberately
 * has none.
 */
import type { TagValue } from '@tmm/catalogue';

/**
 * §13.1's facets, as URL state.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FILTERS LIVE IN THE URL, AND THAT IS AN ARCHITECTURAL DECISION
 *
 * `TECHNICAL_ARCHITECTURE.md` §12's state table puts "filters, sort, pagination,
 * gift-finder answers" in **URL search params**, and gives three reasons:
 * "shareable, back-button correct, indexable per §9.3's canonical rules, and it
 * costs zero JavaScript".
 *
 * The last one is the one that decides the shape of everything below. If facet
 * state lived in React state, every filter link would be a button, the grid
 * would need a client component, and §29.2's 150 KB category budget would be
 * spent on re-implementing what an anchor tag already does. So a facet is a
 * link, the page is a server component, and this module is the pure function
 * between the two.
 *
 * ONE STATE HAS EXACTLY ONE URL
 *
 * `?occasion=birthday,anniversary` and `?occasion=anniversary,birthday` describe
 * the same page. Left alone that is two URLs, two cache entries, two crawls and
 * two sets of duplicate content — and it happens naturally, because the order
 * depends on which checkbox the customer clicked first.
 *
 * So parsing **normalises**: values are de-duplicated and re-ordered into
 * vocabulary order, defaults are dropped, and `serialiseFacets` emits keys in a
 * fixed sequence. `serialiseFacets(parseFacets(x))` is therefore idempotent, and
 * `facets.test.ts` asserts it. That single property is what makes the canonical
 * rules below cheap.
 *
 * UNKNOWN VALUES ARE DROPPED, NOT PASSED THROUGH
 *
 * §21.2's vocabulary is closed. A request for `?occasion=xyzzy` is either a typo
 * or a crawler walking a generated URL space, and answering it with "0 products
 * match" builds an unbounded set of thin, empty, indexable pages out of a query
 * string. Dropping it means the customer sees the unfiltered page, which is the
 * page they asked for as far as we can tell.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §13.1  Search capability — the facet list
 * @see §9.3   URL structure — filtered views are query parameters
 * @see §25.1  Technical SEO — filtered and sorted views canonicalise to the base
 * @see §11.3  Merchandising rules within a page — the default sort
 */

/* ========================================================================== *
 * THE VOCABULARY
 * ========================================================================== */

/**
 * §11.3 — "never sort a category by nothing. The default sort is a merchandising
 * decision."
 *
 * `featured` is that decision, and it is the one `defaultCollectionSort` in
 * `@tmm/catalogue` implements: in-stock first, then §11.2a's hero, then
 * bestseller rank. It is deliberately *not* called "relevance" — there is no
 * query to be relevant to on a category page, and a name that describes nothing
 * is how a sort order stops being a decision.
 */
export const SORT_OPTIONS = [
  { id: 'featured', label: 'Featured' },
  { id: 'price-asc', label: 'Price: low to high' },
  { id: 'price-desc', label: 'Price: high to low' },
  { id: 'newest', label: 'Newest' },
  { id: 'rating', label: 'Best rated' },
] as const;

export type SortId = (typeof SORT_OPTIONS)[number]['id'];

export const DEFAULT_SORT: SortId = 'featured';

/**
 * §13.2's budget bands, reused as §13.1's "price band" facet.
 *
 * The gift finder asks "what is your budget?" and offers exactly these four
 * ranges. A shop page offering a different four would be the same question
 * answered twice in two vocabularies, and the customer who came through the gift
 * finder would arrive at a grid whose filters do not match the answer they just
 * gave.
 *
 * `maxMinor` is **inclusive** and `undefined` on the open top band. Half-open
 * ranges written as `< 100_000` are the standard way ₹1,000 exactly ends up in
 * neither band or in both.
 */
export const PRICE_BANDS = [
  { id: 'under-999', label: 'Under ₹999', minMinor: 0, maxMinor: 99_900 },
  { id: '1000-1999', label: '₹1,000 – ₹1,999', minMinor: 100_000, maxMinor: 199_900 },
  { id: '2000-3499', label: '₹2,000 – ₹3,499', minMinor: 200_000, maxMinor: 349_900 },
  { id: '3500-plus', label: '₹3,500 and above', minMinor: 350_000, maxMinor: undefined },
] as const;

export type PriceBandId = (typeof PRICE_BANDS)[number]['id'];

/**
 * The three tag dimensions that are facets.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY `attribute` IS NOT ONE OF THEM, AND WHY COLOUR AND SIZE ARE ABSENT
 *
 * §21.2 has four dimensions and §13.1 lists nine facets. Neither list is what
 * appears here, and both omissions are decisions.
 *
 * `attribute` is not a facet group because its values are not alternatives to
 * one another. "Personalisable", "bundle", "bestseller" and "new" are four
 * unrelated yes/no questions wearing one dimension's clothes, and a checkbox
 * list headed "Attribute" containing them asks the customer to think in our
 * schema. §13.1 agrees — it lists "personalisable yes/no" as its own facet, not
 * as a value in a group — so `personalisable` is a boolean below and the rest
 * are collections (§11.2) rather than filters.
 *
 * **Colour and size are deliberately not built.** §13.1 lists both, and both are
 * variant option values in the commerce engine: free text, per product, with no
 * closed vocabulary anywhere. A facet built on free text ships as "Amber",
 * "amber" and "Amber glass" — three facets, one jar — and the fix is a
 * normalised option-value vocabulary in E2, not a `toLowerCase()` here. They
 * arrive with Meilisearch's facet distribution in E9, which is where §13.1's
 * facets are specified to come from in the first place. Building a broken
 * version now would make the gap invisible.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface FacetOption {
  /** The value stored on the tag, and the value that appears in the URL. */
  readonly value: string;
  /** What the customer reads. §21.2 is explicit that the label is not the tag. */
  readonly label: string;
}

export interface TagFacetGroup {
  readonly id: TagFacetId;
  readonly label: string;
  readonly options: readonly FacetOption[];
}

export type TagFacetId = 'occasion' | 'recipient' | 'mood';

/*
 * `satisfies` against `TagValue<...>` is the gate.
 *
 * Every `value` below must be a member of §21.2's vocabulary as `@tmm/catalogue`
 * declares it. Add a facet for an occasion nobody can tag and this file stops
 * compiling — which is the failure we want, because the alternative is a filter
 * that is always empty and a customer who concludes the shop is broken.
 *
 * The reverse is not enforced, on purpose: the vocabulary may legitimately hold
 * values that are not worth a facet. `TAG_VOCABULARY` is what a product may
 * carry; this is what the shop page offers, which is a merchandising decision.
 */
export const TAG_FACETS = [
  {
    id: 'occasion',
    label: 'Occasion',
    options: [
      { value: 'birthday', label: 'Birthday' },
      { value: 'anniversary', label: 'Anniversary' },
      { value: 'wedding', label: 'Wedding' },
      { value: 'diwali', label: 'Diwali' },
      { value: 'raksha-bandhan', label: 'Raksha Bandhan' },
      { value: 'housewarming', label: 'Housewarming' },
      { value: 'thank-you', label: 'Thank you' },
      { value: 'just-because', label: 'Just because' },
    ] satisfies readonly { value: TagValue<'occasion'>; label: string }[],
  },
  {
    id: 'recipient',
    label: 'Recipient',
    options: [
      { value: 'partner', label: 'Partner' },
      { value: 'mother', label: 'Mother' },
      { value: 'father', label: 'Father' },
      { value: 'friend', label: 'Friend' },
      { value: 'sibling', label: 'Sibling' },
      { value: 'colleague', label: 'Colleague' },
      { value: 'self', label: 'Myself' },
    ] satisfies readonly { value: TagValue<'recipient'>; label: string }[],
  },
  {
    /*
     * §10.1a and §13.1 both call this "mood or scent"; §21.2 stores it as
     * `mood`. The heading is the customer's word and the id is the schema's,
     * which is the right way round — renaming the dimension to match a heading
     * would be a migration, and renaming the heading to match the dimension
     * would put "Mood" above a list of scent families.
     */
    id: 'mood',
    label: 'Mood & scent',
    options: [
      { value: 'calming', label: 'Calming' },
      { value: 'fresh', label: 'Fresh' },
      { value: 'warm', label: 'Warm' },
      { value: 'sweet', label: 'Sweet' },
      { value: 'floral', label: 'Floral' },
      { value: 'woody', label: 'Woody' },
      { value: 'festive', label: 'Festive' },
    ] satisfies readonly { value: TagValue<'mood'>; label: string }[],
  },
] as const satisfies readonly TagFacetGroup[];

/**
 * How many products a listing page shows before paginating.
 *
 * Twenty-four is two full rows at twelve columns and four rows at six, which
 * means it divides evenly into every grid width the page uses. It also matches
 * `LAUNCH_COLLECTIONS`' bestseller limit, so "Bestsellers" is exactly one page.
 */
export const PAGE_SIZE = 24;

/* ========================================================================== *
 * THE STATE
 * ========================================================================== */

/**
 * Everything a listing URL can say, normalised.
 *
 * Note what is *not* here: the category, the collection slug, the subcategory.
 * Those are path segments (§9.3), not facets, and keeping them out means this
 * module works identically for `/shop`, `/candles` and
 * `/collections/bestsellers` without knowing which it is looking at.
 */
export interface FacetState {
  readonly occasion: readonly string[];
  readonly recipient: readonly string[];
  readonly mood: readonly string[];
  /** Single-select: two budgets at once is a question nobody asks. */
  readonly price?: PriceBandId;
  /** §13.1's "personalisable yes/no". Absent means "no opinion", not "false". */
  readonly personalisable?: true;
  /** §13.1's "in stock". §11.3 demotes rather than hides; this hides on request. */
  readonly inStock?: true;
  readonly sort: SortId;
  /** 1-based. Always present, so callers never branch on `undefined`. */
  readonly page: number;
}

export const EMPTY_FACETS: FacetState = Object.freeze({
  occasion: Object.freeze([]),
  recipient: Object.freeze([]),
  mood: Object.freeze([]),
  sort: DEFAULT_SORT,
  page: 1,
});

/** What Next hands a server component as `searchParams`. */
export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>;

/* ========================================================================== *
 * PARSING
 * ========================================================================== */

/** Flatten Next's `string | string[]` into a list of comma-split, trimmed values. */
function rawValues(raw: string | string[] | undefined): readonly string[] {
  if (raw === undefined) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '');
}

/**
 * Keep only values the group knows, in the group's own order.
 *
 * The re-ordering is the normalisation that makes one state one URL, and taking
 * the *group's* order rather than sorting alphabetically means the URL reads in
 * the same sequence as the checkboxes the customer ticked.
 */
function knownValues(group: TagFacetGroup, requested: readonly string[]): readonly string[] {
  const asked = new Set(requested);
  return group.options.filter((option) => asked.has(option.value)).map((option) => option.value);
}

function groupFor(id: TagFacetId): TagFacetGroup {
  /*
   * A non-null assertion would be shorter and would also be the reason a typo in
   * a caller becomes `undefined.options` at request time. `TagFacetId` is a
   * closed union, so this branch is unreachable — and unreachable code that
   * throws is how it stays unreachable.
   */
  const group = TAG_FACETS.find((candidate) => candidate.id === id);
  if (group === undefined) {
    throw new Error(`\`${id}\` is not one of the facet groups declared in TAG_FACETS.`);
  }
  return group;
}

/**
 * A page number, or 1.
 *
 * `?page=0`, `?page=-3`, `?page=abc` and `?page=1e9` all mean "the customer or
 * the crawler sent something we did not offer", and all resolve to page one
 * rather than to an error. `PAGE_CEILING` is not a limit on the catalogue — it
 * is a limit on how far a generated URL can push the API before the page falls
 * back, which is otherwise a free way to ask the database for offset 40 billion.
 */
const PAGE_CEILING = 500;

function parsePage(raw: string | string[] | undefined): number {
  const [first] = rawValues(raw);
  if (first === undefined) return 1;
  if (!/^[0-9]+$/u.test(first)) return 1;
  const page = Number.parseInt(first, 10);
  if (page < 1 || page > PAGE_CEILING) return 1;
  return page;
}

/**
 * Read a listing URL's query string into normalised state.
 *
 * Total: every input produces a valid `FacetState`. There is no error branch,
 * because there is no useful thing to do with a malformed filter that is better
 * than showing the customer the products.
 */
export function parseFacets(params: RawSearchParams | URLSearchParams): FacetState {
  const get = (key: string): string | string[] | undefined =>
    params instanceof URLSearchParams
      ? (params.getAll(key) as string[])
      : (params as RawSearchParams)[key];

  const sortAsked = rawValues(get('sort'))[0];
  const sort = SORT_OPTIONS.find((option) => option.id === sortAsked)?.id ?? DEFAULT_SORT;

  const priceAsked = rawValues(get('price'))[0];
  const price = PRICE_BANDS.find((band) => band.id === priceAsked)?.id;

  /*
   * `?personalisable=true` and nothing else. Not `=1`, not a bare
   * `?personalisable`, not `=yes`. One spelling per state, or the "one state,
   * one URL" property this module rests on is untrue for the boolean facets and
   * the canonical rules quietly stop holding.
   */
  const isOn = (key: string): true | undefined =>
    rawValues(get(key))[0] === 'true' ? true : undefined;

  return {
    occasion: knownValues(groupFor('occasion'), rawValues(get('occasion'))),
    recipient: knownValues(groupFor('recipient'), rawValues(get('recipient'))),
    mood: knownValues(groupFor('mood'), rawValues(get('mood'))),
    ...(price === undefined ? {} : { price }),
    ...(isOn('personalisable') === undefined ? {} : { personalisable: true as const }),
    ...(isOn('in-stock') === undefined ? {} : { inStock: true as const }),
    sort,
    page: parsePage(get('page')),
  };
}

/* ========================================================================== *
 * SERIALISING
 * ========================================================================== */

/**
 * State back to a query string.
 *
 * **Defaults are never written.** `?sort=featured&page=1` is the same page as no
 * query string at all, and emitting it would mean every unfiltered category page
 * had two addresses — the one the customer typed and the one every internal link
 * pointed at. Key order is fixed for the same reason.
 */
export function serialiseFacets(state: FacetState): URLSearchParams {
  const params = new URLSearchParams();

  for (const group of TAG_FACETS) {
    const values = state[group.id];
    if (values.length > 0) params.set(group.id, values.join(','));
  }

  if (state.price !== undefined) params.set('price', state.price);
  if (state.personalisable === true) params.set('personalisable', 'true');
  if (state.inStock === true) params.set('in-stock', 'true');
  if (state.sort !== DEFAULT_SORT) params.set('sort', state.sort);
  if (state.page !== 1) params.set('page', String(state.page));

  return params;
}

/** A path plus its normalised query, ready for an `href`. */
export function facetHref(basePath: string, state: FacetState): string {
  const query = serialiseFacets(state).toString();
  return query === '' ? basePath : `${basePath}?${query}`;
}

/* ========================================================================== *
 * TRANSITIONS — what a facet link actually does
 * ========================================================================== */

/**
 * Every transition resets to page one.
 *
 * Narrowing a filter while on page seven lands on a page that no longer exists,
 * and the customer reads an empty grid as "there is nothing", not as "you are
 * past the end". It is the single most common bug in faceted navigation and it
 * is fixed once, here, rather than at each call site.
 */
function firstPage(state: FacetState): FacetState {
  return { ...state, page: 1 };
}

export function toggleTagFacet(state: FacetState, id: TagFacetId, value: string): FacetState {
  const group = groupFor(id);
  const current = state[id];
  const next = current.includes(value)
    ? current.filter((entry) => entry !== value)
    : knownValues(group, [...current, value]);

  return firstPage({ ...state, [id]: next });
}

export function withPriceBand(state: FacetState, band: PriceBandId | undefined): FacetState {
  const { price: _dropped, ...rest } = state;
  return firstPage(band === undefined ? { ...rest } : { ...rest, price: band });
}

export function withToggle(
  state: FacetState,
  key: 'personalisable' | 'inStock',
  on: boolean,
): FacetState {
  if (!on) {
    const next = { ...state };
    delete (next as { personalisable?: true; inStock?: true })[key];
    return firstPage(next);
  }
  return firstPage({ ...state, [key]: true as const });
}

/** Sort changes reset to page one; the sort itself is a filter of a kind. */
export function withSort(state: FacetState, sort: SortId): FacetState {
  return firstPage({ ...state, sort });
}

/** Paging keeps every filter and changes only the page. */
export function withPage(state: FacetState, page: number): FacetState {
  return { ...state, page: Math.max(1, Math.min(PAGE_CEILING, Math.trunc(page))) };
}

/**
 * "Clear all" keeps the sort.
 *
 * Sort is a preference the customer expressed about how to read the page;
 * filters are a statement about which products they want. Resetting the first
 * along with the second is the kind of over-helpfulness that makes a control
 * feel unpredictable.
 */
export function clearedFacets(state: FacetState): FacetState {
  return { ...EMPTY_FACETS, sort: state.sort };
}

/** How many filters are on. Drives the "Filters (3)" button label on mobile. */
export function activeFacetCount(state: FacetState): number {
  return (
    state.occasion.length +
    state.recipient.length +
    state.mood.length +
    (state.price === undefined ? 0 : 1) +
    (state.personalisable === true ? 1 : 0) +
    (state.inStock === true ? 1 : 0)
  );
}

/** Is this a filtered view, in §25.1's sense? Sort and page are not filters. */
export function isFiltered(state: FacetState): boolean {
  return activeFacetCount(state) > 0;
}

/* ========================================================================== *
 * §25.1 — CANONICALS
 * ========================================================================== */

/**
 * §9.3's allow-list: a filter combination that already has a real page.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §9.3: "filter combinations ... carry a canonical tag to the unfiltered
 * category page, **except for a small allow-list of high-search-volume
 * combinations that are given their own indexable landing pages**."
 *
 * Those landing pages are not hypothetical — §9.3's own URL table has
 * `/gifts/{occasion}`, and `LAUNCH_COLLECTIONS` in `@tmm/catalogue` defines
 * `birthday-gifts` and `anniversary-gifts` as automatic collections over exactly
 * the same tag rule. So `/shop?occasion=birthday` and `/gifts/birthday` are the
 * same set of products at two addresses, which is duplicate content created by
 * our own facet UI.
 *
 * This function is the resolution: when a filtered view is *exactly* one
 * high-volume occasion and nothing else, its canonical is the occasion page
 * rather than the base page. The customer keeps the filtered grid they clicked
 * on; the crawler is sent to the page with the editorial copy, the curated
 * order, and the accumulated authority.
 *
 * WHY IT IS THIS NARROW. "Exactly one occasion, no other facet, page one,
 * default sort" is the only case where the two pages provably show the same
 * products. `?occasion=birthday&price=under-999` is a *subset* of
 * `/gifts/birthday`, and pointing a canonical at a page that shows different
 * products is how a page drops out of the index entirely. When a combination
 * earns a landing page, it gets a row here and a real route — not a looser rule.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const OCCASION_LANDING_PAGES: readonly string[] = ['birthday', 'anniversary'];

export function indexableEquivalent(state: FacetState): string | undefined {
  if (state.page !== 1 || state.sort !== DEFAULT_SORT) return undefined;
  if (activeFacetCount(state) !== 1) return undefined;

  const [occasion] = state.occasion;
  if (occasion === undefined || !OCCASION_LANDING_PAGES.includes(occasion)) return undefined;

  return `/gifts/${occasion}`;
}

/**
 * The canonical path for a listing view (§25.1).
 *
 * Three rules, in order:
 *
 *   1. A combination with its own landing page canonicalises **to that page**
 *      (§9.3's allow-list, above).
 *   2. **Page 2 and beyond canonicalise to themselves.** §25.1 says filtered and
 *      sorted views canonicalise to the base category; pagination is neither.
 *      Sending page 7 to page 1 is the classic way to make every product below
 *      the first twenty-four undiscoverable, because the only links to them are
 *      on a page that has declared itself a duplicate. §25.1's own next line —
 *      "crawlable links on paginated category pages" — is asking for the
 *      opposite. Filters are stripped, so the paginated canonical is the
 *      *unfiltered* page N.
 *   3. Everything else — any filter, any non-default sort — canonicalises to the
 *      bare base path.
 *
 * Returns a path, not a URL. `canonicalUrl` in `lib/url/routes.ts` owns the
 * origin and the trailing-slash rule; two places deciding what a canonical looks
 * like is how they come to disagree.
 */
export function listingCanonicalPath(basePath: string, state: FacetState): string {
  const landing = indexableEquivalent(state);
  if (landing !== undefined) return landing;

  if (state.page > 1) return `${basePath}?page=${String(state.page)}`;

  return basePath;
}

/* ========================================================================== *
 * PAGINATION
 * ========================================================================== */

export interface PageWindow {
  readonly current: number;
  readonly total: number;
  readonly previous?: number;
  readonly next?: number;
  /** The page numbers to render as links, with `0` standing for a gap. */
  readonly numbers: readonly number[];
}

/**
 * The page numbers a paginated listing renders.
 *
 * §25.1: "crawlable links on paginated category pages — infinite scroll must
 * have an indexable fallback." So this returns *links*, always, and the grid
 * never depends on JavaScript to reach page two.
 *
 * A window rather than every page: a 40-page category rendering 40 anchors dumps
 * its whole link equity into pagination and gives the customer a wall of digits.
 * First and last are always present so the ends stay one click away; `0` marks
 * where the run was cut, and the renderer draws an ellipsis rather than a link.
 */
export function pageWindow(current: number, totalItems: number, pageSize = PAGE_SIZE): PageWindow {
  const total = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(1, current), total);

  const numbers: number[] = [];
  const push = (value: number): void => {
    if (numbers[numbers.length - 1] !== value) numbers.push(value);
  };

  for (let candidate = 1; candidate <= total; candidate += 1) {
    const nearEnd = candidate === 1 || candidate === total;
    const nearCurrent = Math.abs(candidate - page) <= 1;
    if (nearEnd || nearCurrent) push(candidate);
    else push(0);
  }

  return {
    current: page,
    total,
    ...(page > 1 ? { previous: page - 1 } : {}),
    ...(page < total ? { next: page + 1 } : {}),
    numbers,
  };
}
