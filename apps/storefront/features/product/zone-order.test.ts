import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PHASE_1_ZONE_IDS, PHASE_1_ZONES, ZONES, type ZoneId } from './zone-order.ts';

/**
 * The §12.1 gate.
 *
 * The roadmap's E3 line is "the full §12.1 Phase 1 zone list, in order". This
 * asserts all three words of that: *full*, *Phase 1*, and *in order*.
 *
 * The transcription below is independent — typed from §12.1's table rather than
 * derived from `zone-order.ts` — because a test that imports the thing it is
 * checking and compares it to itself passes for any value. If the two ever
 * disagree, the .docx wins and this file is the record of what it said.
 */

/** §12.1's Phase 1 rows, in the document's order. Transcribed, not imported. */
const SPEC_PHASE_1: readonly ZoneId[] = [
  'gallery',
  'title-block',
  'variants',
  'personalisation-entry',
  'delivery-estimate',
  'trust-row',
  'add-to-cart',
  'mood-and-room-tags',
  'scent-detail',
  'why-it-costs-what-it-costs',
  'pairs-well-with',
  'care-and-safety',
  'accordions',
  'reviews',
  'related-products',
];

describe('§12.1 — PDP zone order', () => {
  it('renders every Phase 1 zone, in the specified order', () => {
    assert.deepEqual([...PHASE_1_ZONE_IDS], [...SPEC_PHASE_1]);
  });

  it('renders all fifteen of them', () => {
    /*
     * Redundant with the deepEqual above only while both are correct. It earns
     * its place by failing differently: a dropped zone shows here as a count,
     * which is the form the roadmap's "full zone list" is actually stated in.
     */
    assert.equal(PHASE_1_ZONES.length, 15);
  });

  it('admits no zone from a later phase', () => {
    /*
     * The failure this guards is a Phase 2 zone quietly relabelled Phase 1
     * because it was easy to build. §12.1's phasing is a scope decision — the
     * PDP is the page most exposed to "while we are in here" — and Phase 2 rows
     * like customer Q&A carry moderation cost, not just build cost.
     */
    for (const zone of PHASE_1_ZONES) {
      assert.equal(zone.phase, 1, `${zone.id} is rendered but is not Phase 1`);
    }
  });

  it('keeps the later-phase rows on the books rather than deleting them', () => {
    // "Decided as Phase 2" and "forgotten" look identical once the row is gone.
    const later = ZONES.filter((zone) => zone.phase > 1).map((zone) => zone.id);
    assert.deepEqual(
      [...later],
      [
        'frequently-bought-together',
        'recently-viewed',
        'customer-photos',
        'product-faq',
        'gift-wrap-preview',
        'customer-qa',
        'spin-view',
      ],
    );
  });

  it('gives every zone a distinct, URL-safe id', () => {
    // The ids become DOM ids and in-page anchors; a duplicate silently breaks
    // whichever of the two a "skip to reviews" link lands on.
    const ids = ZONES.map((zone) => zone.id);
    assert.equal(new Set(ids).size, ids.length, 'duplicate zone id');
    for (const id of ids) {
      assert.match(id, /^[a-z0-9-]+$/u, `${id} is not URL-safe`);
    }
  });

  it('opens with the gallery and closes Phase 1 with related products', () => {
    /*
     * The first zone is the LCP element (§29.2) and the last is the one that
     * decides where a non-converting visit goes next (§17.2). Both are load-
     * bearing positions, so both are pinned rather than left to the deepEqual.
     */
    assert.equal(PHASE_1_ZONE_IDS.at(0), 'gallery');
    assert.equal(PHASE_1_ZONE_IDS.at(-1), 'related-products');
  });
});
