import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  headlineVariant,
  toAvailability,
  toProductView,
  toTags,
  toVariantGroups,
  type StoreProductPage,
  type StoreVariant,
} from './from-store-api.ts';

/**
 * The store payload → `ProductView` mapping.
 *
 * Every case here is one where the obvious mapping is wrong. The mechanical
 * parts — copying `title` to `name` — are covered by the whole-payload test at
 * the end and are not worth a case each.
 */

function variant(overrides: Partial<StoreVariant> = {}): StoreVariant {
  return {
    id: 'var_1',
    title: 'Default',
    sku: 'SKU-1',
    price_minor: 129_900,
    compare_at_minor: null,
    available: true,
    unavailable_reason: null,
    options: {},
    ...overrides,
  };
}

function payload(overrides: Partial<StoreProductPage> = {}): StoreProductPage {
  return {
    id: 'prod_1',
    handle: 'amber-oud-soy-candle',
    title: 'Amber & Oud Soy Candle',
    subtitle: null,
    description: 'A slow, resinous amber.',
    variants: [variant()],
    shots: [],
    tags: [],
    personalisable: false,
    bundle: null,
    lead_time_days: 0,
    category: { name: 'Candles', handle: 'candles' },
    seo: { title: null, description: null },
    ...overrides,
  };
}

describe('variant options → groups', () => {
  it('keeps the catalogue’s order rather than sorting', () => {
    /*
     * "200 g" before "1 kg" is a merchandising decision. Alphabetical order puts
     * "1 kg" first, which is both wrong and the kind of wrong nobody reports —
     * it just quietly reorders every size selector in the shop.
     */
    const groups = toVariantGroups([
      variant({ id: 'v1', options: { Size: '200 g', Jar: 'Amber' } }),
      variant({ id: 'v2', options: { Size: '1 kg', Jar: 'Frosted' } }),
    ]);

    assert.deepEqual(
      groups.map((group) => group.label),
      ['Size', 'Jar'],
    );
    assert.deepEqual(
      groups[0]?.options.map((option) => option.value),
      ['200 g', '1 kg'],
    );
  });

  it('marks a value available when ANY variant carrying it can be bought', () => {
    /*
     * The failure this rules out: "Amber" greys out because the 1 kg amber sold
     * out, even though the 200 g amber is on the shelf. Availability belongs to
     * a whole variant, so an option value inherits the best case among the
     * variants that carry it.
     */
    const groups = toVariantGroups([
      variant({
        id: 'v1',
        options: { Size: '1 kg', Jar: 'Amber' },
        available: false,
        unavailable_reason: 'Out of stock',
      }),
      variant({ id: 'v2', options: { Size: '200 g', Jar: 'Amber' }, available: true }),
    ]);

    const jar = groups.find((group) => group.label === 'Jar');
    assert.equal(jar?.options[0]?.available, true);
    assert.equal(jar?.options[0]?.unavailableReason, undefined);
  });

  it('keeps the reason when every variant carrying the value is unavailable', () => {
    // §12.1 — "unavailable combinations disabled with a reason", and §33.2 wants
    // the reason to be the server's sentence rather than a generic one.
    const groups = toVariantGroups([
      variant({
        options: { Jar: 'Matte black' },
        available: false,
        unavailable_reason: 'Out of stock — tell us and we will email you.',
      }),
    ]);

    assert.equal(groups[0]?.options[0]?.available, false);
    assert.equal(
      groups[0]?.options[0]?.unavailableReason,
      'Out of stock — tell us and we will email you.',
    );
  });

  it('defaults to the first AVAILABLE value, not simply the first', () => {
    // Opening on a sold-out size means the price and the button both describe
    // something nobody can buy.
    const groups = toVariantGroups([
      variant({ id: 'v1', options: { Size: '60 g' }, available: false, unavailable_reason: 'Gone' }),
      variant({ id: 'v2', options: { Size: '200 g' }, available: true }),
    ]);

    assert.equal(groups[0]?.defaultValue, '200 g');
  });

  it('produces a URL-safe group id from the option title', () => {
    // The id becomes a key in the selection context and an input name.
    const groups = toVariantGroups([variant({ options: { 'Burn time': '45 h' } })]);
    assert.equal(groups[0]?.id, 'burn-time');
  });

  it('returns nothing for a product with no options', () => {
    // A single-configuration product has no choice to present, and the zone
    // renders nothing rather than an empty "Options" heading.
    assert.deepEqual(toVariantGroups([variant()]), []);
  });
});

describe('headline price', () => {
  it('prices the first available variant, not simply the first', () => {
    const chosen = headlineVariant([
      variant({ id: 'v1', price_minor: 99_900, available: false }),
      variant({ id: 'v2', price_minor: 129_900, available: true }),
    ]);
    assert.equal(chosen?.id, 'v2');
  });

  it('falls back to the first variant when none are available', () => {
    // The page still has to show a price — an out-of-stock product with no price
    // reads as broken rather than as sold out.
    const chosen = headlineVariant([variant({ id: 'v1', available: false })]);
    assert.equal(chosen?.id, 'v1');
  });

  it('ignores a compare-at price that is not a genuine saving', () => {
    /*
     * Medusa reports `original_amount` equal to the calculated amount when no
     * promotion applies. Rendering that as a strikethrough manufactures a
     * discount, which §6.1 forbids by name.
     */
    const view = toProductView(
      payload({ variants: [variant({ price_minor: 129_900, compare_at_minor: 129_900 })] }),
    );
    assert.equal(view.compareAtMinor, undefined);
  });

  it('keeps a compare-at price that is a real saving', () => {
    const view = toProductView(
      payload({ variants: [variant({ price_minor: 129_900, compare_at_minor: 149_900 })] }),
    );
    assert.equal(view.compareAtMinor, 149_900);
  });
});

describe('the variant the delivery estimate asks about (E6)', () => {
  it('carries the headline variant’s engine id, not the product id', () => {
    /*
     * `GET /store/delivery-estimate` takes a `variant_id` because the date turns
     * on that variant's stock state — packed and dispatched, or made to order
     * and scheduled against `production_capacity` (§21.4). A product id cannot
     * answer that question.
     */
    const view = toProductView(
      payload({ variants: [variant({ id: 'variant_abc', available: true })] }),
    );
    assert.equal(view.headlineVariantId, 'variant_abc');
  });

  it('follows the headline variant rather than the first one listed', () => {
    // The price and the date must describe the SAME variant. Two different
    // choices here is a page quoting one variant's price beside another's date.
    const view = toProductView({
      ...payload(),
      variants: [
        variant({ id: 'v_sold_out', available: false }),
        variant({ id: 'v_buyable', available: true }),
      ],
    });
    assert.equal(view.headlineVariantId, 'v_buyable');
  });

  it('is absent rather than empty when the payload carries no variants', () => {
    /*
     * Absent, so the zone declines to render rather than asking the backend
     * about a variant that does not exist — which would 404 and read to the
     * customer as an unserviceable pincode.
     */
    const view = toProductView(payload({ variants: [] }));
    assert.equal(view.headlineVariantId, undefined);
    assert.equal('headlineVariantId' in view, false);
  });
});

describe('availability', () => {
  it('reports a personalisable product as made to order, whatever its stock says', () => {
    /*
     * §21.4 tracks made-to-order items by production capacity per day, not by
     * units — so their unit stock, even at zero, says nothing about whether they
     * can be bought. Reading it as `outOfStock` would refuse to sell the most
     * profitable line in the catalogue.
     */
    const view = toProductView(
      payload({ personalisable: true, variants: [variant({ available: false })] }),
    );
    assert.equal(view.availability, 'madeToOrder');
  });

  it('reports a bundle by its own component-derived stock', () => {
    // §21.3 — purchasable only while every component is, and that is decided
    // server-side rather than re-derived here.
    assert.equal(
      toAvailability(
        payload({
          bundle: { kind: 'fixed', in_stock: false, max_purchasable: 0, lead_time_days: 5 },
        }),
      ),
      'outOfStock',
    );
  });

  it('is in stock while any variant can be bought', () => {
    assert.equal(
      toAvailability(
        payload({
          variants: [variant({ id: 'v1', available: false }), variant({ id: 'v2', available: true })],
        }),
      ),
      'inStock',
    );
  });
});

describe('tags (§21.2)', () => {
  it('groups by §21.2’s four dimensions', () => {
    const grouped = toTags([
      { dimension: 'mood', value: 'warm', label: 'Warm' },
      { dimension: 'occasion', value: 'diwali', label: 'Diwali' },
      { dimension: 'recipient', value: 'mother', label: 'Mother' },
      { dimension: 'attribute', value: 'bestseller', label: 'Bestseller' },
    ]);

    assert.deepEqual(Object.keys(grouped).sort(), [
      'attribute',
      'mood',
      'occasion',
      'recipient',
    ]);
    assert.equal(grouped.mood[0]?.label, 'Warm');
  });

  it('routes occasions to /gifts and everything else to /collections (§9.3, §11.2)', () => {
    const grouped = toTags([
      { dimension: 'occasion', value: 'raksha-bandhan', label: 'Raksha bandhan' },
      { dimension: 'mood', value: 'woody', label: 'Woody' },
    ]);

    assert.equal(grouped.occasion[0]?.href, '/gifts/raksha-bandhan');
    assert.equal(grouped.mood[0]?.href, '/collections/woody');
  });

  it('drops a dimension outside the vocabulary rather than inventing a group', () => {
    // §21.2's vocabulary is closed and validated server-side, so this is
    // unreachable with correct data — and a UI group built from bad data is an
    // unreviewed facet on the highest-traffic page in the site.
    const grouped = toTags([{ dimension: 'room', value: 'bedroom', label: 'Bedroom' }]);
    assert.equal(Object.values(grouped).every((links) => links.length === 0), true);
  });

  it('always returns all four keys, even when the product has no tags', () => {
    // The zone reads every dimension; a missing key would be a runtime error on
    // an untagged product, which is exactly the product a new merchandiser makes.
    const grouped = toTags([]);
    assert.equal(Object.keys(grouped).length, 4);
  });
});

describe('shots (§7.1, §12.1)', () => {
  it('puts the hero lifestyle shot first regardless of upload order', () => {
    // §12.1 says lifestyle first; §7.1's gate guarantees the shot exists but not
    // the order it arrives in.
    const view = toProductView(
      payload({
        shots: [
          { shot_type: 'clean_product', url: '/b.jpg', alt_text: 'b', width_px: 1, height_px: 1 },
          { shot_type: 'hero_lifestyle', url: '/a.jpg', alt_text: 'a', width_px: 1, height_px: 1 },
        ],
      }),
    );

    assert.equal(view.gallery[0]?.src, '/a.jpg');
  });

  it('keeps an unrecognised shot type, last, rather than dropping the photograph', () => {
    /*
     * An unknown type means §7.1's vocabulary grew and this file has not caught
     * up. Hiding a photograph the merchandiser uploaded is a worse failure than
     * showing it in the wrong position — and it must not be able to promote
     * itself into the LCP slot, so it sorts last.
     */
    const view = toProductView(
      payload({
        shots: [
          { shot_type: 'unknown_new_type', url: '/x.jpg', alt_text: 'x', width_px: 1, height_px: 1 },
          { shot_type: 'hero_lifestyle', url: '/a.jpg', alt_text: 'a', width_px: 1, height_px: 1 },
        ],
      }),
    );

    assert.equal(view.gallery.length, 2);
    assert.equal(view.gallery[0]?.src, '/a.jpg');
    assert.equal(view.gallery[1]?.src, '/x.jpg');
  });
});

describe('the whole payload', () => {
  it('maps a realistic product without inventing anything', () => {
    const view = toProductView(
      payload({
        subtitle: 'Hand-poured in Pune',
        personalisable: true,
        lead_time_days: 3,
        tags: [{ dimension: 'mood', value: 'warm', label: 'Warm' }],
        variants: [variant({ options: { Size: '200 g' } })],
      }),
    );

    assert.equal(view.slug, 'amber-oud-soy-candle');
    assert.equal(view.name, 'Amber & Oud Soy Candle');
    assert.equal(view.currency, 'INR');
    assert.deepEqual(view.breadcrumbs, [{ label: 'Candles', href: '/candles' }]);
    assert.equal(view.personalisation?.leadTimeDays, 3);
    assert.equal(view.personalisation?.summary, 'Hand-poured in Pune');

    // The five zones with no data behind them map to empty, so each removes
    // itself rather than rendering a frame around nothing.
    assert.equal(view.reviewSummary.count, 0);
    assert.deepEqual(view.reviews, []);
    assert.deepEqual(view.pairsWith, []);
    assert.deepEqual(view.related, []);
    assert.equal(view.value, undefined);
    assert.equal(view.care, undefined);
    assert.deepEqual(view.specifications, {});
  });

  it('omits the personalisation price and lead time rather than claiming zero', () => {
    /*
     * The rendered page read "Adds ₹0 and 0 working days" — a promise of free,
     * instant personalisation that the studio then contradicts. Nothing models
     * the delta yet (E4.6 prices it server-side) and the seed leaves
     * `lead_time_days` at 0 when the metadata is absent, so both were zeros
     * standing in for "unknown".
     *
     * Absent is not zero. §6.1 forbids manufactured urgency and fake scarcity;
     * a manufactured *saving* is the same failure pointed the other way.
     */
    const view = toProductView(payload({ personalisable: true, lead_time_days: 0 }));

    assert.notEqual(view.personalisation, undefined);
    assert.equal(view.personalisation?.priceDeltaMinor, undefined);
    assert.equal(view.personalisation?.leadTimeDays, undefined);
  });

  it('keeps a lead time the catalogue actually states', () => {
    const view = toProductView(payload({ personalisable: true, lead_time_days: 3 }));
    assert.equal(view.personalisation?.leadTimeDays, 3);
  });

  it('survives a product with no category, no shots and no tags', () => {
    // The state every product is in for the few minutes after it is created.
    const view = toProductView(payload({ category: null, shots: [], tags: [] }));

    assert.deepEqual(view.breadcrumbs, []);
    assert.deepEqual(view.gallery, []);
    assert.equal(view.description, 'A slow, resinous amber.');
  });
});
