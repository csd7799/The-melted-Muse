/**
 * §18.1's cart arithmetic.
 *
 * The free-shipping boundary is the reason this file exists. "Add ₹250 more for
 * free shipping" is trivial to write and has exactly two interesting inputs —
 * one paisa under the threshold and exactly on it — and those two are also the
 * two nobody checks by hand, because the bug only appears on an order worth
 * precisely ₹999.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  FREE_SHIPPING_THRESHOLD_MINOR,
  cartTotals,
  freeShippingProgress,
} from './totals.ts';

const RUPEE = 100;

describe('§18.1 — free-shipping progress', () => {
  it('states what is left to add', () => {
    const progress = freeShippingProgress(749 * RUPEE);
    assert.equal(progress.qualified, false);
    assert.equal(progress.remainingMinor, 250 * RUPEE);
  });

  it('qualifies exactly on the threshold, not one paisa above it', () => {
    // THE ASSERTION THIS FILE EXISTS FOR. The site's copy says "over ₹999"
    // everywhere, and an exclusive boundary produces a cart reading "₹0.00 more
    // for free shipping" that still charges for delivery. Resolved in the
    // customer's favour, and here is where that is written down.
    const exact = freeShippingProgress(FREE_SHIPPING_THRESHOLD_MINOR);
    assert.equal(exact.qualified, true);
    assert.equal(exact.remainingMinor, 0);

    const onePaiseShort = freeShippingProgress(FREE_SHIPPING_THRESHOLD_MINOR - 1);
    assert.equal(onePaiseShort.qualified, false);
    assert.equal(onePaiseShort.remainingMinor, 1);
  });

  it('stays qualified above the threshold and never reports a negative remainder', () => {
    const over = freeShippingProgress(5_000 * RUPEE);
    assert.equal(over.qualified, true);
    assert.equal(over.remainingMinor, 0);
    assert.equal(over.fraction, 1);
  });

  it('clamps the fraction into 0–1 so the bar cannot overflow its track', () => {
    assert.equal(freeShippingProgress(0).fraction, 0);
    assert.equal(freeShippingProgress(10_000 * RUPEE).fraction, 1);
    assert.ok(freeShippingProgress(499 * RUPEE + 50).fraction < 1);
  });

  it('treats an empty cart as not qualified rather than as an error', () => {
    const empty = freeShippingProgress(0);
    assert.equal(empty.qualified, false);
    assert.equal(empty.remainingMinor, FREE_SHIPPING_THRESHOLD_MINOR);
  });

  it('survives a threshold of zero without dividing by it', () => {
    // A promotion setting the threshold to zero means free shipping always. The
    // arithmetic would otherwise produce NaN and a progress bar with no width.
    const always = freeShippingProgress(0, 0);
    assert.equal(always.qualified, true);
    assert.equal(always.fraction, 1);
  });

  it('ignores a negative subtotal rather than reporting more than the threshold left', () => {
    assert.equal(freeShippingProgress(-500).remainingMinor, FREE_SHIPPING_THRESHOLD_MINOR);
  });
});

describe('§18.2 — totals, with personalisation itemised', () => {
  it('sums quantity × (price + personalisation)', () => {
    const totals = cartTotals([
      { unitPriceMinor: 1299 * RUPEE, personalisationMinor: 149 * RUPEE, quantity: 2 },
      { unitPriceMinor: 449 * RUPEE, personalisationMinor: 0, quantity: 1 },
    ]);
    assert.equal(totals.subtotalMinor, (1299 + 149) * 2 * RUPEE + 449 * RUPEE);
    assert.equal(totals.itemCount, 3);
    assert.equal(totals.lineCount, 2);
  });

  it('reports personalisation separately as well as inside the subtotal', () => {
    // §18.2: "including personalisation charges itemised, taxes, and shipping. No
    // surprises at the final step." A subtotal that folds the charge in is one
    // the customer cannot reconcile against the price they saw on the PDP.
    const totals = cartTotals([
      { unitPriceMinor: 1299 * RUPEE, personalisationMinor: 149 * RUPEE, quantity: 3 },
    ]);
    assert.equal(totals.personalisationMinor, 149 * 3 * RUPEE);
    assert.equal(totals.subtotalMinor - totals.personalisationMinor, 1299 * 3 * RUPEE);
  });

  it('stays in integer paise across a repeating decimal', () => {
    // Three lines of ₹333.33 summed as rupees and converted lose a paisa; summed
    // as paise they cannot. §43.4 is why the whole file works in minor units.
    const totals = cartTotals([{ unitPriceMinor: 33_333, personalisationMinor: 0, quantity: 3 }]);
    assert.equal(totals.subtotalMinor, 99_999);
    assert.ok(Number.isInteger(totals.subtotalMinor));
  });

  it('totals an empty cart to zero rather than to NaN', () => {
    assert.deepEqual(cartTotals([]), {
      subtotalMinor: 0,
      personalisationMinor: 0,
      itemCount: 0,
      lineCount: 0,
    });
  });

  it('ignores a negative or fractional quantity', () => {
    const totals = cartTotals([
      { unitPriceMinor: 100 * RUPEE, personalisationMinor: 0, quantity: -2 },
      { unitPriceMinor: 100 * RUPEE, personalisationMinor: 0, quantity: 1.7 },
    ]);
    assert.equal(totals.subtotalMinor, 100 * RUPEE);
    assert.equal(totals.itemCount, 1);
  });
});
