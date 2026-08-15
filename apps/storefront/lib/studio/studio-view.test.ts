/**
 * E4.5 — the studio's payload, and what it refuses to render.
 *
 * The mapping itself is dull. What is worth testing is the refusals: an area the
 * payload describes incompletely must **stop the studio**, not be quietly
 * dropped. A dropped area is a field the customer never sees on a product whose
 * template says it exists — they design around the gap, approve a proof missing
 * a line, and it surfaces in production.
 *
 * Run:
 *   node --test --experimental-strip-types apps/storefront/lib/studio/studio-view.test.ts
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { validateDesign } from '@tmm/personalisation-core';

import {
  StudioPayloadError,
  canPreview,
  toStudioView,
  type StoreStudioArea,
  type StoreStudioPayload,
} from './studio-view.ts';

/**
 * Drops a constraint from an area — the shape a malformed backend response
 * actually arrives in.
 *
 * Written as a `delete` rather than `{ ...area, max_characters: undefined }`
 * because `exactOptionalPropertyTypes` distinguishes an absent property from
 * one explicitly set to `undefined`, and refuses the latter against an optional
 * `number`. Absent is the realistic case: a serialiser that omits the field. The
 * consumer checks `=== undefined`, so both reach the same branch at runtime —
 * but only one of them is a payload JSON can carry.
 */
const without = <K extends 'max_characters' | 'allowed_charset' | 'min_resolution_px'>(
  area: StoreStudioArea,
  key: K,
): StoreStudioArea => {
  const copy = { ...area };
  delete copy[key];
  return copy;
};

const PAYLOAD: StoreStudioPayload = {
  product: { id: 'prod_1', handle: 'amber-oud-soy-candle', name: 'Amber & Oud Soy Candle' },
  template: {
    id: 'tpl_1',
    status: 'published',
    artefact_type: 'print_raster',
    required_dpi: 300,
    print_width_mm: 60,
    print_height_mm: 40,
  },
  base_image: {
    url: '/products/amber-oud/packshot.jpg',
    alt_text: 'The candle in its amber glass jar against a plain cream background.',
    width_px: 1200,
    height_px: 1500,
  },
  placement: {
    left_pct: 30,
    top_pct: 40,
    width_pct: 40,
    height_pct: 20,
    rotation_deg: 0,
  },
  areas: [
    {
      id: 'area_name',
      name: 'Name',
      type: 'text',
      price_delta_minor: 14900,
      optional: false,
      geometry: { x_mm: 15, y_mm: 10, width_mm: 30, height_mm: 20, rotation_deg: 0 },
      fits_print: true,
      max_characters: 24,
      allowed_charset: 'latin_basic',
      allowed_fonts: ['Playfair Display'],
      allowed_colours: ['gold'],
    },
    {
      id: 'area_photo',
      name: 'Photograph',
      type: 'image',
      price_delta_minor: 20000,
      optional: true,
      geometry: { x_mm: 0, y_mm: 0, width_mm: 20, height_mm: 20, rotation_deg: 0 },
      fits_print: true,
      min_resolution_px: { width: 900, height: 600 },
    },
  ],
};

describe('the template stays a domain object', () => {
  it('produces a template the engine accepts directly — improvement I3', () => {
    // The single most important property in this file. If the mapping flattened
    // the template into view props, this call would not compile and the studio
    // would have to re-implement §14.6's rules in its components.
    const view = toStudioView(PAYLOAD);

    const result = validateDesign(view.template, {
      id: 'unsaved',
      templateId: view.template.id,
      values: {
        area_name: {
          type: 'text',
          text: 'Ravi',
          font: 'Playfair Display',
          colour: 'gold',
        },
      },
    });

    assert.equal(result.valid, true);
  });

  it('carries the status through rather than assuming published', () => {
    // The engine has a `template_not_published` violation it must be able to
    // reach. Inferring `published` from "the request succeeded" would synthesise
    // a domain value from an HTTP status.
    const retired = toStudioView({
      ...PAYLOAD,
      template: { ...PAYLOAD.template, status: 'retired' },
    });

    const result = validateDesign(retired.template, {
      id: 'unsaved',
      templateId: retired.template.id,
      values: {},
    });

    assert.ok(result.violations.some((v) => v.code === 'template_not_published'));
  });

  it('keeps `optional` absent rather than explicitly undefined', () => {
    const view = toStudioView(PAYLOAD);
    const [name, photo] = view.template.areas;

    // `exactOptionalPropertyTypes` makes these two different things, and the
    // domain means absent.
    assert.equal('optional' in (name ?? {}), false);
    assert.equal(photo?.optional, true);
  });
});

describe('geometry travels beside the constraints, not inside them', () => {
  it('keys millimetres by area id', () => {
    const view = toStudioView(PAYLOAD);

    assert.deepEqual(view.geometry['area_name'], {
      xMm: 15,
      yMm: 10,
      widthMm: 30,
      heightMm: 20,
      rotationDeg: 0,
    });
  });

  it('reports an area that overruns its print rather than hiding it', () => {
    const broken = toStudioView({
      ...PAYLOAD,
      areas: [{ ...PAYLOAD.areas[0]!, fits_print: false }, PAYLOAD.areas[1]!],
    });

    assert.deepEqual(broken.overrunningAreaIds, ['area_name']);
  });

  it('tolerates an area with no geometry — it simply has no preview box', () => {
    const view = toStudioView({
      ...PAYLOAD,
      areas: [{ ...PAYLOAD.areas[0]!, geometry: null, fits_print: false }],
    });

    assert.equal(view.geometry['area_name'], undefined);
    // Still a real area with real constraints — the form renders it.
    assert.equal(view.template.areas.length, 1);
  });
});

describe('a malformed area stops the studio', () => {
  it('refuses a text area with no character limit', () => {
    // An unconstrained text area is §14.6's limit silently disabled, not an
    // unlimited one. The backend's `areaToDomain` refuses the same shape.
    assert.throws(
      () =>
        toStudioView({
          ...PAYLOAD,
          areas: [without(PAYLOAD.areas[0]!, 'max_characters')],
        }),
      StudioPayloadError,
    );
  });

  it('refuses a text area with no charset', () => {
    assert.throws(
      () =>
        toStudioView({
          ...PAYLOAD,
          areas: [without(PAYLOAD.areas[0]!, 'allowed_charset')],
        }),
      StudioPayloadError,
    );
  });

  it('refuses an image area with no minimum resolution', () => {
    // Rendering an upload field without it accepts a photograph that cannot
    // print, and the customer finds out at the proof.
    assert.throws(
      () =>
        toStudioView({
          ...PAYLOAD,
          areas: [without(PAYLOAD.areas[1]!, 'min_resolution_px')],
        }),
      StudioPayloadError,
    );
  });

  it('does not drop the area and carry on', () => {
    try {
      toStudioView({
        ...PAYLOAD,
        areas: [without(PAYLOAD.areas[0]!, 'max_characters'), PAYLOAD.areas[1]!],
      });
      assert.fail('should have thrown');
    } catch (error) {
      assert.ok(error instanceof StudioPayloadError);
      // The message says why, because the person reading it is a developer who
      // needs to know it was a refusal rather than a crash.
      assert.match(error.message, /§14\.6/);
    }
  });
});

describe('whether a preview is possible at all', () => {
  it('needs both the photograph and the measurement of where the print sits', () => {
    assert.equal(canPreview(toStudioView(PAYLOAD)), true);
    assert.equal(canPreview(toStudioView({ ...PAYLOAD, base_image: null })), false);
    assert.equal(canPreview(toStudioView({ ...PAYLOAD, placement: null })), false);
  });

  it('still renders the controls when it cannot preview', () => {
    // §19's preview is the selling half, but a template awaiting its placement
    // measurement must not be an unusable studio.
    const view = toStudioView({ ...PAYLOAD, placement: null });

    assert.equal(view.template.areas.length, 2);
    assert.equal(view.placement, null);
  });
});
