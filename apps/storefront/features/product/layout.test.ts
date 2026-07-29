import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BUY_BOX,
  GALLERY_ROW_SPAN,
  buyBoxIsContiguousAfterGallery,
  buyBoxRowCount,
  zoneClass,
} from './layout.ts';
import { PHASE_1_ZONE_IDS, type Phase1ZoneId } from './zone-order.ts';

/**
 * The desktop grid placement.
 *
 * All of this fails silently and visually — a gallery one row too tall, a zone
 * in the wrong column — which is why it is tested rather than reviewed.
 */

describe('grid placement', () => {
  it('gives every Phase 1 zone exactly one placement', () => {
    // A zone with no rule would land wherever auto-placement put it, which on a
    // two-column grid means "in the buy box", silently.
    for (const id of PHASE_1_ZONE_IDS) {
      const result = zoneClass(id, 6);
      assert.match(result, /lg:(col-start-1|col-start-2|col-span-2)/u, `${id} has no placement`);
    }
  });

  it('puts the gallery in column one and the buy box in column two', () => {
    assert.match(zoneClass('gallery', 6), /lg:col-start-1/u);
    assert.match(zoneClass('gallery', 6), /lg:row-start-1/u);

    for (const id of BUY_BOX) {
      assert.equal(zoneClass(id, 6), 'lg:col-start-2');
    }
  });

  it('spans everything else across both columns', () => {
    const fullWidth = PHASE_1_ZONE_IDS.filter(
      (id) => id !== 'gallery' && !BUY_BOX.has(id),
    );

    assert.ok(fullWidth.length > 0);
    for (const id of fullWidth) {
      assert.equal(zoneClass(id, 6), 'lg:col-span-2');
    }
  });
});

describe('the gallery row span', () => {
  it('matches the number of buy-box zones that actually rendered', () => {
    /*
     * The failure this rules out: a product with one configuration renders no
     * Variants zone, so the buy box is five rows tall while the gallery still
     * spans six — and the gallery protrudes into the full-width section below.
     */
    const everything = [...PHASE_1_ZONE_IDS];
    assert.equal(buyBoxRowCount(everything), 6);

    const noVariants = everything.filter((id) => id !== 'variants');
    assert.equal(buyBoxRowCount(noVariants), 5);

    const plainStockedProduct = everything.filter(
      (id) => id !== 'variants' && id !== 'personalisation-entry',
    );
    assert.equal(buyBoxRowCount(plainStockedProduct), 4);
  });

  it('ignores zones outside the buy box', () => {
    // Reviews and the rails are full width; they must not inflate the span.
    const ids: Phase1ZoneId[] = ['gallery', 'title-block', 'reviews', 'related-products'];
    assert.equal(buyBoxRowCount(ids), 1);
  });

  it('has a static class for every span the buy box can produce', () => {
    /*
     * This is the one that actually breaks the page if it regresses. Tailwind
     * scans source text, so `lg:row-span-${n}` never reaches the stylesheet —
     * the element gets a class that matches no rule, the gallery spans one row,
     * and the layout collapses. Every reachable value must be a literal.
     */
    for (let span = 1; span <= BUY_BOX.size; span += 1) {
      assert.equal(
        GALLERY_ROW_SPAN[span],
        `lg:row-span-${span}`,
        `no static class for a ${span}-row buy box`,
      );
    }
  });

  it('falls back to a real class rather than undefined when the count is out of range', () => {
    // `class="lg:col-start-1 lg:row-start-1 undefined"` is the shape of this bug.
    assert.doesNotMatch(zoneClass('gallery', 0), /undefined/u);
    assert.doesNotMatch(zoneClass('gallery', 99), /undefined/u);
  });
});

describe('the buy box against §12.1’s order', () => {
  it('is a contiguous run immediately after the gallery', () => {
    /*
     * Grid auto-placement fills column two in document order. A full-width zone
     * appearing between two buy-box zones would be placed after the column-two
     * items that precede it in the DOM, so the rendered order would contradict
     * the markup — the exact failure the CSS-only approach exists to avoid.
     *
     * True today because §12.1 happens to list the seven purchase zones first.
     * This is what notices if that changes, or if `BUY_BOX` gains a member from
     * further down the page.
     */
    assert.equal(buyBoxIsContiguousAfterGallery(), true);
  });

  it('leaves the gallery first, where §12.1 and the LCP both need it', () => {
    assert.equal(PHASE_1_ZONE_IDS[0], 'gallery');
  });
});
