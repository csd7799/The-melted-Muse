import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CartCurrencyError,
  toAddress,
  toCartView,
  toLine,
  toMinorUnits,
  toShippingChoice,
  toTotals,
  type StoreCart,
} from './from-store-cart.ts';

/**
 * The cart mapping, which is where the money is.
 *
 * Every case here is one that produced a *plausible* wrong answer rather than a
 * crash — a rupee lost to floating point, a free-delivery promise nobody made,
 * four cart lines all called "Standard". Those are the ones worth a test,
 * because none of them look wrong in a screenshot.
 */

function cart(overrides: Partial<StoreCart> = {}): StoreCart {
  return { id: 'cart_1', currency_code: 'inr', ...overrides };
}

describe('toMinorUnits', () => {
  it('converts rupees to paise', () => {
    assert.equal(toMinorUnits(1299), 129900);
    assert.equal(toMinorUnits(49.5), 4950);
  });

  it('rounds rather than truncating', () => {
    // 0.29 * 100 is 28.999999999999996 in IEEE 754. `Math.trunc` gives 28 — a
    // paisa quietly lost. Most amounts are exact (12.99 * 100 really is 1299),
    // which is why truncation survives casual testing and fails in production.
    assert.equal(toMinorUnits(0.29), 29);
    assert.equal(toMinorUnits(8.61), 861);
    assert.equal(toMinorUnits(12.99), 1299);
  });

  it('treats absent as zero', () => {
    assert.equal(toMinorUnits(null), 0);
    assert.equal(toMinorUnits(undefined), 0);
  });
});

describe('toLine', () => {
  it('prefers the product title over the line title', () => {
    // Medusa's line `title` is the *variant* title on a v2 cart — "Standard" on
    // every seeded product. Preferring it renders a cart of identical rows.
    const line = toLine({
      id: 'li_1',
      title: 'Standard',
      product_title: 'Amber & Oud Soy Candle',
      quantity: 1,
      unit_price: 1299,
    });
    assert.equal(line.productName, 'Amber & Oud Soy Candle');
  });

  it('drops a variant title that merely repeats the product name', () => {
    const line = toLine({
      id: 'li_1',
      product_title: 'Motichoor Candle',
      variant_title: 'Motichoor Candle',
      quantity: 1,
      unit_price: 49,
    });
    assert.equal(line.variantTitle, undefined);
  });

  it('keeps a variant title that says something', () => {
    const line = toLine({
      id: 'li_1',
      product_title: 'Amber & Oud Soy Candle',
      variant_title: '350 g / Amber glass',
      quantity: 1,
      unit_price: 1799,
    });
    assert.equal(line.variantTitle, '350 g / Amber glass');
  });

  it('falls back to unit × quantity when totals have not been computed', () => {
    // A cart read straight after a line-item POST can arrive before totals are
    // recalculated. Rendering zero for the line just added is the version of
    // this bug that gets reported.
    const line = toLine({ id: 'li_1', quantity: 3, unit_price: 100, total: null });
    assert.equal(line.lineTotalMinor, 30000);
  });

  it('uses the computed total when there is one', () => {
    const line = toLine({ id: 'li_1', quantity: 3, unit_price: 100, total: 270 });
    assert.equal(line.lineTotalMinor, 27000);
  });
});

describe('toTotals', () => {
  it('leaves delivery absent until a method is chosen', () => {
    // Absent is not zero. Printing "Free" before anyone has given a pincode is
    // a promise §6.1 forbids, and one the checkout would then take back.
    const totals = toTotals(cart({ subtotal: 1299, shipping_total: 0, total: 1299 }));
    assert.equal(totals.shippingMinor, undefined);
  });

  it('reports zero delivery once a free method is actually chosen', () => {
    const totals = toTotals(
      cart({
        subtotal: 1299,
        shipping_total: 0,
        total: 1299,
        shipping_methods: [{ id: 'sm_1', shipping_option_id: 'so_1', amount: 0 }],
      }),
    );
    assert.equal(totals.shippingMinor, 0);
  });

  it('converts every figure to paise', () => {
    const totals = toTotals(
      cart({
        subtotal: 1299,
        tax_total: 64.95,
        discount_total: 100,
        total: 1263.95,
        shipping_methods: [{ id: 'sm_1', shipping_option_id: 'so_1', amount: 79 }],
        shipping_total: 79,
      }),
    );
    assert.deepEqual(totals, {
      subtotalMinor: 129900,
      shippingMinor: 7900,
      taxMinor: 6495,
      discountMinor: 10000,
      totalMinor: 126395,
    });
  });
});

describe('toAddress', () => {
  it('treats a fully-null address record as no address', () => {
    // Medusa returns one of these for a cart that has never had an address.
    // Treating it as real makes the checkout form render the customer's
    // half-typed edits back to them as empty strings.
    assert.equal(
      toAddress({ first_name: null, address_1: null, postal_code: null }),
      undefined,
    );
    assert.equal(toAddress(null), undefined);
  });

  it('reads an address that has a pincode', () => {
    const address = toAddress({
      first_name: 'Asha',
      last_name: 'Menon',
      address_1: '12 Rose Lane',
      city: 'Bengaluru',
      province: 'Karnataka',
      postal_code: '560001',
      country_code: 'in',
      phone: '9876543210',
    });
    assert.equal(address?.postalCode, '560001');
    assert.equal(address?.firstName, 'Asha');
  });

  it('omits an empty second line rather than carrying an empty string', () => {
    const address = toAddress({ address_1: '12 Rose Lane', address_2: '', postal_code: '560001' });
    assert.equal(address?.line2, undefined);
  });
});

describe('toShippingChoice', () => {
  it('prefers the calculated price over the flat amount', () => {
    // An option priced by weight reports its real figure in `calculated_price`
    // and leaves `amount` null. Reading `amount` alone renders it as free.
    const choice = toShippingChoice({
      id: 'so_1',
      name: 'Express',
      amount: null,
      calculated_price: { calculated_amount: 199 },
    });
    assert.equal(choice.amountMinor, 19900);
  });

  it('falls back to the flat amount', () => {
    const choice = toShippingChoice({ id: 'so_1', name: 'Standard', amount: 79 });
    assert.equal(choice.amountMinor, 7900);
  });
});

describe('toCartView', () => {
  it('counts units, not lines', () => {
    // "2" for two of the same candle is what a customer expects in the header.
    // Counting lines gives "1", which reads as having lost one.
    const view = toCartView(
      cart({
        items: [
          { id: 'li_1', quantity: 2, unit_price: 49 },
          { id: 'li_2', quantity: 3, unit_price: 79 },
        ],
      }),
    );
    assert.equal(view.itemCount, 5);
    assert.equal(view.lines.length, 2);
  });

  it('refuses a cart in a currency this storefront cannot format', () => {
    // §1 scopes the business to India. Formatting euros with a rupee symbol is
    // a wrong price shown confidently.
    assert.throws(() => toCartView(cart({ currency_code: 'eur' })), CartCurrencyError);
  });

  it('omits an email Medusa reports as an empty string', () => {
    assert.equal(toCartView(cart({ email: '' })).email, undefined);
  });

  it('surfaces the chosen shipping option id for re-selection', () => {
    const view = toCartView(
      cart({ shipping_methods: [{ id: 'sm_1', shipping_option_id: 'so_express' }] }),
    );
    assert.equal(view.shippingOptionId, 'so_express');
  });
});
