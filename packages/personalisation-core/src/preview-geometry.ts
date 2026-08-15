/**
 * Where a personalisation area lands **on the product photograph** (§19, E4.5).
 *
 * > §19: "a live preview composited over a real product photograph — mobile
 * >  first, preview above, controls below, no pinch-to-position."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE GAP THIS FILE EXISTS TO CLOSE
 *
 * §28.2's `personalisation_template` carries the print specification —
 * `print_width_mm`, `print_height_mm`, `required_dpi` — and a `base_image_id`
 * for the photograph. `personalisation_area` carries each area's position **in
 * millimetres within the print**.
 *
 * Nothing in either says **where on the photograph the print appears**. Those
 * are two different coordinate systems: one is a physical object measured in
 * millimetres, the other is a picture of that object taken at some angle from
 * some distance. A candle's 60 × 40 mm label might occupy the middle third of
 * one photograph and the left quarter of another, and no arithmetic derives one
 * from the other — it is a fact about the shoot.
 *
 * So the template gains a **print-area placement**: where the printable
 * rectangle sits on its base photograph, as percentages of the image. Percentages
 * rather than pixels, because the same values then hold at every rendered size
 * and survive the photograph being re-exported at a different resolution — which
 * §7.3 makes likely, since the masters are archived separately and re-derived.
 *
 * This module is the composition of the two: area-within-print × print-within-
 * photograph → area-within-photograph.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY THIS IS ARITHMETIC IN A PURE PACKAGE RATHER THAN CSS IN A COMPONENT
 *
 * Because the same numbers are needed in three places that must agree: the
 * studio's live preview, the proof render (§14.5) that the customer approves,
 * and the print artefact (E5.3) that production makes. A customer who approves a
 * proof has approved a *position*, and §14.3 requires that what they approved
 * keeps rendering exactly as it did. Three implementations of "where does the
 * name go" is three chances for the printed one to differ from the approved one.
 *
 * NO PINCH-TO-POSITION, AND THAT IS WHY THIS IS A PURE FUNCTION OF THE TEMPLATE
 *
 * §19 rules out letting the customer drag or pinch the artwork, and the reason
 * is in §14.3: the template's areas are what the print spec guarantees can be
 * produced. A customer-chosen position is a position nobody verified against
 * bleed and safe margins, and it reaches the proofing queue as a change request
 * every time. The placement below therefore takes no customer input at all.
 *
 * @see packages/personalisation-core/src/print-geometry.ts — the physical half
 * @see apps/storefront/features/studio — the consumer
 */

/**
 * Where the printable rectangle sits on the base photograph.
 *
 * All four are percentages of the photograph's own dimensions, `0`–`100`.
 * Measured once when the template is set up — by eye, against the actual shot —
 * and verified by I6's physical sample gate before the template may publish.
 */
export interface PrintAreaPlacement {
  readonly leftPct: number
  readonly topPct: number
  readonly widthPct: number
  readonly heightPct: number
  /**
   * Rotation of the printable rectangle on the photograph, degrees clockwise.
   *
   * For a label photographed slightly off-square. It is **not** the area's own
   * rotation within the print (`personalisation_area.rotation_deg`) — that is a
   * design decision about the artwork, this is a fact about the camera. They
   * compose, and `previewBoxFor` adds them.
   */
  readonly rotationDeg: number
}

/** An area's position within the print, in millimetres. §28.2's columns. */
export interface AreaGeometryMm {
  readonly xMm: number
  readonly yMm: number
  readonly widthMm: number
  readonly heightMm: number
  readonly rotationDeg: number
}

/** The print's physical size. §14.3's specification. */
export interface PrintSizeMm {
  readonly printWidthMm: number
  readonly printHeightMm: number
}

/**
 * A box on the photograph, ready for CSS.
 *
 * Percentages, so a component writes `left: ${leftPct}%` and the preview is
 * correct at every viewport without measuring anything. That matters more than
 * it sounds: measuring would mean a layout effect, which means the text lands
 * one frame after the photograph — visible as a jump on the LCP element, which
 * §29.2 budgets and §5.3a forbids animating.
 */
export interface PreviewBox {
  readonly leftPct: number
  readonly topPct: number
  readonly widthPct: number
  readonly heightPct: number
  readonly rotationDeg: number
}

export class PreviewGeometryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PreviewGeometryError'
  }
}

/**
 * Compose the two coordinate systems.
 *
 * The area's millimetre box is expressed as a fraction of the print, and that
 * fraction is then applied inside the print's box on the photograph.
 *
 * ROTATION IS ADDED, NOT COMPOSED PROPERLY, AND THE APPROXIMATION IS DELIBERATE.
 * A correct composition would rotate the area's offset around the print's centre
 * as well as its own. At the angles this is for — a label a couple of degrees off
 * square in a photograph — the difference is sub-pixel, and the honest version
 * would need a transform matrix that the proof renderer and the print pipeline
 * would each have to reimplement identically. If a template ever needs a
 * placement beyond about 15°, this is the function to revisit rather than the
 * component that consumes it.
 */
export function previewBoxFor(input: {
  readonly area: AreaGeometryMm
  readonly print: PrintSizeMm
  readonly placement: PrintAreaPlacement
}): PreviewBox {
  const { area, print, placement } = input

  if (print.printWidthMm <= 0 || print.printHeightMm <= 0) {
    throw new PreviewGeometryError(
      `A print size of ${String(print.printWidthMm)}×${String(print.printHeightMm)}mm has no area, ` +
        'so no position within it can be expressed as a fraction. The template is misconfigured.',
    )
  }

  const fractionX = area.xMm / print.printWidthMm
  const fractionY = area.yMm / print.printHeightMm
  const fractionW = area.widthMm / print.printWidthMm
  const fractionH = area.heightMm / print.printHeightMm

  return {
    leftPct: placement.leftPct + fractionX * placement.widthPct,
    topPct: placement.topPct + fractionY * placement.heightPct,
    widthPct: fractionW * placement.widthPct,
    heightPct: fractionH * placement.heightPct,
    rotationDeg: placement.rotationDeg + area.rotationDeg,
  }
}

/**
 * Does the area actually fit inside the print?
 *
 * Checked at preview time as well as at template setup, because a template
 * edited after its sample was verified can put an area over the edge — and the
 * preview is where a person would see it. An area hanging off the print renders
 * as text sliding off the candle, which is at least honest; silently clamping it
 * would show the customer something that cannot be printed.
 */
export function areaWithinPrint(input: {
  readonly area: AreaGeometryMm
  readonly print: PrintSizeMm
}): boolean {
  const { area, print } = input

  return (
    area.xMm >= 0 &&
    area.yMm >= 0 &&
    area.widthMm > 0 &&
    area.heightMm > 0 &&
    area.xMm + area.widthMm <= print.printWidthMm &&
    area.yMm + area.heightMm <= print.printHeightMm
  )
}

/**
 * How much of a text area's height the lettering occupies.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE NUMBER, NOT A FONT-SIZE COLUMN, AND THE REASON IS §14.6's CHARACTER LIMIT
 *
 * The obvious design gives each area a font size in millimetres. It is wrong
 * here, because the area already carries `max_characters` — and those two
 * constraints contradict each other the moment a customer types a short name:
 * "Ravi" at a fixed 8mm leaves two thirds of a twelve-character area empty, and
 * the preview shows a label that looks unfinished next to the product photograph
 * that sold it.
 *
 * So the lettering is sized to the **area**, and the character limit is what
 * keeps it legible: an area sized for twelve characters at a printable size will
 * not produce four-point text, because it cannot be asked for more than twelve.
 * The limit and the size are one decision made once, at template setup, rather
 * than two that can disagree.
 *
 * 0.72 leaves room for descenders and for the Devanagari matra that §14.6's
 * charset admits — a `ि` above the line is clipped at anything much over 0.8,
 * and it is clipped in a way an English-reading reviewer does not notice.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const TEXT_HEIGHT_FRACTION = 0.72

/**
 * Font size for a text area, as a percentage of the area box's own height.
 *
 * Expressed as a percentage of the *box* rather than in pixels so a component
 * can hand it to a CSS container query unit (`cqh`) and never measure anything.
 * See `PreviewBox` for why measuring is the wrong tool here.
 *
 * The width is the other constraint and it is not this function's job: how many
 * characters fit across a box depends on the font, which is a browser fact. The
 * component lets the browser shrink text that overruns; this sets the ceiling.
 */
export function textHeightPct(): number {
  return TEXT_HEIGHT_FRACTION * 100
}
