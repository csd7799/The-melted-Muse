import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ProductVariantRef } from '../../lib/catalogue/product-view.ts';
import { matchVariant } from './match-variant.ts';

/**
 * The selection → variant join.
 *
 * Small surface, high consequence: get it wrong and a customer is charged for
 * one thing and sent another. Every case below is a way that happens quietly.
 */

function variant(
  id: string,
  optionValues: Record<string, string>,
  amountMinor = 129900,
): ProductVariantRef {
  return { id, title: Object.values(optionValues).join(' / '), optionValues, amountMinor, available: true };
}

const VARIANTS: readonly ProductVariantRef[] = [
  variant('var_200_amber', { size: '200 g', jar: 'Amber glass' }),
  variant('var_200_clear', { size: '200 g', jar: 'Clear glass' }),
  variant('var_350_amber', { size: '350 g', jar: 'Amber glass' }, 179900),
  variant('var_350_clear', { size: '350 g', jar: 'Clear glass' }, 179900),
];

describe('matchVariant', () => {
  it('requires every group to match, not just the first', () => {
    // The bug this guards: matching on `size` alone returns var_350_amber for a
    // customer who chose clear glass. Same price, wrong object in the gift box.
    const found = matchVariant(VARIANTS, { size: '350 g', jar: 'Clear glass' });
    assert.equal(found?.id, 'var_350_clear');
  });

  it('finds each combination distinctly', () => {
    assert.equal(matchVariant(VARIANTS, { size: '200 g', jar: 'Amber glass' })?.id, 'var_200_amber');
    assert.equal(matchVariant(VARIANTS, { size: '200 g', jar: 'Clear glass' })?.id, 'var_200_clear');
    assert.equal(matchVariant(VARIANTS, { size: '350 g', jar: 'Amber glass' })?.id, 'var_350_amber');
  });

  it('returns undefined for a combination that does not exist', () => {
    // The zone renders "Choose an option" and keeps the button disabled, rather
    // than adding whatever happened to be first.
    assert.equal(matchVariant(VARIANTS, { size: '1 kg', jar: 'Amber glass' }), undefined);
  });

  it('returns undefined when a group is missing from the selection', () => {
    // A half-made selection is not a purchase. Returning the first partial match
    // here is exactly the failure the header note describes.
    assert.equal(matchVariant(VARIANTS, { size: '200 g', jar: '' }), undefined);
  });

  it('matches the single variant of a product with no options', () => {
    // The seeded catalogue models every plain product this way — one "Standard"
    // variant, no option groups — so this is the common case, not an edge one.
    const only = [variant('var_standard', {})];
    assert.equal(matchVariant(only, {})?.id, 'var_standard');
  });

  it('returns the first match when a catalogue holds duplicates', () => {
    // Not a case that should occur, but it must be deterministic if it does:
    // silently preferring a later duplicate would make the price depend on
    // payload order.
    const duplicated = [variant('var_a', { size: '200 g' }), variant('var_b', { size: '200 g' })];
    assert.equal(matchVariant(duplicated, { size: '200 g' })?.id, 'var_a');
  });

  it('does not treat an absent option value as a wildcard', () => {
    // `variant.optionValues[groupId]` is `undefined` for a group the variant
    // does not carry. If the selection also had `undefined` there they would
    // compare equal — so a selection key must never match a variant that lacks
    // that group.
    const partial = [variant('var_sizeless', { jar: 'Amber glass' })];
    assert.equal(matchVariant(partial, { size: '200 g', jar: 'Amber glass' }), undefined);
  });
});
