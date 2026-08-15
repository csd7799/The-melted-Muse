/**
 * §19's live preview — the arithmetic that puts a name on a photograph.
 *
 * The stakes are higher than "a preview looks right": §14.3 requires that what
 * the customer approved on the proof keeps rendering and printing exactly as it
 * did, and the studio, the proof render and the print artefact all read these
 * same numbers. A drift here is a customer approving one thing and receiving
 * another, discovered after it has been printed.
 *
 * Run:
 *   node --test --experimental-strip-types packages/personalisation-core/src/preview-geometry.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  PreviewGeometryError,
  TEXT_HEIGHT_FRACTION,
  areaWithinPrint,
  previewBoxFor,
  textHeightPct,
  type AreaGeometryMm,
  type PrintAreaPlacement,
  type PrintSizeMm,
} from './preview-geometry.ts'

/** A 60 × 40 mm candle label. */
const PRINT: PrintSizeMm = { printWidthMm: 60, printHeightMm: 40 }

/** The label occupies the middle third of the photograph, squarely. */
const PLACEMENT: PrintAreaPlacement = {
  leftPct: 30,
  topPct: 40,
  widthPct: 40,
  heightPct: 20,
  rotationDeg: 0,
}

const CENTRED_NAME: AreaGeometryMm = {
  xMm: 15,
  yMm: 10,
  widthMm: 30,
  heightMm: 20,
  rotationDeg: 0,
}

describe('composing the two coordinate systems', () => {
  it('places an area at the same fraction of the print as of its box on the photograph', () => {
    const box = previewBoxFor({ area: CENTRED_NAME, print: PRINT, placement: PLACEMENT })

    // 15/60 = a quarter across the print → a quarter across the print's 40% box.
    assert.equal(box.leftPct, 30 + 0.25 * 40)
    // 10/40 = a quarter down → a quarter down the 20% box.
    assert.equal(box.topPct, 40 + 0.25 * 20)
    assert.equal(box.widthPct, 0.5 * 40)
    assert.equal(box.heightPct, 0.5 * 20)
  })

  it('maps an area filling the whole print onto the whole placement', () => {
    const full: AreaGeometryMm = {
      xMm: 0,
      yMm: 0,
      widthMm: 60,
      heightMm: 40,
      rotationDeg: 0,
    }

    assert.deepEqual(previewBoxFor({ area: full, print: PRINT, placement: PLACEMENT }), {
      leftPct: 30,
      topPct: 40,
      widthPct: 40,
      heightPct: 20,
      rotationDeg: 0,
    })
  })

  it('adds the camera’s angle to the artwork’s own', () => {
    const tilted: PrintAreaPlacement = { ...PLACEMENT, rotationDeg: 3 }
    const rotatedArea: AreaGeometryMm = { ...CENTRED_NAME, rotationDeg: -10 }

    // Two different facts — how the label was designed, and how it was
    // photographed — and the preview shows both.
    assert.equal(
      previewBoxFor({ area: rotatedArea, print: PRINT, placement: tilted }).rotationDeg,
      -7,
    )
  })

  it('does not distort when the photograph’s aspect differs from the print’s', () => {
    // A 60×40mm print (3:2) shown in a 40%×20% box on a square photograph is
    // *already* distorted by the placement — and that is correct, because the
    // placement describes what the camera saw. What must hold is that an area is
    // distorted by exactly the same amount as the print it sits in.
    const half: AreaGeometryMm = { xMm: 0, yMm: 0, widthMm: 30, heightMm: 20, rotationDeg: 0 }
    const box = previewBoxFor({ area: half, print: PRINT, placement: PLACEMENT })

    assert.equal(box.widthPct / PLACEMENT.widthPct, 0.5)
    assert.equal(box.heightPct / PLACEMENT.heightPct, 0.5)
  })

  it('refuses a template with no printable area rather than dividing by zero', () => {
    assert.throws(
      () =>
        previewBoxFor({
          area: CENTRED_NAME,
          print: { printWidthMm: 0, printHeightMm: 40 },
          placement: PLACEMENT,
        }),
      PreviewGeometryError,
    )
  })
})

describe('an area that does not fit its print', () => {
  it('accepts one that sits exactly on the edge', () => {
    assert.equal(
      areaWithinPrint({
        area: { xMm: 30, yMm: 20, widthMm: 30, heightMm: 20, rotationDeg: 0 },
        print: PRINT,
      }),
      true,
    )
  })

  it('rejects one that overruns, in each direction independently', () => {
    const cases: AreaGeometryMm[] = [
      { xMm: 31, yMm: 20, widthMm: 30, heightMm: 20, rotationDeg: 0 },
      { xMm: 30, yMm: 21, widthMm: 30, heightMm: 20, rotationDeg: 0 },
      { xMm: -1, yMm: 0, widthMm: 30, heightMm: 20, rotationDeg: 0 },
      { xMm: 0, yMm: -1, widthMm: 30, heightMm: 20, rotationDeg: 0 },
    ]

    for (const area of cases) {
      assert.equal(areaWithinPrint({ area, print: PRINT }), false, JSON.stringify(area))
    }
  })

  it('rejects a zero-sized area, which is a misconfigured row rather than an empty one', () => {
    assert.equal(
      areaWithinPrint({
        area: { xMm: 0, yMm: 0, widthMm: 0, heightMm: 20, rotationDeg: 0 },
        print: PRINT,
      }),
      false,
    )
  })

  it('is still computed for an overrunning area, so the preview shows the truth', () => {
    // Deliberately not clamped. Text sliding off the candle is honest; text
    // silently pulled back inside shows the customer something that cannot be
    // printed, and they approve it.
    const over: AreaGeometryMm = { xMm: 55, yMm: 0, widthMm: 30, heightMm: 20, rotationDeg: 0 }
    const box = previewBoxFor({ area: over, print: PRINT, placement: PLACEMENT })

    assert.ok(box.leftPct + box.widthPct > PLACEMENT.leftPct + PLACEMENT.widthPct)
  })
})

describe('text sizing', () => {
  it('leaves room for descenders and Devanagari matras', () => {
    // §14.6 admits Devanagari, where a vowel sign sits above the line. Anything
    // much over 0.8 clips it — in a way an English-reading reviewer does not
    // notice, which is the part that makes it worth a test rather than a comment.
    assert.ok(TEXT_HEIGHT_FRACTION < 0.8)
    assert.ok(TEXT_HEIGHT_FRACTION > 0.5)
    assert.equal(textHeightPct(), 72)
  })
})
