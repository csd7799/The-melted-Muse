/**
 * E5.2 — auto-flagging.
 *
 * The distinction this suite exists to protect: `validateDesign` refuses what is
 * illegal, and this flags what is legal and still likely to disappoint. A test
 * that asserted a flag on something already refused upstream would be testing
 * the wrong package.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { COLOUR_HEX, NOW, asset, design, font, snapshotInput, template } from './fixtures.test-support.ts'
import {
  CONTRAST_BORDERLINE_RATIO,
  FLAG_CODES,
  FLAG_SEVERITIES,
  contrastRatio,
  flagProof,
  hasBlockingFlag,
  relativeLuminance,
  type FlagInput,
} from './flags.ts'
import { takeSnapshot, type DesignSnapshot } from './snapshot.ts'
import { ProofingDataError } from './types.ts'

function input(overrides: Partial<FlagInput> = {}): FlagInput {
  return {
    snapshot: takeSnapshot(snapshotInput()),
    substrateHex: COLOUR_HEX['cream'] as string,
    colourHexByToken: COLOUR_HEX,
    at: NOW,
    ...overrides,
  }
}

function withText(text: string, colour = 'espresso'): DesignSnapshot {
  return takeSnapshot(
    snapshotInput({
      design: {
        ...design,
        values: {
          ...design.values,
          area_name: { type: 'text', text, font: 'Cormorant', colour },
        },
      },
    }),
  )
}

function codes(flags: readonly { code: string }[]): string[] {
  return flags.map((flag) => flag.code)
}

describe('a clean proof earns no flags', () => {
  it('returns an empty array rather than null', () => {
    const flags = flagProof(input())
    assert.deepEqual(flags, [])
    assert.equal(hasBlockingFlag(flags), false)
  })
})

describe('resolution', () => {
  it('does not flag a photograph with room to spare', () => {
    // 600 DPI against a 300 floor. Comfortable.
    assert.deepEqual(codes(flagProof(input())), [])
  })

  it('flags a photograph that clears the floor by too little', () => {
    // 310 against 300 — legal, and prints visibly soft once layout takes its
    // three percent. This is the case `validateDesign` cannot help with.
    const snapshot = takeSnapshot(snapshotInput({ assets: [{ ...asset, dpiAtPrintSize: 310 }] }))
    const flags = flagProof(input({ snapshot }))

    assert.deepEqual(codes(flags), [FLAG_CODES.RESOLUTION_BORDERLINE])
    assert.equal(flags[0]?.severity, FLAG_SEVERITIES.ADVISORY)
    assert.equal(flags[0]?.detail['comfortableDpi'], 345)
  })

  it('does not flag exactly at the borderline factor', () => {
    // 345 = 300 × 1.15. The boundary is inclusive on the safe side.
    const snapshot = takeSnapshot(snapshotInput({ assets: [{ ...asset, dpiAtPrintSize: 345 }] }))
    assert.deepEqual(codes(flagProof(input({ snapshot }))), [])
  })

  it('blocks below the floor, which should only be reachable by import', () => {
    const snapshot = takeSnapshot(snapshotInput({ assets: [{ ...asset, dpiAtPrintSize: 220 }] }))
    const flags = flagProof(input({ snapshot }))

    assert.deepEqual(codes(flags), [FLAG_CODES.RESOLUTION_BELOW_FLOOR])
    assert.equal(hasBlockingFlag(flags), true)
  })
})

describe('character count', () => {
  it('flags at ninety percent of the limit', () => {
    // 18 of 20.
    assert.deepEqual(codes(flagProof(input({ snapshot: withText('Aishwarya Chandra') }))), [])
    assert.deepEqual(codes(flagProof(input({ snapshot: withText('Aishwarya Chandran') }))), [
      FLAG_CODES.CHARACTER_COUNT_BORDERLINE,
    ])
  })

  it('counts graphemes, so a Devanagari name is not penalised for its encoding', () => {
    // Fifteen code units, well under the limit as a person counts it. A check on
    // String.length would flag every Hindi name entered.
    const flags = flagProof(input({ snapshot: withText('अनुष्का') }))
    assert.deepEqual(codes(flags), [])
  })

  it('reports the numbers, so a reviewer can decide rather than trust', () => {
    const flag = flagProof(input({ snapshot: withText('Aishwarya Chandran') }))[0]
    assert.equal(flag?.detail['used'], 18)
    assert.equal(flag?.detail['limit'], 20)
  })
})

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    assert.equal(Math.round(contrastRatio('#000000', '#FFFFFF') * 100) / 100, 21)
    assert.equal(contrastRatio('#ABCDEF', '#ABCDEF'), 1)
    assert.equal(relativeLuminance('#FFFFFF'), 1)
  })

  it('is symmetric', () => {
    assert.equal(contrastRatio('#2B1B12', '#FAF5EC'), contrastRatio('#FAF5EC', '#2B1B12'))
  })

  it('flags pale ink on a pale substrate as advisory', () => {
    // Amber on cream: legal on the allow-list, faint on the product.
    const flags = flagProof(input({ snapshot: withText('Aisha', 'amber') }))

    assert.deepEqual(codes(flags), [FLAG_CODES.CONTRAST_BORDERLINE])
    assert.ok((flags[0]?.detail['ratio'] as number) < CONTRAST_BORDERLINE_RATIO)
  })

  it('blocks ink that will not read at any size', () => {
    const flags = flagProof(
      input({
        snapshot: withText('Aisha', 'cream'),
        colourHexByToken: { ...COLOUR_HEX, cream: '#F5F0E6' },
      }),
    )

    assert.deepEqual(codes(flags), [FLAG_CODES.CONTRAST_INSUFFICIENT])
    assert.equal(hasBlockingFlag(flags), true)
  })

  it('skips the check when the substrate is unknown, rather than assuming white', () => {
    // Assuming white would flag nothing on a cream candle — the one product
    // where the check matters most.
    assert.deepEqual(codes(flagProof(input({ snapshot: withText('Aisha', 'amber'), substrateHex: null }))), [])
  })

  it('skips an unresolvable colour token without erroring', () => {
    const snapshot = withText('Aisha', 'not_a_token')
    assert.deepEqual(codes(flagProof(input({ snapshot }))), [])
  })

  it('refuses shorthand hex rather than expanding it', () => {
    assert.throws(() => contrastRatio('#fff', '#000'), ProofingDataError)
  })
})

describe('embroidery legibility (D3)', () => {
  const embroidered = () =>
    takeSnapshot(
      snapshotInput({
        template: { ...template, artefactType: 'embroidery_stitch' },
        fonts: [{ ...font, permitsEmbroidery: true }],
      }),
    )

  it('blocks text below the minimum cap height', () => {
    const flags = flagProof(
      input({ snapshot: embroidered(), capHeightMmByArea: { area_name: 4 } }),
    )

    assert.ok(codes(flags).includes(FLAG_CODES.EMBROIDERY_TEXT_TOO_SMALL))
    assert.equal(hasBlockingFlag(flags), true)
  })

  it('says nothing when the layout engine did not supply a cap height', () => {
    assert.deepEqual(codes(flagProof(input({ snapshot: embroidered() }))), [])
  })

  it('does not apply the rule to a printed artefact', () => {
    assert.deepEqual(codes(flagProof(input({ capHeightMmByArea: { area_name: 2 } }))), [])
  })
})

describe('assets', () => {
  it('blocks an unscanned image, §14.4 step 3 being non-negotiable', () => {
    const snapshot = takeSnapshot(
      snapshotInput({
        design: {
          ...design,
          values: {
            ...design.values,
            area_photo: {
              type: 'image',
              assetId: 'ast_1',
              widthPx: 2400,
              heightPx: 1800,
              byteSize: 1_200_000,
              scanStatus: 'pending',
              moderationStatus: 'passed',
            },
          },
        },
      }),
    )

    assert.deepEqual(codes(flagProof(input({ snapshot }))), [FLAG_CODES.ASSET_NOT_CLEAN])
  })

  it('blocks an image moderation has not passed, and does not decide for the human', () => {
    const snapshot = takeSnapshot(
      snapshotInput({
        design: {
          ...design,
          values: {
            ...design.values,
            area_photo: {
              type: 'image',
              assetId: 'ast_1',
              widthPx: 2400,
              heightPx: 1800,
              byteSize: 1_200_000,
              scanStatus: 'clean',
              moderationStatus: 'flagged',
            },
          },
        },
      }),
    )

    assert.deepEqual(codes(flagProof(input({ snapshot }))), [FLAG_CODES.ASSET_MODERATION_PENDING])
  })
})

describe('font licensing (G4)', () => {
  it('blocks a font with no embedding right on a printed artefact', () => {
    const snapshot = takeSnapshot(snapshotInput({ fonts: [{ ...font, permitsEmbedding: false }] }))
    const flags = flagProof(input({ snapshot }))

    assert.deepEqual(codes(flags), [FLAG_CODES.FONT_LICENCE_INSUFFICIENT])
    assert.equal(flags[0]?.detail['right'], 'embedding')
  })

  it('checks the embroidery right separately — buying one does not buy the other', () => {
    // The fixture font permits embedding and not embroidery, which is the
    // ordinary foundry position and the reason these are two flags.
    const snapshot = takeSnapshot(
      snapshotInput({ template: { ...template, artefactType: 'embroidery_stitch' } }),
    )
    const flags = flagProof(input({ snapshot }))

    assert.ok(codes(flags).includes(FLAG_CODES.FONT_LICENCE_INSUFFICIENT))
    assert.equal(
      flags.find((flag) => flag.code === FLAG_CODES.FONT_LICENCE_INSUFFICIENT)?.detail['right'],
      'embroidery',
    )
  })

  it('blocks a licence that has lapsed since the design was configured', () => {
    const snapshot = takeSnapshot(
      snapshotInput({ fonts: [{ ...font, licenceExpiresAt: '2026-01-01T00:00:00.000Z' }] }),
    )

    assert.deepEqual(codes(flagProof(input({ snapshot }))), [FLAG_CODES.FONT_LICENCE_EXPIRED])
  })

  it('allows a licence that has not lapsed yet', () => {
    const snapshot = takeSnapshot(
      snapshotInput({ fonts: [{ ...font, licenceExpiresAt: '2027-01-01T00:00:00.000Z' }] }),
    )

    assert.deepEqual(codes(flagProof(input({ snapshot }))), [])
  })

  it('blocks a font the snapshot does not carry, because the renderer would substitute', () => {
    const snapshot = takeSnapshot(snapshotInput({ fonts: [] }))
    assert.deepEqual(codes(flagProof(input({ snapshot }))), [FLAG_CODES.FONT_MISSING])
  })
})

describe('ordering and internal consistency', () => {
  it('puts blocking flags first, so the reviewer reads the stoppers first', () => {
    const snapshot = takeSnapshot(
      snapshotInput({
        assets: [{ ...asset, dpiAtPrintSize: 310 }],
        fonts: [{ ...font, permitsEmbedding: false }],
      }),
    )
    const flags = flagProof(input({ snapshot }))

    assert.equal(flags[0]?.severity, FLAG_SEVERITIES.BLOCKING)
    assert.equal(flags.at(-1)?.severity, FLAG_SEVERITIES.ADVISORY)
  })

  it('refuses a snapshot whose values and areas disagree', () => {
    // `takeSnapshot` prevents this, so reaching it means the row was written by
    // something else — and failing at the boundary beats failing in the renderer.
    const broken = { ...takeSnapshot(snapshotInput()), areas: [] }

    assert.throws(() => flagProof(input({ snapshot: broken })), ProofingDataError)
  })
})
