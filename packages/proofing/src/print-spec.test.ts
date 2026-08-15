/**
 * E5.4 — colour management, bleed, safe margins and font licences (G4).
 *
 * Two things are being protected here. First, that a colour profile is *data*:
 * a template says which condition it separates for, and nothing silently
 * defaults. Second, that bleed and safe margin are computed the same way every
 * time — the arithmetic is trivial and the cost of getting it wrong is a reprint.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  COLOUR_SPACES,
  MM_PER_INCH,
  areaEncroachment,
  assertPrintSpec,
  colourSpaceOf,
  conversionRequired,
  decideFontUsage,
  mmToPx,
  rightRequiredFor,
  sheetGeometry,
  type PrintSpecInput,
} from './print-spec.ts'
import { ProofingDataError } from './types.ts'

const spec: PrintSpecInput = {
  printWidthMm: 200,
  printHeightMm: 90,
  bleedMm: 3,
  safeMarginMm: 5,
  requiredDpi: 300,
}

describe('colour profiles', () => {
  it('knows the space each profile describes', () => {
    assert.equal(colourSpaceOf('sRGB'), COLOUR_SPACES.RGB)
    assert.equal(colourSpaceOf('FOGRA39'), COLOUR_SPACES.CMYK)
    assert.equal(colourSpaceOf('ThreadPalette'), COLOUR_SPACES.THREAD)
  })

  it('refuses an unknown profile rather than passing the string through', () => {
    // A typo here produces a file that looks right in preview and separates
    // wrong on press — the most expensive error class in the system.
    assert.throws(() => colourSpaceOf('FOGRA93'), ProofingDataError)
  })

  it('requires a transform when the working and output profiles differ', () => {
    assert.equal(
      conversionRequired({
        artefactType: 'print_raster',
        workingProfile: 'sRGB',
        outputProfile: 'FOGRA39',
      }),
      true,
    )
  })

  it('requires none when they are already the same', () => {
    assert.equal(
      conversionRequired({
        artefactType: 'print_vector',
        workingProfile: 'FOGRA39',
        outputProfile: 'FOGRA39',
      }),
      false,
    )
  })

  it('refuses an RGB output profile for a printed artefact', () => {
    // Handing a print house an sRGB TIFF means they convert it, with whatever is
    // on their RIP — outside our control and outside our record.
    assert.throws(
      () =>
        conversionRequired({
          artefactType: 'print_raster',
          workingProfile: 'sRGB',
          outputProfile: 'sRGB',
        }),
      ProofingDataError,
    )
  })

  it('expects a thread palette for embroidery', () => {
    assert.doesNotThrow(() =>
      conversionRequired({
        artefactType: 'embroidery_stitch',
        workingProfile: 'sRGB',
        outputProfile: 'ThreadPalette',
      }),
    )
  })
})

describe('sheet geometry', () => {
  const geometry = sheetGeometry(spec)

  it('extends the sheet by the bleed on every edge', () => {
    assert.equal(geometry.bleedWidthMm, 206)
    assert.equal(geometry.bleedHeightMm, 96)
    assert.equal(geometry.trimOffsetMm, 3)
  })

  it('insets the safe box from the trim, not from the bleed', () => {
    assert.equal(geometry.safeWidthMm, 190)
    assert.equal(geometry.safeHeightMm, 80)
    assert.equal(geometry.safeOffsetMm, 8)
  })

  it('rounds pixels up, because a hair short is a white sliver at the trim', () => {
    // 206mm at 300 DPI is 2433.07…
    assert.equal(geometry.bleedWidthPx, 2434)
    assert.equal(mmToPx(MM_PER_INCH, 300), 300)
    assert.equal(mmToPx(MM_PER_INCH + 0.001, 300), 301)
  })

  it('handles a template with no bleed', () => {
    const flat = sheetGeometry({ ...spec, bleedMm: 0 })
    assert.equal(flat.bleedWidthMm, flat.trimWidthMm)
  })
})

describe('assertPrintSpec', () => {
  it('refuses a safe margin that leaves no safe area', () => {
    // Reads as a design problem and is a template problem: every design against
    // it would flag.
    assert.throws(() => assertPrintSpec({ ...spec, safeMarginMm: 45 }), ProofingDataError)
  })

  it('refuses non-positive dimensions and DPI', () => {
    assert.throws(() => assertPrintSpec({ ...spec, printWidthMm: 0 }), ProofingDataError)
    assert.throws(() => assertPrintSpec({ ...spec, requiredDpi: -300 }), ProofingDataError)
  })

  it('refuses a negative bleed', () => {
    assert.throws(() => assertPrintSpec({ ...spec, bleedMm: -1 }), ProofingDataError)
  })

  it('allows zero bleed and zero safe margin', () => {
    assert.doesNotThrow(() => assertPrintSpec({ ...spec, bleedMm: 0, safeMarginMm: 0 }))
  })
})

describe('areaEncroachment', () => {
  it('passes an area comfortably inside the safe box', () => {
    const result = areaEncroachment({ spec, xMm: 20, yMm: 20, widthMm: 60, heightMm: 30 })

    assert.equal(result.withinSafeArea, true)
    assert.equal(result.withinTrim, true)
    assert.deepEqual(result.overhangMm, { left: 0, top: 0, right: 0, bottom: 0 })
  })

  it('measures how far past the safe box an area reaches', () => {
    const result = areaEncroachment({ spec, xMm: 2, yMm: 20, widthMm: 60, heightMm: 30 })

    assert.equal(result.withinSafeArea, false)
    assert.equal(result.overhangMm.left, 3)
    assert.equal(result.withinTrim, true)
  })

  it('treats the safe boundary itself as inside', () => {
    const result = areaEncroachment({ spec, xMm: 5, yMm: 5, widthMm: 190, heightMm: 80 })
    assert.equal(result.withinSafeArea, true)
  })

  it('reports an area past the trim as well', () => {
    const result = areaEncroachment({ spec, xMm: -4, yMm: 20, widthMm: 60, heightMm: 30 })
    assert.equal(result.withinTrim, false)
  })

  it('uses the rotated bounding box, which errs toward flagging', () => {
    // A 60×30 area at 45° bounds to ~63.6 square. Conservative on purpose: it
    // can report an encroachment the true rotated shape clears, never the reverse.
    const upright = areaEncroachment({ spec, xMm: 6, yMm: 6, widthMm: 60, heightMm: 30 })
    const turned = areaEncroachment({
      spec,
      xMm: 6,
      yMm: 6,
      widthMm: 60,
      heightMm: 30,
      rotationDeg: 45,
    })

    assert.equal(upright.withinSafeArea, true)
    assert.equal(turned.withinSafeArea, false)
  })

  it('is unchanged by a 180° rotation', () => {
    const base = areaEncroachment({ spec, xMm: 20, yMm: 20, widthMm: 60, heightMm: 30 })
    const flipped = areaEncroachment({
      spec,
      xMm: 20,
      yMm: 20,
      widthMm: 60,
      heightMm: 30,
      rotationDeg: 180,
    })

    assert.deepEqual(base.overhangMm, flipped.overhangMm)
  })

  it('does not report floating-point dust as an overhang', () => {
    const result = areaEncroachment({
      spec,
      xMm: 5,
      yMm: 5,
      widthMm: 60,
      heightMm: 30,
      rotationDeg: 360,
    })

    assert.equal(result.withinSafeArea, true)
  })
})

describe('font licensing (G4)', () => {
  const base = {
    family: 'Cormorant',
    licenceType: 'commercial-desktop',
    permitsEmbedding: true,
    permitsEmbroidery: false,
    licenceExpiresAt: null,
    at: '2026-11-02T00:00:00.000Z',
  }

  it('maps each artefact type to the right it consumes', () => {
    assert.equal(rightRequiredFor('print_raster'), 'embedding')
    assert.equal(rightRequiredFor('print_vector'), 'embedding')
    assert.equal(rightRequiredFor('embroidery_stitch'), 'embroidery')
  })

  it('permits a print use under an embedding grant', () => {
    assert.deepEqual(decideFontUsage({ ...base, artefactType: 'print_raster' }), {
      permitted: true,
    })
  })

  it('refuses the embroidery use of the same font', () => {
    // The ordinary foundry position: a stitch file is a derivative work of the
    // outlines and is licensed separately.
    const decision = decideFontUsage({ ...base, artefactType: 'embroidery_stitch' })

    assert.equal(decision.permitted, false)
    assert.equal(decision.permitted === false ? decision.code : null, 'no_grant')
  })

  it('refuses a lapsed licence even though the design predates the lapse', () => {
    const decision = decideFontUsage({
      ...base,
      licenceExpiresAt: '2026-06-01T00:00:00.000Z',
      artefactType: 'print_raster',
    })

    assert.equal(decision.permitted === false ? decision.code : null, 'expired')
  })

  it('permits a licence expiring in the future', () => {
    assert.deepEqual(
      decideFontUsage({
        ...base,
        licenceExpiresAt: '2027-06-01T00:00:00.000Z',
        artefactType: 'print_raster',
      }),
      { permitted: true },
    )
  })

  it('treats the expiry instant itself as expired', () => {
    const decision = decideFontUsage({
      ...base,
      licenceExpiresAt: base.at,
      artefactType: 'print_raster',
    })

    assert.equal(decision.permitted, false)
  })

  it('reports the missing grant before the expiry, which is the more useful message', () => {
    const decision = decideFontUsage({
      ...base,
      licenceExpiresAt: '2020-01-01T00:00:00.000Z',
      artefactType: 'embroidery_stitch',
    })

    assert.equal(decision.permitted === false ? decision.code : null, 'no_grant')
  })
})
