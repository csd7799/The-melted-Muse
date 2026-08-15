/**
 * E4.8 / §33.2 — the studio's live text summary.
 *
 * §33.2 names the studio as the hardest surface on the site for accessibility
 * and risk R10 carries it. The reason is specific and worth restating here,
 * because it shapes every assertion below: **the studio's output is a picture.**
 * A customer who cannot see it has no way to know what they configured, no
 * matter how good the form controls are.
 *
 * So these tests are not about labels. They are about whether the sentence a
 * screen reader speaks contains enough to proofread a gift by.
 *
 * Run:
 *   node --test --experimental-strip-types apps/storefront/features/studio/summary.test.ts
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type {
  AreaValue,
  ConstraintViolation,
  PersonalisationTemplate,
} from '@tmm/personalisation-core';

import { completionOf, configurationSummary, violationSummary } from './summary.ts';

const TEMPLATE: PersonalisationTemplate = {
  id: 'tpl_1',
  productId: 'prod_1',
  artefactType: 'print_raster',
  status: 'published',
  requiredDpi: 300,
  areas: [
    {
      id: 'area_name',
      name: 'Name',
      type: 'text',
      priceDeltaMinor: 14900,
      maxCharacters: 24,
      allowedCharset: 'latin_basic',
      allowedFonts: ['Playfair Display'],
      allowedColours: ['gold'],
    },
    {
      id: 'area_line2',
      name: 'Second line',
      type: 'text',
      priceDeltaMinor: 0,
      optional: true,
      maxCharacters: 24,
      allowedCharset: 'latin_basic',
      allowedFonts: ['Playfair Display'],
      allowedColours: ['gold'],
    },
    {
      id: 'area_photo',
      name: 'Photograph',
      type: 'image',
      priceDeltaMinor: 20000,
      minResolutionPx: { width: 900, height: 600 },
    },
  ],
};

const NAME: AreaValue = {
  type: 'text',
  text: 'Ravi',
  font: 'Playfair Display',
  colour: 'gold',
};

const PHOTO: AreaValue = {
  type: 'image',
  assetId: 'asset_1',
  widthPx: 3024,
  heightPx: 4032,
  byteSize: 2_000_000,
  scanStatus: 'clean',
  moderationStatus: 'passed',
};

describe('the configuration, as prose', () => {
  it('names every area in template order, which is also tab order', () => {
    const summary = configurationSummary(TEMPLATE, { area_name: NAME, area_photo: PHOTO });

    assert.ok(summary.indexOf('Name:') < summary.indexOf('Second line:'));
    assert.ok(summary.indexOf('Second line:') < summary.indexOf('Photograph:'));
  });

  it('states empty areas rather than omitting them', () => {
    // Silence about an empty field is indistinguishable from a filled one, and
    // the customer finds out when the save is refused.
    const summary = configurationSummary(TEMPLATE, {});

    assert.match(summary, /Name: empty, and still needed\./);
    assert.match(summary, /Second line: empty, and optional\./);
    assert.match(summary, /Photograph: empty, and still needed\./);
  });

  it('distinguishes an optional empty area from a required one', () => {
    const summary = configurationSummary(TEMPLATE, {});

    assert.ok(summary.includes('still needed'));
    assert.ok(summary.includes('optional'));
  });

  it('treats whitespace as empty, because a space is not a name', () => {
    const summary = configurationSummary(TEMPLATE, {
      area_name: { type: 'text', text: '   ', font: '', colour: '' },
    });

    assert.match(summary, /Name: empty/);
  });

  it('quotes the text, counts it, and names the font and colour', () => {
    const summary = configurationSummary(TEMPLATE, { area_name: NAME });

    assert.match(summary, /“Ravi”/);
    assert.match(summary, /4 characters/);
    assert.match(summary, /in Playfair Display/);
    assert.match(summary, /gold/);
  });

  it('says "1 character" rather than "1 characters"', () => {
    const summary = configurationSummary(TEMPLATE, {
      area_name: { ...NAME, text: 'R' },
    });

    assert.match(summary, /1 character,/);
    assert.doesNotMatch(summary, /1 characters/);
  });

  describe('spelling it out', () => {
    it('spells a short name, so it can be proofread rather than merely heard', () => {
      // "Aanya" and "Ananya" are one synthesised syllable apart. A sighted
      // customer proofreads by looking at the preview; this is the equivalent.
      const summary = configurationSummary(TEMPLATE, {
        area_name: { ...NAME, text: 'Aanya' },
      });

      assert.match(summary, /Spelled: A, a, n, y, a\./);
    });

    it('names the space rather than skipping it', () => {
      // A missing space in a printed name is a reprint, and a spelled-out name
      // without it gives the customer no way to notice.
      const summary = configurationSummary(TEMPLATE, {
        area_name: { ...NAME, text: 'Ravi K' },
      });

      assert.match(summary, /R, a, v, i, space, K/);
    });

    it('stops spelling once it would be noise rather than help', () => {
      const summary = configurationSummary(TEMPLATE, {
        area_name: { ...NAME, text: 'Happy anniversary my love' },
      });

      assert.doesNotMatch(summary, /Spelled:/);
      // The message itself is still quoted — it is only the letter-by-letter
      // reading that is dropped.
      assert.match(summary, /“Happy anniversary my love”/);
    });
  });

  describe('images', () => {
    it('reports the pixel size, which is the property that decides whether it can print', () => {
      const summary = configurationSummary(TEMPLATE, { area_photo: PHOTO });
      assert.match(summary, /Photograph: a photograph, 3024 by 4032 pixels\./);
    });

    it('says a photograph is still being checked rather than reporting it as present', () => {
      const summary = configurationSummary(TEMPLATE, {
        area_photo: { ...PHOTO, scanStatus: 'pending' },
      });

      assert.match(summary, /being checked/);
      assert.match(summary, /not ready/);
      assert.doesNotMatch(summary, /3024/);
    });

    it('never mentions an asset id or a file name', () => {
      const summary = configurationSummary(TEMPLATE, { area_photo: PHOTO });
      assert.doesNotMatch(summary, /asset_1/);
    });
  });

  it('says so plainly when a template has nothing to personalise', () => {
    assert.match(
      configurationSummary({ ...TEMPLATE, areas: [] }, {}),
      /nothing to personalise/,
    );
  });
});

describe('what is stopping the save', () => {
  const violations: readonly ConstraintViolation[] = [
    {
      areaId: 'area_name',
      code: 'max_characters_exceeded',
      problem: 'This is 3 characters too long.',
      remedy: 'Shorten it to 24 characters or fewer.',
    },
  ];

  it('states the problem AND the remedy — §33.2 requires both', () => {
    const summary = violationSummary(TEMPLATE, violations);

    assert.match(summary, /3 characters too long/);
    // The half that gets dropped. A live region that says "too long" and stops
    // has told a screen-reader user exactly as much as a red border tells a
    // sighted one.
    assert.match(summary, /Shorten it to 24/);
  });

  it('leads with the area name, because the violations arrive as a flat list', () => {
    assert.match(violationSummary(TEMPLATE, violations), /^1 thing to fix\. Name: /);
  });

  it('counts, and pluralises', () => {
    const two = violationSummary(TEMPLATE, [
      ...violations,
      {
        areaId: 'area_photo',
        code: 'resolution_too_low',
        problem: 'This photograph is too small to print at this size.',
        remedy: 'Send the original rather than a copy shared through a chat app.',
      },
    ]);

    assert.match(two, /^2 things to fix\./);
  });

  it('is empty when there is nothing wrong, so the region announces nothing', () => {
    assert.equal(violationSummary(TEMPLATE, []), '');
  });

  it('survives a violation naming an area the template does not have', () => {
    // The engine and the view could disagree if a template changed in another
    // tab. Announcing the problem without a name beats announcing nothing.
    const orphan = violationSummary(TEMPLATE, [
      { areaId: 'gone', code: 'unknown_area', problem: 'Unknown area.', remedy: 'Reload.' },
    ]);

    assert.match(orphan, /Unknown area\. Reload\./);
  });
});

describe('completion', () => {
  it('counts only required areas, so an untouched optional line is not unfinished work', () => {
    assert.deepEqual(completionOf(TEMPLATE, {}), { done: 0, total: 2 });
    assert.deepEqual(completionOf(TEMPLATE, { area_name: NAME }), { done: 1, total: 2 });
    assert.deepEqual(
      completionOf(TEMPLATE, { area_name: NAME, area_photo: PHOTO }),
      { done: 2, total: 2 },
    );
  });

  it('does not count a photograph that has not cleared the pipeline', () => {
    // §14.4 step 3 — an unscanned asset cannot attach to a cart, so showing it
    // as complete would promise a save that `ASSET_NOT_SCANNED` will refuse.
    assert.deepEqual(
      completionOf(TEMPLATE, { area_name: NAME, area_photo: { ...PHOTO, scanStatus: 'pending' } }),
      { done: 1, total: 2 },
    );
  });
});
