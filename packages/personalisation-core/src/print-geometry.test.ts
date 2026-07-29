/**
 * Print geometry.
 *
 * Every test here is about a rounding direction. The arithmetic is trivial; the
 * question of which way to round at the boundary is the whole point, and it is
 * the part that is silently wrong in most implementations — a file accepted at
 * 299 DPI against a 300 DPI requirement prints visibly soft and nothing in the
 * system ever says so.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MM_PER_INCH,
  PrintGeometryError,
  areaFitsTemplate,
  dpiAtPrintSize,
  minResolutionForArea,
  mmToPx,
  pxToMm,
} from './print-geometry.ts'

describe('mm → px always rounds UP', () => {
  it('converts a whole inch exactly', () => {
    assert.equal(mmToPx(MM_PER_INCH, 300), 300)
    assert.equal(mmToPx(MM_PER_INCH * 2, 300), 600)
  })

  it('rounds a fractional requirement up rather than down', () => {
    // 40mm at 300 DPI is 472.44px. Accepting 472 would accept a file
    // fractionally under the required density — invisible on screen, and
    // exactly the "it printed slightly soft" that §14.5 has staff catching by
    // hand afterwards.
    assert.equal(mmToPx(40, 300), 473)
  })

  it('rounds up even when the shortfall is a hundredth of a pixel', () => {
    // 25.5mm at 100 DPI = 100.39px.
    assert.equal(mmToPx(25.5, 100), 101)
  })

  it('scales with DPI', () => {
    assert.equal(mmToPx(50, 150), 296)
    assert.equal(mmToPx(50, 300), 591)
    assert.equal(mmToPx(50, 600), 1182)
  })

  it('refuses a non-positive size or DPI rather than returning zero', () => {
    // Our own data being wrong must stop the request, not produce a minimum
    // resolution of nothing that every upload then passes.
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => mmToPx(bad, 300), PrintGeometryError)
      assert.throws(() => mmToPx(40, bad), PrintGeometryError)
    }
  })
})

describe('px → mm', () => {
  it('inverts a whole inch', () => {
    assert.equal(pxToMm(300, 300), MM_PER_INCH)
  })

  it('accepts zero pixels, which is a size rather than an error', () => {
    assert.equal(pxToMm(0, 300), 0)
  })

  it('refuses a negative dimension', () => {
    assert.throws(() => pxToMm(-1, 300), PrintGeometryError)
  })
})

describe('effective DPI at a print size floors', () => {
  it('reports the exact figure when it lands whole', () => {
    assert.equal(dpiAtPrintSize(300, MM_PER_INCH), 300)
  })

  it('floors rather than rounds, so 299 is not reported as 300', () => {
    // A file that lands just under 300 DPI has not met a 300 DPI requirement,
    // and rounding it up in the proofing screen tells a staff member the
    // opposite of the truth.
    assert.equal(dpiAtPrintSize(299, MM_PER_INCH), 299)
  })

  it('reports an exactly-met requirement as met, not one short', () => {
    // REGRESSION. 1200px across 60mm is exactly 508 DPI. Spelled the obvious way
    // — `px / (mm / 25.4)` — this evaluated to 507.99999999999994 and floored to
    // 507, rejecting a file that precisely met the requirement. Caught here
    // rather than in a proofing screen, where a single wrong digit is
    // indistinguishable from a correct one.
    assert.equal(dpiAtPrintSize(1200, 60), 508)
  })

  it('round-trips against mmToPx at the boundary', () => {
    // The two functions are inverses at the point that matters: the minimum
    // resolution mmToPx demands must itself report as meeting the DPI.
    for (const [mm, dpi] of [
      [40, 300],
      [63.5, 300],
      [100, 150],
      [25.4, 600],
    ] as const) {
      assert.ok(
        dpiAtPrintSize(mmToPx(mm, dpi), mm) >= dpi,
        `${mm}mm at ${dpi}dpi round-tripped below its own requirement`,
      )
    }
  })

  it('refuses a zero print size rather than dividing by it', () => {
    assert.throws(() => dpiAtPrintSize(1200, 0), PrintGeometryError)
  })
})

describe('minimum resolution for an image area', () => {
  it('computes both axes from the template DPI', () => {
    assert.deepEqual(minResolutionForArea({ widthMm: 40, heightMm: 30, requiredDpi: 300 }), {
      width: 473,
      height: 355,
    })
  })

  it('agrees with mmToPx on each axis, so there is one rule and not two', () => {
    const input = { widthMm: 63.5, heightMm: 88.9, requiredDpi: 300 }
    assert.deepEqual(minResolutionForArea(input), {
      width: mmToPx(input.widthMm, input.requiredDpi),
      height: mmToPx(input.heightMm, input.requiredDpi),
    })
  })

  it('produces a bigger minimum for a higher DPI', () => {
    const at300 = minResolutionForArea({ widthMm: 40, heightMm: 40, requiredDpi: 300 })
    const at600 = minResolutionForArea({ widthMm: 40, heightMm: 40, requiredDpi: 600 })
    assert.ok(at600.width > at300.width)
  })
})

describe('an area must fit the sheet, bleed included', () => {
  const template = { printWidthMm: 100, printHeightMm: 80, bleedMm: 3 }

  it('accepts an area well inside the print area', () => {
    assert.equal(
      areaFitsTemplate({ area: { xMm: 10, yMm: 10, widthMm: 50, heightMm: 40 }, template }),
      true,
    )
  })

  it('accepts an area that runs exactly to the sheet edge', () => {
    assert.equal(
      areaFitsTemplate({ area: { xMm: 0, yMm: 0, widthMm: 100, heightMm: 80 }, template }),
      true,
    )
  })

  it('accepts an area that runs into the bleed, which is what bleed is for', () => {
    assert.equal(
      areaFitsTemplate({ area: { xMm: -3, yMm: -3, widthMm: 106, heightMm: 86 }, template }),
      true,
    )
  })

  it('rejects an area that overruns the bleed', () => {
    // Invisible until the first print file is generated — by which point a
    // customer has approved a proof of something that cannot be produced.
    assert.equal(
      areaFitsTemplate({ area: { xMm: 0, yMm: 0, widthMm: 104, heightMm: 80 }, template }),
      false,
    )
    assert.equal(
      areaFitsTemplate({ area: { xMm: -4, yMm: 0, widthMm: 50, heightMm: 40 }, template }),
      false,
    )
  })

  it('rejects an overrun on a template with no bleed at all', () => {
    assert.equal(
      areaFitsTemplate({
        area: { xMm: 0, yMm: 0, widthMm: 100.5, heightMm: 80 },
        template: { printWidthMm: 100, printHeightMm: 80, bleedMm: 0 },
      }),
      false,
    )
  })
})
