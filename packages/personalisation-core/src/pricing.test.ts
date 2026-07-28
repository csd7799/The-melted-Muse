/**
 * The Melted Muse — Pricing tests, including the R7 attack suite
 *
 * Risk R7's mitigation, verbatim: "Server recomputes always; request-body prices
 * ignored (§43.4); **explicit test suite for this attack**." The second describe
 * block is that suite.
 *
 * Run:
 *   node --test --experimental-strip-types packages/personalisation-core/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CHARSETS,
  PricingDataError,
  priceDesign,
  priceLine,
  type Design,
  type Money,
  type PersonalisationTemplate,
} from './index.ts'

const template: PersonalisationTemplate = {
  id: 'tpl_candle',
  productId: 'prod_candle',
  artefactType: 'print_vector',
  status: 'published',
  requiredDpi: 300,
  areas: [
    {
      id: 'area_name',
      name: 'Name',
      type: 'text',
      maxCharacters: 20,
      allowedCharset: CHARSETS.LATIN_BASIC,
      allowedFonts: ['Playfair'],
      allowedColours: ['espresso'],
      priceDeltaMinor: 9900, // ₹99.00
    },
    {
      id: 'area_photo',
      name: 'Photo',
      type: 'image',
      minResolutionPx: { width: 1200, height: 1200 },
      priceDeltaMinor: 19900, // ₹199.00
      optional: true,
    },
  ],
}

const BASE: Money = { amountMinor: 149900, currency: 'INR' } // ₹1,499.00

const nameOnly: Design = {
  id: 'des_01',
  templateId: 'tpl_candle',
  values: {
    area_name: { type: 'text', text: 'Aarav', font: 'Playfair', colour: 'espresso' },
  },
}

const nameAndPhoto: Design = {
  ...nameOnly,
  values: {
    ...nameOnly.values,
    area_photo: {
      type: 'image',
      assetId: 'ast_01',
      widthPx: 2000,
      heightPx: 2000,
      byteSize: 1024,
      scanStatus: 'clean',
      moderationStatus: 'passed',
    },
  },
}

/* ========================================================================== *
 * ARITHMETIC
 * ========================================================================== */

describe('§14.3 — the surcharge is computed per area that carries content', () => {
  it('charges one area', () => {
    assert.deepEqual(priceDesign(template, nameOnly), { amountMinor: 9900, currency: 'INR' })
  })

  it('charges both areas', () => {
    assert.deepEqual(priceDesign(template, nameAndPhoto), {
      amountMinor: 29800,
      currency: 'INR',
    })
  })

  it('does not charge for an optional area left empty', () => {
    const withBlank: Design = {
      ...nameOnly,
      values: {
        ...nameOnly.values,
        area_photo: undefined as never,
      },
    }
    assert.equal(priceDesign(template, withBlank).amountMinor, 9900)
  })

  it('does not charge for whitespace-only text', () => {
    const blank: Design = {
      id: 'des_02',
      templateId: 'tpl_candle',
      values: {
        area_name: { type: 'text', text: '   ', font: 'Playfair', colour: 'espresso' },
      },
    }
    assert.equal(priceDesign(template, blank).amountMinor, 0)
  })

  it('computes a line total in exact integer paise', () => {
    const result = priceLine({ template, design: nameAndPhoto, basePrice: BASE, quantity: 3 })
    assert.deepEqual(result.surcharge, { amountMinor: 29800, currency: 'INR' })
    assert.deepEqual(result.unitPrice, { amountMinor: 179700, currency: 'INR' })
    assert.deepEqual(result.lineTotal, { amountMinor: 539100, currency: 'INR' })
    assert.ok(Number.isInteger(result.lineTotal.amountMinor))
  })

  it('stays exact where floating point would not', () => {
    // 0.1 + 0.2 !== 0.3 in floating point. In paise this is not a question.
    const paisaTemplate: PersonalisationTemplate = {
      ...template,
      areas: [{ ...template.areas[0]!, priceDeltaMinor: 10 } as never],
    }
    const result = priceLine({
      template: paisaTemplate,
      design: nameOnly,
      basePrice: { amountMinor: 20, currency: 'INR' },
      quantity: 3,
    })
    assert.equal(result.lineTotal.amountMinor, 90)
  })
})

/* ========================================================================== *
 * RISK R7 — THE ATTACK SUITE
 * ========================================================================== */

describe('R7 — a client cannot influence the price', () => {
  it('ignores a price smuggled onto the design object', () => {
    const tampered = {
      ...nameOnly,
      price: 1,
      unitPrice: 1,
      personalisationPrice: 0,
      amountMinor: 0,
    } as unknown as Design

    assert.equal(priceDesign(template, tampered).amountMinor, 9900)
  })

  it('ignores a price smuggled onto an area value', () => {
    const tampered: Design = {
      ...nameOnly,
      values: {
        area_name: {
          type: 'text',
          text: 'Aarav',
          font: 'Playfair',
          colour: 'espresso',
          priceDeltaMinor: 0,
        } as never,
      },
    }
    assert.equal(priceDesign(template, tampered).amountMinor, 9900)
  })

  it('ignores values for areas the template does not have — an invented cheap area buys nothing', () => {
    const tampered: Design = {
      ...nameOnly,
      values: {
        ...nameOnly.values,
        area_free: { type: 'text', text: 'x', font: 'Playfair', colour: 'espresso' },
      },
    }
    // Priced from the TEMPLATE's areas, never from the design's keys.
    assert.equal(priceDesign(template, tampered).amountMinor, 9900)
  })

  it('refuses to price a design against a template it was not built on', () => {
    const cheapTemplate: PersonalisationTemplate = { ...template, id: 'tpl_cheap' }
    assert.throws(
      () => priceDesign(cheapTemplate, nameOnly),
      PricingDataError,
      'pricing a design against the wrong template must throw, not resolve to the cheaper price',
    )
  })

  it('exposes no parameter through which a price could be supplied', () => {
    // The structural defence, asserted: priceDesign takes exactly two arguments —
    // a template and a design — and priceLine's basePrice comes from our
    // catalogue. There is nothing here for a request body to reach.
    assert.equal(priceDesign.length, 2)
    assert.equal(priceLine.length, 1)
  })
})

/* ========================================================================== *
 * BAD DATA STOPS THE REQUEST
 * ========================================================================== */

describe('§43.4 — money is an integer in paise, and bad data throws', () => {
  it('rejects a fractional surcharge', () => {
    const broken: PersonalisationTemplate = {
      ...template,
      areas: [{ ...template.areas[0]!, priceDeltaMinor: 99.5 } as never],
    }
    assert.throws(() => priceDesign(broken, nameOnly), PricingDataError)
  })

  it('rejects a negative surcharge — a personalisation cannot make an order cheaper', () => {
    const broken: PersonalisationTemplate = {
      ...template,
      areas: [{ ...template.areas[0]!, priceDeltaMinor: -9900 } as never],
    }
    assert.throws(() => priceDesign(broken, nameOnly), PricingDataError)
  })

  it('rejects a non-positive or fractional quantity', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      assert.throws(
        () => priceLine({ template, design: nameOnly, basePrice: BASE, quantity }),
        PricingDataError,
        `quantity ${quantity} must be refused`,
      )
    }
  })

  it('rejects a negative base price', () => {
    assert.throws(
      () =>
        priceLine({
          template,
          design: nameOnly,
          basePrice: { amountMinor: -1, currency: 'INR' },
          quantity: 1,
        }),
      PricingDataError,
    )
  })
})
