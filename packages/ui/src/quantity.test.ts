/**
 * The Melted Muse — quantity rules (§5.4, Quantity stepper)
 *
 * §5.4's requirement is one line — *"respects stock limits and per-order
 * maximums"* — and it hides three separate failures: ordering more than exists,
 * ordering past a production cap, and correcting a customer's number without
 * telling them why (§33.2).
 *
 * @see quantity.ts
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  atMaximum,
  atMinimum,
  clampQuantity,
  DEFAULT_MINIMUM,
  effectiveMaximum,
} from './quantity.ts';

describe('§5.4 — the effective ceiling', () => {
  it('is the tighter of stock and the per-order cap', () => {
    assert.equal(effectiveMaximum({ stock: 12, perOrderMax: 4 }), 4);
    assert.equal(effectiveMaximum({ stock: 3, perOrderMax: 10 }), 3);
  });

  it('is whichever one is present when only one is', () => {
    assert.equal(effectiveMaximum({ stock: 7 }), 7);
    assert.equal(effectiveMaximum({ perOrderMax: 2 }), 2);
  });

  it('is undefined when neither applies', () => {
    /**
     * An untracked, uncapped item has no ceiling. Inventing one here would cap a
     * product nobody meant to cap — and it would do it invisibly.
     */
    assert.equal(effectiveMaximum({}), undefined);
  });
});

describe('§5.4 — stock limits are respected', () => {
  it('clamps to stock and says so', () => {
    const result = clampQuantity(99, { stock: 4 });
    assert.equal(result.value, 4);
    assert.equal(result.refusal, 'stock_limited');
    assert.match(result.message ?? '', /stock/iu);
  });

  it('leaves a legal quantity untouched, with nothing to announce', () => {
    const result = clampQuantity(3, { stock: 4 });
    assert.equal(result.value, 3);
    assert.equal(result.refusal, null);
    assert.equal(result.message, null);
  });
});

describe('§5.4 — per-order maximums are respected separately', () => {
  it('clamps to the per-order cap with its own reason', () => {
    const result = clampQuantity(50, { perOrderMax: 10 });
    assert.equal(result.value, 10);
    assert.equal(result.refusal, 'per_order_limited');
  });

  it('reports stock rather than the cap when both bind at the same number', () => {
    /**
     * "Only 4 left" tells the customer the constraint may lift; "maximum 4 per
     * order" tells them it will not. When both are true the more actionable one
     * is the right thing to say.
     */
    const result = clampQuantity(9, { stock: 4, perOrderMax: 4 });
    assert.equal(result.refusal, 'stock_limited');
  });
});

describe('the floor', () => {
  it('defaults to one — zero is a removal, not a quantity', () => {
    assert.equal(DEFAULT_MINIMUM, 1);
    assert.equal(clampQuantity(0).value, 1);
  });

  it('honours a raised minimum', () => {
    const result = clampQuantity(1, { min: 6 });
    assert.equal(result.value, 6);
    assert.equal(result.refusal, 'below_minimum');
  });

  it('never returns a negative quantity', () => {
    assert.equal(clampQuantity(-20).value, 1);
  });
});

describe('typed input cannot break it', () => {
  it('floors a fractional request', () => {
    assert.equal(clampQuantity(3.9, { stock: 10 }).value, 3);
  });

  it('treats NaN and Infinity as the minimum rather than throwing', () => {
    /** Both are one keystroke away in a text field that accepts digits. */
    assert.equal(clampQuantity(Number.NaN).value, 1);
    assert.equal(clampQuantity(Number.POSITIVE_INFINITY).value, 1);
    assert.equal(clampQuantity(Number.NEGATIVE_INFINITY).value, 1);
  });
});

describe('§33.2 — every correction states the problem AND the remedy', () => {
  const corrections = [
    clampQuantity(99, { stock: 4 }),
    clampQuantity(99, { perOrderMax: 4 }),
    clampQuantity(0, { min: 2 }),
  ];

  for (const result of corrections) {
    it(`"${result.message}" names the resulting quantity`, () => {
      assert.ok(result.message, 'a clamped quantity must carry a message');
      /**
       * The remedy half. A message that says "only 4 left" without saying what
       * the quantity now IS leaves the customer to work it out from a field
       * that changed under them.
       */
      assert.match(result.message, new RegExp(`\\b${result.value}\\b`, 'u'));
    });
  }

  it('says "1 item", not "1 items"', () => {
    assert.match(clampQuantity(5, { stock: 1 }).message ?? '', /\b1 item\b/u);
  });
});

describe('the boundary helpers agree with the clamp', () => {
  it('reports the floor', () => {
    assert.equal(atMinimum(1), true);
    assert.equal(atMinimum(2), false);
    assert.equal(atMinimum(6, { min: 6 }), true);
  });

  it('reports the ceiling', () => {
    assert.equal(atMaximum(4, { stock: 4 }), true);
    assert.equal(atMaximum(3, { stock: 4 }), false);
  });

  it('reports no ceiling when there is none', () => {
    assert.equal(atMaximum(9999), false);
  });
});
