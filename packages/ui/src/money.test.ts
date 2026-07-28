/**
 * The Melted Muse — money formatting (§32, §43.4)
 *
 * §32 requires high coverage on money logic. This is the storefront's only
 * money boundary, and the rule it enforces — integer minor units, no floating
 * point at any layer — is the one whose violation is invisible until a customer
 * is charged the wrong amount.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { assertMinorUnits, formatMoney } from './money.ts';

describe('formatMoney', () => {
  it('formats paise as rupees', () => {
    assert.equal(formatMoney(149900), '₹1,499');
  });

  it('formats zero', () => {
    assert.equal(formatMoney(0), '₹0');
  });

  it('groups in the Indian system, not the Western one', () => {
    /**
     * 12,34,567 — lakhs and crores, not 1,234,567. `en-IN` is not a cosmetic
     * choice: a price grouped the Western way reads as wrong to every customer
     * this store has.
     */
    assert.equal(formatMoney(123456700), '₹12,34,567');
  });

  it('rounds to whole rupees rather than showing paise', () => {
    /**
     * §5.2 and §6.1 both favour plain prices. Paise are carried exactly in the
     * data and hidden in the display; they are never lost.
     */
    assert.equal(formatMoney(149950), '₹1,500');
  });

  it('handles a negative amount, for refunds and credit notes', () => {
    assert.match(formatMoney(-149900), /1,499/u);
  });
});

describe('the minor-units rule', () => {
  it('rejects a rupee value that reached a paise boundary', () => {
    /**
     * The exact bug this exists to catch: someone passes 1499.5 meaning rupees.
     * Rendering "₹15" would be plausible and wrong.
     */
    assert.throws(() => formatMoney(1499.5), TypeError);
  });

  it('rejects any non-integer, however small the fraction', () => {
    assert.throws(() => assertMinorUnits(0.1), TypeError);
    assert.throws(() => assertMinorUnits(-0.5), TypeError);
  });

  it('rejects NaN and Infinity', () => {
    assert.throws(() => assertMinorUnits(Number.NaN), TypeError);
    assert.throws(() => assertMinorUnits(Number.POSITIVE_INFINITY), TypeError);
  });

  it('names the value in the error, so the offending call is findable', () => {
    assert.throws(() => formatMoney(1499.5), /1499\.5/u);
  });

  it('accepts every legal integer amount', () => {
    for (const amount of [0, 1, 99, 100, 149900, Number.MAX_SAFE_INTEGER]) {
      assert.doesNotThrow(() => assertMinorUnits(amount));
    }
  });
});
