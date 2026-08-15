/**
 * E5.4 — colour-managed output: ICC profiles, CMYK conversion, bleed, safe
 * margins, licensed embedded fonts (gap **G4**).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A COLOUR PROFILE IS DATA AND NOT A RENDERER SETTING
 *
 * The studio composites in sRGB because a browser has no other option. A trade
 * printer takes CMYK separated for a named condition — FOGRA39 for coated
 * European stock, GRACoL for US, and the difference between them is visible on
 * exactly the colours a gifting brand cares about: warm ambers and deep reds sit
 * near the edge of the CMYK gamut and shift differently under each.
 *
 * If the profile lived in the renderer's configuration, every artefact ever
 * produced would carry whatever the renderer was configured with **on the day it
 * ran**, and a proof approved in October would separate differently in December
 * with no record that anything changed. So it lives on the template, is copied
 * into the snapshot (`snapshot.ts`), and is stated on the artefact row. Three
 * copies, deliberately: the specification, what was approved, and what was made.
 *
 * §14.3's own words for the same idea — "the browser preview is never used as
 * the print source".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Nothing here performs a colour transform. It decides which transform is
 * required and refuses combinations that cannot produce a printable file; the
 * ICC engine lives in the worker tier with the bytes.
 *
 * @see §14.3, gap G4, §28.2 `personalisation_template` / `font_asset`
 */

import { ARTEFACT_TYPES, ProofingDataError, type ArtefactType } from './types.ts'

/* ========================================================================== *
 * COLOUR SPACES AND PROFILES
 * ========================================================================== */

export const COLOUR_SPACES = {
  RGB: 'rgb',
  CMYK: 'cmyk',
  /** Embroidery has no continuous colour at all — it has a thread palette. */
  THREAD: 'thread',
} as const

export type ColourSpace = (typeof COLOUR_SPACES)[keyof typeof COLOUR_SPACES]

/**
 * ICC profiles this pipeline knows, and the space each one describes.
 *
 * An allow-list, not a free-text field, because `colour_profile` is a string
 * column and a typo in it produces a file that looks right in preview and
 * separates wrong on press — the most expensive class of error in this system,
 * discovered after the ink is down.
 *
 * Adding a profile is a deliberate act: the file has to exist in the worker's
 * profile directory, so a name here that the worker cannot load would be a
 * runtime failure at artefact time rather than a review-time question.
 */
export const COLOUR_PROFILES: Readonly<Record<string, ColourSpace>> = Object.freeze({
  /** The studio's working space and the only one a browser can composite in. */
  sRGB: COLOUR_SPACES.RGB,
  /** Wider RGB, for photographic assets that arrive tagged with it. Converted, never printed from. */
  AdobeRGB1998: COLOUR_SPACES.RGB,
  /** Coated FOGRA39 — the European sheet-fed standard, and the default our printers ask for. */
  FOGRA39: COLOUR_SPACES.CMYK,
  /** Uncoated FOGRA47 — kraft sleeves and uncoated label stock separate very differently. */
  FOGRA47: COLOUR_SPACES.CMYK,
  /** US coated, for the day a supplier is not in Europe. */
  GRACoL2006: COLOUR_SPACES.CMYK,
  /** Thread palettes are not an ICC profile; the name is here so the column is never empty. */
  ThreadPalette: COLOUR_SPACES.THREAD,
})

export function colourSpaceOf(profile: string): ColourSpace {
  const space = COLOUR_PROFILES[profile]

  if (space === undefined) {
    throw new ProofingDataError(
      `\`${profile}\` is not a colour profile this pipeline knows. Permitted: ` +
        `${Object.keys(COLOUR_PROFILES).join(', ')}. A profile the renderer cannot load is a file ` +
        'that separates wrong on press, which is discovered after the ink is down.',
    )
  }

  return space
}

/**
 * The colour space each artefact type must ultimately be delivered in.
 *
 * `print_raster` is CMYK because DTF and DTG both consume separated data —
 * handing a print house an sRGB TIFF means *they* convert it, with whatever
 * profile is on their RIP, and the result is outside our control and outside our
 * record.
 */
export const REQUIRED_OUTPUT_SPACE: Readonly<Record<ArtefactType, ColourSpace>> =
  Object.freeze({
    [ARTEFACT_TYPES.PRINT_RASTER]: COLOUR_SPACES.CMYK,
    [ARTEFACT_TYPES.PRINT_VECTOR]: COLOUR_SPACES.CMYK,
    [ARTEFACT_TYPES.EMBROIDERY_STITCH]: COLOUR_SPACES.THREAD,
  })

/** Whether the renderer has to run an ICC transform, or is already in the target space. */
export function conversionRequired(input: {
  readonly artefactType: ArtefactType
  readonly workingProfile: string
  readonly outputProfile: string
}): boolean {
  const target = REQUIRED_OUTPUT_SPACE[input.artefactType]
  if (colourSpaceOf(input.outputProfile) !== target) {
    throw new ProofingDataError(
      `A \`${input.artefactType}\` artefact must be delivered in ${target}, but \`${input.outputProfile}\` ` +
        `is a ${colourSpaceOf(input.outputProfile)} profile.`,
    )
  }
  return input.workingProfile !== input.outputProfile
}

/* ========================================================================== *
 * GEOMETRY — BLEED AND SAFE MARGIN
 * ========================================================================== */

export const MM_PER_INCH = 25.4

/**
 * The three boxes every print file has, and what each one is for.
 *
 * - **bleed box** — the sheet as rendered. Artwork runs to this edge.
 * - **trim box** — where the blade or the die actually cuts. This is the
 *   finished size the customer perceives.
 * - **safe box** — inset from the trim by the safe margin. Nothing that must
 *   survive may cross it.
 *
 * Bleed exists because cutting is mechanical and drifts by a millimetre or two.
 * Artwork that stops exactly at the trim shows a white sliver on the drifted
 * side; artwork that runs past it does not. The safe margin is the same fact
 * mirrored: text sitting on the trim line loses a letter when the drift goes the
 * other way.
 */
export interface SheetGeometry {
  readonly trimWidthMm: number
  readonly trimHeightMm: number
  readonly bleedWidthMm: number
  readonly bleedHeightMm: number
  readonly safeWidthMm: number
  readonly safeHeightMm: number
  /** Offset of the trim box within the bleed box — equal to the bleed on every edge. */
  readonly trimOffsetMm: number
  /** Offset of the safe box within the bleed box: bleed + safe margin. */
  readonly safeOffsetMm: number
  /** The rendered sheet in pixels at the template's DPI, rounded up. */
  readonly bleedWidthPx: number
  readonly bleedHeightPx: number
}

export interface PrintSpecInput {
  readonly printWidthMm: number
  readonly printHeightMm: number
  readonly bleedMm: number
  readonly safeMarginMm: number
  readonly requiredDpi: number
}

/**
 * Rounds **up**, always.
 *
 * A sheet rendered at 1049.6 pixels cannot be 1049 — that is a hair under the
 * physical size, and the missing hair is at the trim edge where it becomes the
 * white sliver bleed exists to prevent. `@tmm/personalisation-core`'s
 * `minResolutionForArea` rounds up for the same reason and says so.
 */
export function mmToPx(mm: number, dpi: number): number {
  return Math.ceil((mm / MM_PER_INCH) * dpi)
}

export function sheetGeometry(spec: PrintSpecInput): SheetGeometry {
  assertPrintSpec(spec)

  const trimOffsetMm = spec.bleedMm
  const safeOffsetMm = spec.bleedMm + spec.safeMarginMm
  const bleedWidthMm = spec.printWidthMm + spec.bleedMm * 2
  const bleedHeightMm = spec.printHeightMm + spec.bleedMm * 2

  return {
    trimWidthMm: spec.printWidthMm,
    trimHeightMm: spec.printHeightMm,
    bleedWidthMm,
    bleedHeightMm,
    safeWidthMm: spec.printWidthMm - spec.safeMarginMm * 2,
    safeHeightMm: spec.printHeightMm - spec.safeMarginMm * 2,
    trimOffsetMm,
    safeOffsetMm,
    bleedWidthPx: mmToPx(bleedWidthMm, spec.requiredDpi),
    bleedHeightPx: mmToPx(bleedHeightMm, spec.requiredDpi),
  }
}

/**
 * Refuse a specification that cannot produce a printable file.
 *
 * Every branch here is a template-editor mistake caught at the template rather
 * than at the press. A safe margin wider than half the sheet is the interesting
 * one: it produces a *negative* safe area, which is not a small error — it means
 * the template says nothing may be printed anywhere on it, and every design ever
 * configured against it would flag.
 */
export function assertPrintSpec(spec: PrintSpecInput): void {
  const positive: readonly [string, number][] = [
    ['printWidthMm', spec.printWidthMm],
    ['printHeightMm', spec.printHeightMm],
    ['requiredDpi', spec.requiredDpi],
  ]

  for (const [label, value] of positive) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new ProofingDataError(`${label} must be a positive number, got ${value}.`)
    }
  }

  const nonNegative: readonly [string, number][] = [
    ['bleedMm', spec.bleedMm],
    ['safeMarginMm', spec.safeMarginMm],
  ]

  for (const [label, value] of nonNegative) {
    if (!Number.isFinite(value) || value < 0) {
      throw new ProofingDataError(`${label} must be zero or greater, got ${value}.`)
    }
  }

  if (spec.safeMarginMm * 2 >= spec.printWidthMm || spec.safeMarginMm * 2 >= spec.printHeightMm) {
    throw new ProofingDataError(
      `A safe margin of ${spec.safeMarginMm}mm leaves no safe area on a ` +
        `${spec.printWidthMm}×${spec.printHeightMm}mm print. Every design against this template ` +
        'would flag, which reads as a design problem and is a template problem.',
    )
  }
}

/**
 * Does this area sit inside the safe box?
 *
 * Coordinates are millimetres from the **trim** origin, which is how the
 * template editor stores them (`personalisation_area.x_mm` / `y_mm`) — the
 * designer positions against the finished product, not against a sheet with
 * bleed they never see.
 *
 * Rotation is deliberately handled by bounding box rather than by the true
 * rotated rectangle. A bounding box is conservative: it can report an
 * encroachment that the rotated shape would have cleared, and never the reverse.
 * Being wrong in the direction of "somebody looks at it" is the correct
 * direction for a print check.
 */
export function areaEncroachment(input: {
  readonly spec: PrintSpecInput
  readonly xMm: number
  readonly yMm: number
  readonly widthMm: number
  readonly heightMm: number
  readonly rotationDeg?: number
}): {
  readonly withinSafeArea: boolean
  readonly withinTrim: boolean
  /** How far past the safe box the area reaches, per edge. Zero where it is inside. */
  readonly overhangMm: {
    readonly left: number
    readonly top: number
    readonly right: number
    readonly bottom: number
  }
} {
  assertPrintSpec(input.spec)

  const rotation = ((input.rotationDeg ?? 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(rotation))
  const sin = Math.abs(Math.sin(rotation))

  // Axis-aligned bounding box of the rotated rectangle, about its own centre.
  const boundWidth = input.widthMm * cos + input.heightMm * sin
  const boundHeight = input.widthMm * sin + input.heightMm * cos
  const centreX = input.xMm + input.widthMm / 2
  const centreY = input.yMm + input.heightMm / 2

  const left = centreX - boundWidth / 2
  const top = centreY - boundHeight / 2
  const right = centreX + boundWidth / 2
  const bottom = centreY + boundHeight / 2

  const margin = input.spec.safeMarginMm
  const overhangMm = {
    left: round3(Math.max(0, margin - left)),
    top: round3(Math.max(0, margin - top)),
    right: round3(Math.max(0, right - (input.spec.printWidthMm - margin))),
    bottom: round3(Math.max(0, bottom - (input.spec.printHeightMm - margin))),
  }

  return {
    withinSafeArea:
      overhangMm.left === 0 &&
      overhangMm.top === 0 &&
      overhangMm.right === 0 &&
      overhangMm.bottom === 0,
    withinTrim:
      left >= 0 &&
      top >= 0 &&
      right <= input.spec.printWidthMm &&
      bottom <= input.spec.printHeightMm,
    overhangMm,
  }
}

/** Floating-point millimetres are noise past three places; 0.0000000001mm of overhang is zero. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/* ========================================================================== *
 * FONT LICENSING (G4)
 * ========================================================================== */

export const FONT_RIGHTS = {
  /** Embedding the outlines in a print file — PDF/X, or rasterised into a TIFF. */
  EMBEDDING: 'embedding',
  /** Deriving stitch paths from the outlines. A separate grant, routinely withheld. */
  EMBROIDERY: 'embroidery',
} as const

export type FontRight = (typeof FONT_RIGHTS)[keyof typeof FONT_RIGHTS]

/** Which right an artefact type consumes. */
export function rightRequiredFor(type: ArtefactType): FontRight {
  return type === ARTEFACT_TYPES.EMBROIDERY_STITCH
    ? FONT_RIGHTS.EMBROIDERY
    : FONT_RIGHTS.EMBEDDING
}

export type FontLicenceDecision =
  | { readonly permitted: true }
  | { readonly permitted: false; readonly code: 'no_grant' | 'expired'; readonly message: string }

/**
 * May this font be used to make this artefact, now?
 *
 * G4's point is that these rights are a **purchase**, tracked as data — not an
 * assumption made once when the font was installed. Two things follow, and both
 * are here:
 *
 *  1. The grant is per right. A foundry that licenses desktop embedding very
 *     commonly excludes embroidery digitising, because a stitch file is a
 *     derivative work of the outlines.
 *  2. The grant expires. An expired licence does not invalidate the proof that
 *     was approved under it — but producing a *new* file today is a new use.
 */
export function decideFontUsage(input: {
  readonly family: string
  readonly licenceType: string
  readonly permitsEmbedding: boolean
  readonly permitsEmbroidery: boolean
  readonly licenceExpiresAt: string | null
  readonly artefactType: ArtefactType
  readonly at: string
}): FontLicenceDecision {
  const right = rightRequiredFor(input.artefactType)
  const granted = right === FONT_RIGHTS.EMBROIDERY ? input.permitsEmbroidery : input.permitsEmbedding

  if (!granted) {
    return {
      permitted: false,
      code: 'no_grant',
      message:
        `\`${input.family}\` carries no ${right} right under its \`${input.licenceType}\` licence. ` +
        'G4 makes this a purchase tracked as data; it is not implied by the font being installed.',
    }
  }

  if (input.licenceExpiresAt !== null && input.licenceExpiresAt <= input.at) {
    return {
      permitted: false,
      code: 'expired',
      message:
        `\`${input.family}\`'s licence expired on ${input.licenceExpiresAt}. Producing a file today ` +
        'is a fresh use, whatever date the design was configured on.',
    }
  }

  return { permitted: true }
}
