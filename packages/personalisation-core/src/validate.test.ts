/**
 * The Melted Muse — Constraint engine tests (E4.2)
 *
 * Run:
 *   node --test --experimental-strip-types packages/personalisation-core/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  CHARSETS,
  MAX_UPLOAD_BYTES,
  VIOLATION_CODES as V,
  countCharacters,
  validateDesign,
  type Design,
  type ImageValue,
  type PersonalisationTemplate,
  type TextValue,
} from './index.ts'

/* ========================================================================== *
 * FIXTURES
 * ========================================================================== */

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
      allowedFonts: ['Playfair', 'Inter'],
      allowedColours: ['espresso', 'amberDeep'],
      priceDeltaMinor: 9900,
    },
    {
      id: 'area_photo',
      name: 'Photo',
      type: 'image',
      minResolutionPx: { width: 1200, height: 1200 },
      priceDeltaMinor: 19900,
      optional: true,
    },
  ],
}

function text(overrides: Partial<TextValue> = {}): TextValue {
  return { type: 'text', text: 'Aarav', font: 'Playfair', colour: 'espresso', ...overrides }
}

function image(overrides: Partial<ImageValue> = {}): ImageValue {
  return {
    type: 'image',
    assetId: 'ast_01',
    widthPx: 2000,
    heightPx: 2000,
    byteSize: 2 * 1024 * 1024,
    scanStatus: 'clean',
    moderationStatus: 'passed',
    ...overrides,
  }
}

function design(values: Design['values']): Design {
  return { id: 'des_01', templateId: template.id, values }
}

function codes(result: ReturnType<typeof validateDesign>): string[] {
  return result.violations.map((violation) => violation.code)
}

/* ========================================================================== *
 * TESTS
 * ========================================================================== */

describe('§14 — a valid design', () => {
  it('accepts text alone, because the photo area is optional', () => {
    const result = validateDesign(template, design({ area_name: text() }))
    assert.equal(result.valid, true, JSON.stringify(result.violations))
  })

  it('accepts text and photo together', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image() }),
    )
    assert.equal(result.valid, true, JSON.stringify(result.violations))
  })
})

describe('§14.6 — emoji are excluded at the charset level', () => {
  it('rejects an emoji with its own code and a usable remedy', () => {
    const result = validateDesign(template, design({ area_name: text({ text: 'Aarav 🎂' }) }))
    assert.equal(result.valid, false)
    assert.ok(codes(result).includes(V.EMOJI_NOT_SUPPORTED))
  })

  it('reports emoji rather than the generic charset failure — the remedy differs', () => {
    const result = validateDesign(template, design({ area_name: text({ text: '❤️' }) }))
    assert.ok(codes(result).includes(V.EMOJI_NOT_SUPPORTED))
    assert.ok(!codes(result).includes(V.CHARSET_NOT_ALLOWED))
  })

  it('rejects a zero-width-joiner sequence, not only single emoji', () => {
    const result = validateDesign(template, design({ area_name: text({ text: 'Hi 👩‍👩‍👧' }) }))
    assert.ok(codes(result).includes(V.EMOJI_NOT_SUPPORTED))
  })
})

describe('charset', () => {
  it('rejects Devanagari in a latin_basic area', () => {
    const result = validateDesign(template, design({ area_name: text({ text: 'आरव' }) }))
    assert.ok(codes(result).includes(V.CHARSET_NOT_ALLOWED))
  })

  it('accepts Devanagari when the area allows it', () => {
    const devanagari: PersonalisationTemplate = {
      ...template,
      areas: [{ ...template.areas[0]!, allowedCharset: CHARSETS.DEVANAGARI } as never],
    }
    const result = validateDesign(devanagari, design({ area_name: text({ text: 'आरव' }) }))
    assert.equal(result.valid, true, JSON.stringify(result.violations))
  })

  it('accepts an accented name only in a latin_extended area', () => {
    const basic = validateDesign(template, design({ area_name: text({ text: 'Chloé' }) }))
    assert.ok(codes(basic).includes(V.CHARSET_NOT_ALLOWED))

    const extended: PersonalisationTemplate = {
      ...template,
      areas: [{ ...template.areas[0]!, allowedCharset: CHARSETS.LATIN_EXTENDED } as never],
    }
    assert.equal(
      validateDesign(extended, design({ area_name: text({ text: 'Chloé' }) })).valid,
      true,
    )
  })
})

describe('character limits count graphemes, not code units', () => {
  it('counts a Devanagari cluster as one character', () => {
    // 'मी' is one character to a customer and more than one to String.length.
    assert.equal(countCharacters('मी'), 1)
    assert.ok('मी'.length > 1)
  })

  it('rejects over-length text and says how much to cut', () => {
    const result = validateDesign(
      template,
      design({ area_name: text({ text: 'A'.repeat(21) }) }),
    )
    assert.ok(codes(result).includes(V.MAX_CHARACTERS_EXCEEDED))
    assert.match(result.violations[0]!.remedy, /1 character\b/)
  })

  it('accepts text exactly at the limit', () => {
    const result = validateDesign(
      template,
      design({ area_name: text({ text: 'A'.repeat(20) }) }),
    )
    assert.equal(result.valid, true)
  })
})

describe('fonts and colours', () => {
  it('rejects a font that is not on the template and lists the ones that are', () => {
    const result = validateDesign(template, design({ area_name: text({ font: 'Comic Sans' }) }))
    assert.ok(codes(result).includes(V.FONT_NOT_ALLOWED))
    assert.match(result.violations[0]!.remedy, /Playfair, Inter/)
  })

  it('rejects a colour that is not on the template', () => {
    const result = validateDesign(template, design({ area_name: text({ colour: 'neon' }) }))
    assert.ok(codes(result).includes(V.COLOUR_NOT_ALLOWED))
  })
})

describe('§14.4 — uploads', () => {
  it('rejects a file over the 15 MB cap ruled in C2', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ byteSize: MAX_UPLOAD_BYTES + 1 }) }),
    )
    assert.ok(codes(result).includes(V.FILE_TOO_LARGE))
  })

  it('accepts a file exactly at the cap', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ byteSize: MAX_UPLOAD_BYTES }) }),
    )
    assert.equal(result.valid, true)
  })

  it('blocks an unscanned asset — §14.4 step 3 is non-negotiable', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ scanStatus: 'pending' }) }),
    )
    assert.ok(codes(result).includes(V.ASSET_NOT_SCANNED))
  })

  it('blocks an infected asset', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ scanStatus: 'infected' }) }),
    )
    assert.ok(codes(result).includes(V.ASSET_REJECTED))
  })

  it('blocks an asset rejected by moderation, and lets a flagged one through to a human (C3)', () => {
    const rejected = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ moderationStatus: 'rejected' }) }),
    )
    assert.ok(codes(rejected).includes(V.ASSET_REJECTED))

    const flagged = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ moderationStatus: 'flagged' }) }),
    )
    assert.equal(flagged.valid, true, 'flagged must reach the proofing queue, not a refusal (§30.4)')
  })

  it('rejects a photo that would print blurred, and names the size needed', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_photo: image({ widthPx: 400, heightPx: 400 }) }),
    )
    assert.ok(codes(result).includes(V.RESOLUTION_TOO_LOW))
    assert.match(result.violations[0]!.remedy, /1200×1200/)
  })
})

describe('§33.2 — every violation states a problem AND a remedy', () => {
  it('never returns an empty remedy', () => {
    const result = validateDesign(
      template,
      design({
        area_name: text({ text: 'A'.repeat(30) + ' 🎈', font: 'Comic Sans', colour: 'neon' }),
        area_photo: image({ widthPx: 10, heightPx: 10, byteSize: MAX_UPLOAD_BYTES + 1 }),
        area_ghost: text(),
      }),
    )
    assert.equal(result.valid, false)
    assert.ok(result.violations.length >= 6)
    for (const violation of result.violations) {
      assert.ok(violation.problem.trim().length > 0, `${violation.code} has no problem statement`)
      assert.ok(violation.remedy.trim().length > 0, `${violation.code} has no remedy`)
    }
  })
})

describe('G2 — the design is re-validated against the template, not trusted', () => {
  it('rejects a value for an area the template does not have', () => {
    const result = validateDesign(
      template,
      design({ area_name: text(), area_smuggled: text() }),
    )
    assert.ok(codes(result).includes(V.UNKNOWN_AREA))
  })

  it('rejects a photo submitted for a text area', () => {
    const result = validateDesign(template, design({ area_name: image() as never }))
    assert.ok(codes(result).includes(V.WRONG_VALUE_TYPE))
  })

  it('requires a non-optional area to be filled', () => {
    const result = validateDesign(template, design({}))
    assert.ok(codes(result).includes(V.REQUIRED_AREA_EMPTY))
  })

  it('treats whitespace-only text as empty', () => {
    const result = validateDesign(template, design({ area_name: text({ text: '   ' }) }))
    assert.ok(codes(result).includes(V.REQUIRED_AREA_EMPTY))
  })

  it('refuses a design built on an unpublished template (I6 — the sample gate)', () => {
    for (const status of ['draft', 'sample_pending', 'retired'] as const) {
      const result = validateDesign({ ...template, status }, design({ area_name: text() }))
      assert.ok(
        codes(result).includes(V.TEMPLATE_NOT_PUBLISHED),
        `status \`${status}\` must not be purchasable`,
      )
    }
  })
})
