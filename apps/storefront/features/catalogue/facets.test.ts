/**
 * §13.1's facets and §25.1's canonical rules.
 *
 * The assertions worth reading twice are the normalisation ones. "One state has
 * exactly one URL" is not a tidiness preference — every extra spelling of the
 * same page is a duplicate in the index, an extra cache entry, and a crawl
 * budget spent twice on one grid of candles. It is also the property the
 * canonical rules below are built on, so if it stops holding, the canonicals
 * stop being correct without anything else visibly breaking.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_SORT,
  EMPTY_FACETS,
  PAGE_SIZE,
  PRICE_BANDS,
  SORT_OPTIONS,
  TAG_FACETS,
  activeFacetCount,
  clearedFacets,
  facetHref,
  indexableEquivalent,
  isFiltered,
  listingCanonicalPath,
  pageWindow,
  parseFacets,
  serialiseFacets,
  toggleTagFacet,
  withPage,
  withPriceBand,
  withSort,
  withToggle,
  type FacetState,
} from './facets.ts';

/** `parseFacets` takes what Next hands a page, so the tests hand it the same. */
function parse(query: string): FacetState {
  return parseFacets(new URLSearchParams(query));
}

describe('§13.1 — the vocabulary', () => {
  it('offers three tag facet groups, each with options', () => {
    assert.deepEqual(
      TAG_FACETS.map((group) => group.id),
      ['occasion', 'recipient', 'mood'],
    );
    for (const group of TAG_FACETS) {
      assert.ok(group.options.length > 0, `${group.id} has no options`);
    }
  });

  it('gives every facet value a label that is not the raw tag', () => {
    // §21.2 stores `raksha-bandhan`; a customer reads "Raksha Bandhan". A group
    // that shipped the stored value as its label is the visible half of a
    // vocabulary leaking into the interface.
    for (const group of TAG_FACETS) {
      for (const option of group.options) {
        assert.notEqual(option.label, option.value, `${group.id}/${option.value} has no label`);
      }
    }
  });

  it('has price bands that do not overlap and leave no gap', () => {
    // ₹1,000 exactly must land in exactly one band. Half-open ranges are the
    // standard way it lands in none.
    for (let index = 1; index < PRICE_BANDS.length; index += 1) {
      const previous = PRICE_BANDS[index - 1];
      const current = PRICE_BANDS[index];
      assert.ok(previous !== undefined && current !== undefined);
      assert.notEqual(previous.maxMinor, undefined, 'only the last band may be open-ended');
      assert.equal((previous.maxMinor ?? 0) + 100, current.minMinor);
    }
    assert.equal(PRICE_BANDS[PRICE_BANDS.length - 1]?.maxMinor, undefined);
  });

  it('§11.3 — the default sort is a decision, and it is `featured`', () => {
    assert.equal(DEFAULT_SORT, 'featured');
    assert.equal(SORT_OPTIONS[0]?.id, DEFAULT_SORT);
  });
});

describe('parsing normalises, so one state has one URL', () => {
  it('reads a filtered, sorted, paginated URL', () => {
    const state = parse('occasion=birthday&mood=warm&price=1000-1999&sort=price-asc&page=3');
    assert.deepEqual(state.occasion, ['birthday']);
    assert.deepEqual(state.mood, ['warm']);
    assert.equal(state.price, '1000-1999');
    assert.equal(state.sort, 'price-asc');
    assert.equal(state.page, 3);
  });

  it('accepts both comma-separated and repeated parameters', () => {
    assert.deepEqual(parse('occasion=birthday,anniversary').occasion, ['birthday', 'anniversary']);
    assert.deepEqual(parse('occasion=birthday&occasion=anniversary').occasion, [
      'birthday',
      'anniversary',
    ]);
  });

  it('re-orders values into vocabulary order, so click order does not fork the URL', () => {
    // THE ASSERTION THIS FILE EXISTS FOR. Ticking anniversary then birthday and
    // ticking birthday then anniversary are the same page, and without this they
    // are two.
    assert.deepEqual(parse('occasion=anniversary,birthday').occasion, ['birthday', 'anniversary']);
    assert.deepEqual(parse('occasion=birthday,anniversary').occasion, ['birthday', 'anniversary']);
  });

  it('de-duplicates', () => {
    assert.deepEqual(parse('occasion=birthday,birthday,birthday').occasion, ['birthday']);
  });

  it('drops values outside §21.2’s vocabulary rather than showing an empty grid', () => {
    // A generated URL space must not become an unbounded set of thin indexable
    // pages, each honestly reporting that nothing matches `xyzzy`.
    assert.deepEqual(parse('occasion=xyzzy').occasion, []);
    assert.deepEqual(parse('occasion=xyzzy,birthday').occasion, ['birthday']);
    // `warm` is a mood, not an occasion. Cross-dimension values are values from
    // somewhere else, which is exactly what §21.2's dimension column prevents.
    assert.deepEqual(parse('occasion=warm').occasion, []);
    assert.deepEqual(parse('mood=warm').mood, ['warm']);
  });

  it('falls back to the default sort and page one for anything it did not offer', () => {
    assert.equal(parse('sort=cheapest').sort, DEFAULT_SORT);
    assert.equal(parse('price=free').price, undefined);
    for (const query of ['page=0', 'page=-4', 'page=abc', 'page=1e9', 'page=99999']) {
      assert.equal(parse(query).page, 1, query);
    }
  });

  it('accepts exactly one spelling of each boolean', () => {
    assert.equal(parse('personalisable=true').personalisable, true);
    assert.equal(parse('in-stock=true').inStock, true);
    for (const query of ['personalisable=1', 'personalisable=yes', 'personalisable']) {
      assert.equal(parse(query).personalisable, undefined, query);
    }
  });

  it('is case-insensitive on the way in and lower-case on the way out', () => {
    assert.deepEqual(parse('occasion=Birthday').occasion, ['birthday']);
  });

  it('parses an empty query into the empty state', () => {
    assert.deepEqual(parse(''), EMPTY_FACETS);
  });
});

describe('serialising never writes a default', () => {
  it('emits nothing for the empty state', () => {
    assert.equal(serialiseFacets(EMPTY_FACETS).toString(), '');
    assert.equal(facetHref('/candles', EMPTY_FACETS), '/candles');
  });

  it('omits the default sort and page one', () => {
    const state = withSort(withPage(EMPTY_FACETS, 1), DEFAULT_SORT);
    assert.equal(facetHref('/shop', state), '/shop');
  });

  it('round-trips: serialise(parse(x)) is stable', () => {
    // Idempotence is the machine-checkable form of "one state, one URL". Every
    // internal link is built by `facetHref`, so if this holds, no two internal
    // links can point at two spellings of one page.
    const queries = [
      'occasion=birthday,anniversary&mood=warm&price=under-999&sort=price-desc&page=2',
      'occasion=anniversary,birthday&page=2&mood=warm&sort=price-desc&price=under-999',
      'personalisable=true&in-stock=true',
      'occasion=xyzzy&sort=nonsense&page=0',
    ];
    for (const query of queries) {
      const once = serialiseFacets(parse(query)).toString();
      const twice = serialiseFacets(parseFacets(new URLSearchParams(once))).toString();
      assert.equal(twice, once, query);
    }
  });

  it('produces the same query string regardless of the order values arrived in', () => {
    assert.equal(
      facetHref('/shop', parse('mood=woody,warm&occasion=anniversary,birthday')),
      facetHref('/shop', parse('occasion=birthday,anniversary&mood=warm,woody')),
    );
  });
});

describe('transitions', () => {
  it('toggling a facet adds it, and toggling again removes it', () => {
    const on = toggleTagFacet(EMPTY_FACETS, 'occasion', 'birthday');
    assert.deepEqual(on.occasion, ['birthday']);
    assert.deepEqual(toggleTagFacet(on, 'occasion', 'birthday').occasion, []);
  });

  it('every filter change returns to page one', () => {
    // Narrowing a filter on page seven lands on a page that no longer exists,
    // and the customer reads the empty grid as "there is nothing".
    const deep = withPage(parse('occasion=birthday'), 7);
    assert.equal(deep.page, 7);
    assert.equal(toggleTagFacet(deep, 'mood', 'warm').page, 1);
    assert.equal(withPriceBand(deep, 'under-999').page, 1);
    assert.equal(withToggle(deep, 'personalisable', true).page, 1);
    assert.equal(withSort(deep, 'price-asc').page, 1);
  });

  it('paging keeps every filter', () => {
    const state = withPage(parse('occasion=birthday&mood=warm&sort=price-asc'), 4);
    assert.deepEqual(state.occasion, ['birthday']);
    assert.deepEqual(state.mood, ['warm']);
    assert.equal(state.sort, 'price-asc');
    assert.equal(state.page, 4);
  });

  it('selecting a price band replaces rather than accumulates', () => {
    const first = withPriceBand(EMPTY_FACETS, 'under-999');
    assert.equal(withPriceBand(first, '2000-3499').price, '2000-3499');
    assert.equal(withPriceBand(first, undefined).price, undefined);
  });

  it('turning a boolean off removes the key rather than setting it false', () => {
    // `?personalisable=false` would be a second spelling of the unfiltered page.
    const on = withToggle(EMPTY_FACETS, 'personalisable', true);
    const off = withToggle(on, 'personalisable', false);
    assert.equal(off.personalisable, undefined);
    assert.equal(serialiseFacets(off).toString(), '');
  });

  it('clear-all keeps the sort the customer chose', () => {
    const state = parse('occasion=birthday&mood=warm&sort=price-desc&page=3');
    const cleared = clearedFacets(state);
    assert.equal(activeFacetCount(cleared), 0);
    assert.equal(cleared.sort, 'price-desc');
    assert.equal(cleared.page, 1);
  });

  it('counts active filters, and does not count sort or page', () => {
    assert.equal(activeFacetCount(parse('sort=price-asc&page=6')), 0);
    assert.equal(isFiltered(parse('sort=price-asc&page=6')), false);
    assert.equal(activeFacetCount(parse('occasion=birthday,wedding&price=under-999')), 3);
    assert.equal(isFiltered(parse('personalisable=true')), true);
  });
});

describe('§25.1 — canonicals', () => {
  it('sends a filtered view to the unfiltered page', () => {
    assert.equal(listingCanonicalPath('/candles', parse('mood=warm')), '/candles');
    assert.equal(listingCanonicalPath('/candles', parse('price=under-999')), '/candles');
    assert.equal(listingCanonicalPath('/shop', parse('personalisable=true')), '/shop');
  });

  it('sends a sorted view to the unsorted page', () => {
    assert.equal(listingCanonicalPath('/candles', parse('sort=price-desc')), '/candles');
  });

  it('self-canonicalises page two and beyond, unfiltered', () => {
    // §25.1 asks for "crawlable links on paginated category pages". Declaring
    // page 7 a duplicate of page 1 makes every product on it reachable only from
    // a page that has disclaimed itself — which is how the tail of a catalogue
    // quietly leaves the index.
    assert.equal(listingCanonicalPath('/candles', parse('page=7')), '/candles?page=7');
    assert.equal(listingCanonicalPath('/candles', parse('mood=warm&page=7')), '/candles?page=7');
  });

  it('§9.3’s allow-list — a single high-volume occasion canonicalises to its landing page', () => {
    // `/shop?occasion=birthday` and `/gifts/birthday` are the same products at
    // two addresses, and the second is the one with the editorial copy.
    assert.equal(indexableEquivalent(parse('occasion=birthday')), '/gifts/birthday');
    assert.equal(listingCanonicalPath('/shop', parse('occasion=birthday')), '/gifts/birthday');
    assert.equal(listingCanonicalPath('/shop', parse('occasion=anniversary')), '/gifts/anniversary');
  });

  it('refuses the allow-list for anything that is not the same set of products', () => {
    // A subset must never canonicalise to a superset: the page then declares
    // itself a duplicate of a page showing different products, and drops out of
    // the index altogether rather than merging with it.
    assert.equal(indexableEquivalent(parse('occasion=birthday&price=under-999')), undefined);
    assert.equal(indexableEquivalent(parse('occasion=birthday,anniversary')), undefined);
    assert.equal(indexableEquivalent(parse('occasion=birthday&page=2')), undefined);
    assert.equal(indexableEquivalent(parse('occasion=birthday&sort=price-asc')), undefined);
    // An occasion with no landing page is just a filter.
    assert.equal(indexableEquivalent(parse('occasion=thank-you')), undefined);
  });
});

describe('§25.1 — pagination is links, not scroll', () => {
  it('reports one page when everything fits', () => {
    const window = pageWindow(1, PAGE_SIZE);
    assert.equal(window.total, 1);
    assert.equal(window.previous, undefined);
    assert.equal(window.next, undefined);
    assert.deepEqual(window.numbers, [1]);
  });

  it('reports no pagination for an empty result rather than zero pages', () => {
    const window = pageWindow(1, 0);
    assert.equal(window.total, 1);
    assert.deepEqual(window.numbers, [1]);
  });

  it('rounds a partial last page up', () => {
    assert.equal(pageWindow(1, PAGE_SIZE + 1).total, 2);
  });

  it('clamps a page past the end back onto the last real page', () => {
    const window = pageWindow(99, PAGE_SIZE * 3);
    assert.equal(window.current, 3);
    assert.equal(window.next, undefined);
  });

  it('windows a long run, keeping the first and last reachable', () => {
    const window = pageWindow(10, PAGE_SIZE * 20);
    assert.equal(window.total, 20);
    // 1 … 9 10 11 … 20 — `0` is the gap the renderer draws as an ellipsis.
    assert.deepEqual(window.numbers, [1, 0, 9, 10, 11, 0, 20]);
    assert.equal(window.previous, 9);
    assert.equal(window.next, 11);
  });

  it('never emits two gaps in a row', () => {
    for (const current of [1, 2, 3, 10, 19, 20]) {
      const { numbers } = pageWindow(current, PAGE_SIZE * 20);
      for (let index = 1; index < numbers.length; index += 1) {
        assert.ok(
          !(numbers[index] === 0 && numbers[index - 1] === 0),
          `two gaps in a row at page ${String(current)}`,
        );
      }
    }
  });
});
