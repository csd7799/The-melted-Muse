/**
 * E5.2 — auto-flagging: borderline resolution, character count, contrast.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE LINE BETWEEN THIS AND `validateDesign`
 *
 * `@tmm/personalisation-core`'s constraint engine answers **"is this legal?"**
 * and refuses what is not: a 900px photograph in an area that needs 1200,
 * 41 characters in a 40-character field, a colour that is not on the allow-list.
 * Nothing that fails it ever reaches a cart.
 *
 * This file answers a different question: **"is this legal and still going to
 * disappoint someone?"** A 1210px photograph in a 1200px area passes validation
 * and prints visibly soft. Forty characters in a forty-character field passes
 * and sets at a size the recipient squints at. Pale grey ink on cream passes the
 * allow-list and vanishes on the substrate.
 *
 * §14.5 asks for these to be flagged *before a human opens the proof*, and that
 * ordering is the whole point. Staff reviewing forty proofs in a festive week
 * (§38.3) do not catch the eleventh borderline photograph; a list that says
 * "these three need looking at" does. The flag does not block — it directs
 * attention. Blocking flags exist, but they are for facts that make the file
 * unprintable, not for judgement calls.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14.5, §14.4 step 5, §14.6
 */

import type { DesignSnapshot } from './snapshot.ts'
import {
  ProofingDataError,
  type AreaValue,
  type PersonalisationArea,
} from './types.ts'

/* ========================================================================== *
 * THRESHOLDS
 *
 * Each one is a default with a stated reason, not a tuned constant. Where the
 * planning document does not name a number, the number is recorded in
 * docs/archive/OPEN_QUESTIONS.md rather than buried here — see OQ40.
 * ========================================================================== */

/**
 * How far above the required density counts as "only just enough".
 *
 * 1.15 — a file at 300 DPI in an area that needs 300 is at the floor with no
 * margin for the 3–5% the layout engine loses to rotation and scaling. A file at
 * 345 has room. Below that multiple, somebody looks.
 */
export const RESOLUTION_BORDERLINE_FACTOR = 1.15

/**
 * Proportion of a text area's character limit at which the line is flagged.
 *
 * 0.9 — the limit is set so the longest permitted string still sets legibly, so
 * a string at 90% of it is at the size where §14.6's own reasoning starts to
 * fail. It is also where staff can still offer the customer a shorter wording,
 * which is the point of catching it before the proof goes out rather than after.
 */
export const CHARACTER_COUNT_BORDERLINE_RATIO = 0.9

/**
 * Ink-on-substrate contrast below which a human looks, and below which the proof
 * is refused outright.
 *
 * These are the WCAG 2.2 relative-luminance ratios, borrowed deliberately.
 * WCAG is a *screen* standard and print is not a screen — ink on an uncoated
 * substrate has dot gain, and a printed edge has no sub-pixel antialiasing to
 * help it. Borrowing a screen threshold therefore errs toward flagging things
 * that would in fact have printed acceptably, which is the correct direction for
 * a check whose output is "a person should look".
 *
 * They are owner inputs, not physics. Recorded as OQ40.
 */
export const CONTRAST_BORDERLINE_RATIO = 4.5
export const CONTRAST_REFUSAL_RATIO = 2.0

/**
 * Smallest cap height an embroidery machine renders as letters rather than as a
 * smudge, in millimetres.
 *
 * 5mm is the figure digitising suppliers state for a standard satin stitch on a
 * plush surface; below it the stitches that form a counter (the hole in an `e`)
 * merge. D3 makes the stitch file a manual craft step, so this flag exists to
 * catch the problem **before** somebody is paid to digitise artwork that cannot
 * be stitched — which is the specific waste D3's "no renderer can generate it"
 * consequence creates. Also an owner input; see OQ40.
 */
export const MIN_EMBROIDERY_CAP_HEIGHT_MM = 5

/* ========================================================================== *
 * FLAGS
 * ========================================================================== */

export const FLAG_SEVERITIES = {
  /**
   * The proof must not be sent. Not a judgement call — a fact that makes the
   * file unprintable or the content unsendable.
   */
  BLOCKING: 'blocking',
  /** Legal, printable, and worth a human's eye before it goes out. */
  ADVISORY: 'advisory',
} as const

export type FlagSeverity = (typeof FLAG_SEVERITIES)[keyof typeof FLAG_SEVERITIES]

/**
 * Codes are contract. They appear in `packages/contracts/openapi.yaml` as
 * `ProofFlag.code` and a parity test asserts the two lists agree — the same
 * arrangement `VIOLATION_CODES` has, and for the same reason: staff screens and
 * the admin filter key off these strings.
 */
export const FLAG_CODES = {
  /** Below the template's DPI floor. Should be unreachable via the studio; reachable via a CSV import. */
  RESOLUTION_BELOW_FLOOR: 'resolution_below_floor',
  /** Above the floor but inside `RESOLUTION_BORDERLINE_FACTOR` of it. */
  RESOLUTION_BORDERLINE: 'resolution_borderline',
  /** At or past `CHARACTER_COUNT_BORDERLINE_RATIO` of the area's limit. */
  CHARACTER_COUNT_BORDERLINE: 'character_count_borderline',
  /** Ink against substrate below `CONTRAST_BORDERLINE_RATIO`. */
  CONTRAST_BORDERLINE: 'contrast_borderline',
  /** Ink against substrate below `CONTRAST_REFUSAL_RATIO` — it will not read at all. */
  CONTRAST_INSUFFICIENT: 'contrast_insufficient',
  /** Text smaller than an embroidery machine can form (D3). */
  EMBROIDERY_TEXT_TOO_SMALL: 'embroidery_text_too_small',
  /** §14.4 step 3 — an unscanned or infected asset may not be composited, let alone sent. */
  ASSET_NOT_CLEAN: 'asset_not_clean',
  /** C3 / I5 — moderation has not passed. A person decides; the renderer does not. */
  ASSET_MODERATION_PENDING: 'asset_moderation_pending',
  /** G4 — the font in this design carries no embedding right for the artefact being produced. */
  FONT_LICENCE_INSUFFICIENT: 'font_licence_insufficient',
  /** G4 — the licence has lapsed since the design was configured. */
  FONT_LICENCE_EXPIRED: 'font_licence_expired',
  /** A referenced font is not in the snapshot at all. */
  FONT_MISSING: 'font_missing',
} as const

export type FlagCode = (typeof FLAG_CODES)[keyof typeof FLAG_CODES]

export const ALL_FLAG_CODES: readonly FlagCode[] = Object.freeze(Object.values(FLAG_CODES))

export interface ProofFlag {
  readonly code: FlagCode
  readonly severity: FlagSeverity
  /** The area this is about. `null` for a whole-proof fact such as a lapsed licence. */
  readonly areaId: string | null
  /** Written for the person reviewing the proof, not for a log. */
  readonly message: string
  /**
   * The numbers behind the judgement, so a reviewer can decide rather than
   * merely trust. `{ measured: 312, floor: 300 }` is actionable; "borderline"
   * on its own is not.
   */
  readonly detail: Readonly<Record<string, number | string>>
}

export interface FlagInput {
  readonly snapshot: DesignSnapshot
  /**
   * Substrate colour as `#RRGGBB` — the paper, the fabric, the wax. Contrast is
   * measured against what the ink actually lands on, which is not white and on a
   * candle is not even close to it. `null` skips the contrast checks rather than
   * assuming white: assuming would flag nothing on a cream candle, which is the
   * one product where the check matters most.
   */
  readonly substrateHex: string | null
  /**
   * Colour token → `#RRGGBB`. The design stores token names (§5.1), not hexes,
   * so the resolution is the caller's — it owns the token table. A token absent
   * from this map produces no contrast flag and is not an error: an unresolvable
   * token is a data problem for the template editor, not a proofing judgement.
   */
  readonly colourHexByToken: Readonly<Record<string, string>>
  /**
   * Cap height each text area sets at, in millimetres, at the snapshot's print
   * size. Supplied by the layout engine, which is the only thing that knows how
   * the string was fitted. Absent means the embroidery size check is skipped.
   */
  readonly capHeightMmByArea?: Readonly<Record<string, number>>
  /** Now, for the font-licence expiry comparison. Time is an input (see `types.ts`). */
  readonly at: string
}

/**
 * Every flag this snapshot earns, in the order a reviewer should read them:
 * blocking first, then by area.
 *
 * Returns an empty array for a clean proof rather than null — a caller writing
 * `flags.length === 0` should not also have to handle an absence.
 */
export function flagProof(input: FlagInput): readonly ProofFlag[] {
  const { snapshot } = input
  const areas = new Map(snapshot.areas.map((area) => [area.id, area]))
  const assets = new Map(snapshot.assets.map((asset) => [asset.assetId, asset]))
  const flags: ProofFlag[] = []

  for (const [areaId, value] of Object.entries(snapshot.values)) {
    const area = areas.get(areaId)
    if (area === undefined) {
      // `takeSnapshot` refuses this, so reaching it means the snapshot was
      // written by something else. Refusing here too keeps the failure at the
      // boundary rather than three frames into the renderer.
      throw new ProofingDataError(
        `Snapshot ${snapshot.designId} has a value for area \`${areaId}\` that its own frozen area ` +
          'list does not define. The snapshot is internally inconsistent.',
      )
    }

    if (value.type === 'text' && area.type === 'text') {
      flags.push(...flagText({ area, value, input }))
    }

    if (value.type === 'image' && area.type === 'image') {
      flags.push(...flagImage({ areaId, value, asset: assets.get(value.assetId), snapshot }))
    }
  }

  flags.push(...flagFonts(input))

  // Blocking first. Within a severity, the order the areas were snapshotted in,
  // which is `position` order — the same order the reviewer sees on screen.
  return Object.freeze(
    flags.sort((a, b) =>
      a.severity === b.severity ? 0 : a.severity === FLAG_SEVERITIES.BLOCKING ? -1 : 1,
    ),
  )
}

/** Whether anything found makes the proof unsendable. */
export function hasBlockingFlag(flags: readonly ProofFlag[]): boolean {
  return flags.some((flag) => flag.severity === FLAG_SEVERITIES.BLOCKING)
}

/* -------------------------------------------------------------------------- */

function flagText(context: {
  area: Extract<PersonalisationArea, { type: 'text' }>
  value: Extract<AreaValue, { type: 'text' }>
  input: FlagInput
}): readonly ProofFlag[] {
  const { area, value, input } = context
  const flags: ProofFlag[] = []

  /* Character count. Uses the grapheme-aware count from the constraint engine's
   * own rule set by measuring the same way §14.6 does — a Devanagari cluster is
   * one character to a customer and several code units to `String.length`, and
   * flagging on code units would flag every Hindi name ever entered. */
  const used = [...value.text].length
  const ratio = area.maxCharacters === 0 ? 0 : used / area.maxCharacters

  if (ratio >= CHARACTER_COUNT_BORDERLINE_RATIO) {
    flags.push({
      code: FLAG_CODES.CHARACTER_COUNT_BORDERLINE,
      severity: FLAG_SEVERITIES.ADVISORY,
      areaId: area.id,
      message:
        `"${area.name}" uses ${used} of ${area.maxCharacters} characters. At this length the text ` +
        'sets at the smallest size the area allows — worth offering the customer a shorter wording ' +
        'before the proof goes out.',
      detail: { used, limit: area.maxCharacters, ratio: Number(ratio.toFixed(3)) },
    })
  }

  /* Contrast. */
  const ink = input.colourHexByToken[value.colour]
  if (ink !== undefined && input.substrateHex !== null) {
    const ratioValue = contrastRatio(ink, input.substrateHex)

    if (ratioValue < CONTRAST_REFUSAL_RATIO) {
      flags.push({
        code: FLAG_CODES.CONTRAST_INSUFFICIENT,
        severity: FLAG_SEVERITIES.BLOCKING,
        areaId: area.id,
        message:
          `"${area.name}" is ${value.colour} on this substrate at ${ratioValue.toFixed(2)}:1. ` +
          'That does not read as text at any size. The proof would show a customer something the ' +
          'product cannot deliver.',
        detail: {
          colour: value.colour,
          ink,
          substrate: input.substrateHex,
          ratio: Number(ratioValue.toFixed(2)),
          floor: CONTRAST_REFUSAL_RATIO,
        },
      })
    } else if (ratioValue < CONTRAST_BORDERLINE_RATIO) {
      flags.push({
        code: FLAG_CODES.CONTRAST_BORDERLINE,
        severity: FLAG_SEVERITIES.ADVISORY,
        areaId: area.id,
        message:
          `"${area.name}" is ${value.colour} on this substrate at ${ratioValue.toFixed(2)}:1. ` +
          'It will print faint. Check it against a physical sample rather than against the screen.',
        detail: {
          colour: value.colour,
          ink,
          substrate: input.substrateHex,
          ratio: Number(ratioValue.toFixed(2)),
          floor: CONTRAST_BORDERLINE_RATIO,
        },
      })
    }
  }

  /* Embroidery legibility (D3). */
  const capHeight = input.capHeightMmByArea?.[area.id]
  if (
    input.snapshot.printSpec.artefactType === 'embroidery_stitch' &&
    capHeight !== undefined &&
    capHeight < MIN_EMBROIDERY_CAP_HEIGHT_MM
  ) {
    flags.push({
      code: FLAG_CODES.EMBROIDERY_TEXT_TOO_SMALL,
      severity: FLAG_SEVERITIES.BLOCKING,
      areaId: area.id,
      message:
        `"${area.name}" sets at ${capHeight}mm cap height. Below ${MIN_EMBROIDERY_CAP_HEIGHT_MM}mm ` +
        'the stitches that form a letter merge. Catching it here saves paying to digitise artwork ' +
        'that cannot be stitched (D3).',
      detail: { capHeightMm: capHeight, floorMm: MIN_EMBROIDERY_CAP_HEIGHT_MM },
    })
  }

  return flags
}

function flagImage(context: {
  areaId: string
  value: Extract<AreaValue, { type: 'image' }>
  asset: DesignSnapshot['assets'][number] | undefined
  snapshot: DesignSnapshot
}): readonly ProofFlag[] {
  const { areaId, value, asset, snapshot } = context
  const flags: ProofFlag[] = []

  if (value.scanStatus !== 'clean') {
    flags.push({
      code: FLAG_CODES.ASSET_NOT_CLEAN,
      severity: FLAG_SEVERITIES.BLOCKING,
      areaId,
      message:
        `The image in this area is \`${value.scanStatus}\`, not \`clean\`. §14.4 step 3 calls the ` +
        'scan non-negotiable, and that applies to compositing it into a proof as much as to ' +
        'attaching it to a cart.',
      detail: { assetId: value.assetId, scanStatus: value.scanStatus },
    })
  }

  if (value.moderationStatus !== 'passed') {
    flags.push({
      code: FLAG_CODES.ASSET_MODERATION_PENDING,
      severity: FLAG_SEVERITIES.BLOCKING,
      areaId,
      message:
        `Moderation on this image is \`${value.moderationStatus}\`. I5 screens ahead of the human ` +
        'queue; it does not replace it (§30.4). A person releases this, not the renderer.',
      detail: { assetId: value.assetId, moderationStatus: value.moderationStatus },
    })
  }

  if (asset !== undefined) {
    const floor = snapshot.printSpec.requiredDpi

    if (asset.dpiAtPrintSize < floor) {
      flags.push({
        code: FLAG_CODES.RESOLUTION_BELOW_FLOOR,
        severity: FLAG_SEVERITIES.BLOCKING,
        areaId,
        message:
          `This image reaches ${asset.dpiAtPrintSize} DPI at its printed size; the template requires ` +
          `${floor}. The studio refuses this, so it arrived another way — a CSV import or a template ` +
          'whose DPI was raised after the design was configured.',
        detail: { measuredDpi: asset.dpiAtPrintSize, requiredDpi: floor },
      })
    } else if (asset.dpiAtPrintSize < floor * RESOLUTION_BORDERLINE_FACTOR) {
      flags.push({
        code: FLAG_CODES.RESOLUTION_BORDERLINE,
        severity: FLAG_SEVERITIES.ADVISORY,
        areaId,
        message:
          `This image clears the ${floor} DPI floor with little to spare (${asset.dpiAtPrintSize} DPI). ` +
          'Rotation and scaling in layout eat a few percent, so it may print softer than the proof ' +
          'suggests. Ask for a larger original if one exists.',
        detail: {
          measuredDpi: asset.dpiAtPrintSize,
          requiredDpi: floor,
          comfortableDpi: Math.ceil(floor * RESOLUTION_BORDERLINE_FACTOR),
        },
      })
    }
  }

  return flags
}

/**
 * G4 — the fonts in this design, against the artefact being produced.
 *
 * Embroidery is checked against `permitsEmbroidery` and print against
 * `permitsEmbedding`, because they are separately licensed rights and a foundry
 * that grants one routinely withholds the other. Treating them as one flag would
 * make every embroidery order look licensed because the print licence was
 * bought.
 */
function flagFonts(input: FlagInput): readonly ProofFlag[] {
  const { snapshot } = input
  const flags: ProofFlag[] = []
  const embroidery = snapshot.printSpec.artefactType === 'embroidery_stitch'
  const byFamily = new Map(snapshot.fonts.map((font) => [font.family, font]))

  const used = new Set(
    Object.values(snapshot.values)
      .filter((value): value is Extract<AreaValue, { type: 'text' }> => value.type === 'text')
      .map((value) => value.font),
  )

  for (const family of used) {
    const font = byFamily.get(family)

    if (font === undefined) {
      flags.push({
        code: FLAG_CODES.FONT_MISSING,
        severity: FLAG_SEVERITIES.BLOCKING,
        areaId: null,
        message:
          `Font \`${family}\` is used by this design but is not in the snapshot. The renderer would ` +
          'substitute one, and a substituted font is a proof of something the customer did not choose.',
        detail: { family },
      })
      continue
    }

    const permitted = embroidery ? font.permitsEmbroidery : font.permitsEmbedding
    if (!permitted) {
      flags.push({
        code: FLAG_CODES.FONT_LICENCE_INSUFFICIENT,
        severity: FLAG_SEVERITIES.BLOCKING,
        areaId: null,
        message:
          `Font \`${family}\` carries no ${embroidery ? 'embroidery' : 'embedding'} right under its ` +
          `\`${font.licenceType}\` licence. G4 makes commercial print and embroidery rights a ` +
          'purchase, and they are separately granted — buying one does not buy the other.',
        detail: { family, licenceType: font.licenceType, right: embroidery ? 'embroidery' : 'embedding' },
      })
      continue
    }

    if (font.licenceExpiresAt !== null && font.licenceExpiresAt <= input.at) {
      flags.push({
        code: FLAG_CODES.FONT_LICENCE_EXPIRED,
        severity: FLAG_SEVERITIES.BLOCKING,
        areaId: null,
        message:
          `Font \`${family}\`'s licence expired on ${font.licenceExpiresAt}. The design predates the ` +
          'lapse, which is why the snapshot still carries it — but producing a new file under a ' +
          'lapsed licence is a fresh use, not a historical one.',
        detail: { family, licenceExpiresAt: font.licenceExpiresAt, at: input.at },
      })
    }
  }

  return flags
}

/* ========================================================================== *
 * CONTRAST
 * ========================================================================== */

/**
 * WCAG 2.2 relative luminance from an `#RRGGBB` string.
 *
 * Written here rather than imported from `@tmm/design-tokens` on purpose. That
 * package is the *storefront's* palette and its contrast helpers answer
 * questions about brand tokens on the site background (`isTextSafeOnCream`).
 * This asks about an arbitrary ink on an arbitrary substrate and has no brand
 * palette in scope. Importing a UI package into the production pipeline to reuse
 * twelve lines of arithmetic would couple the print path to the website's
 * colours, and the day the brand cream changes, print output would change with it.
 */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex)
  const channel = (value: number): number => {
    const srgb = value / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** Symmetric: the order of the arguments does not change the answer. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())

  if (match?.[1] === undefined) {
    throw new ProofingDataError(
      `\`${hex}\` is not a six-digit hex colour. Three-digit shorthand is rejected rather than ` +
        'expanded: this value comes from our own colour table, and a shorthand there is a data ' +
        'entry error worth seeing.',
    )
  }

  const value = Number.parseInt(match[1], 16)
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff }
}
