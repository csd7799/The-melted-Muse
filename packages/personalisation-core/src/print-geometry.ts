/**
 * Print geometry — millimetres, DPI and pixels.
 *
 * §14.3 requires the template to carry "the print specification (physical size
 * in millimetres, required DPI, colour profile, safe margins, bleed)", and
 * §14.4 step 5 checks an upload's "resolution … compared against the required
 * print DPI at the physical print size".
 *
 * `ImageArea.minResolutionPx` is documented as "computed when the template is
 * created, stored, and checked here". **This file is the missing half of that
 * sentence** — the computation. It lived nowhere, which meant the number was
 * going to be typed in by hand on an admin form, and a hand-typed minimum
 * resolution is a number that is wrong on the one template nobody re-checked.
 *
 * Pure arithmetic with one subtlety, and the subtlety is the reason this is
 * tested rather than inlined: **every conversion rounds UP**. See `mmToPx`.
 */

/**
 * Thrown when the template's own geometry is wrong — a negative size, a DPI of
 * zero.
 *
 * A sibling of `PricingDataError` and drawn on the same line it draws: a
 * constraint violation is something a *customer* did and can fix; this is
 * something wrong in our database or our call site, and it must stop the
 * request rather than quietly produce a minimum resolution nobody meant.
 *
 * Named separately rather than reusing `PricingDataError` so that a geometry
 * fault does not arrive in the logs claiming to be a pricing one.
 */
export class PrintGeometryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PrintGeometryError'
  }
}

/** Millimetres per inch. Exact by definition since 1959, not an approximation. */
export const MM_PER_INCH = 25.4

/**
 * Physical size in millimetres at a stated DPI, in pixels.
 *
 * **Rounds up, always.** A 40mm area at 300 DPI needs 472.44 pixels. Rounding
 * to 472 accepts a file that is fractionally under the required density —
 * invisible on screen, and exactly the kind of "it printed slightly soft" that
 * §14.5 has staff flagging by hand afterwards. Rounding up costs the customer
 * nothing (they cannot supply a fractional pixel either) and makes the check
 * strict in the direction that protects the print.
 */
export function mmToPx(mm: number, dpi: number): number {
  if (!Number.isFinite(mm) || mm <= 0) {
    throw new PrintGeometryError(
      `A print dimension must be a positive number of millimetres; received ${mm}.`,
    )
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new PrintGeometryError(`Required DPI must be positive; received ${dpi}.`)
  }
  // `mm * dpi / 25.4`, not `(mm / 25.4) * dpi`. Algebraically identical, and
  // not identical in binary floating point: the first form divides once, at the
  // end, so an exact result stays exact. The second divides first and multiplies
  // an already-inexact quotient, which is how a whole number comes back as
  // 507.99999999999994 — see the note on `dpiAtPrintSize`, where that shape of
  // error was caught by a test rather than by a customer.
  return Math.ceil((mm * dpi) / MM_PER_INCH)
}

/** The inverse, for reporting: "your file is 900px, which is 76mm at 300 DPI". */
export function pxToMm(px: number, dpi: number): number {
  if (!Number.isFinite(px) || px < 0) {
    throw new PrintGeometryError(`A pixel dimension cannot be negative; received ${px}.`)
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new PrintGeometryError(`DPI must be positive; received ${dpi}.`)
  }
  return (px / dpi) * MM_PER_INCH
}

/**
 * The effective DPI a file achieves when printed at a given physical size.
 *
 * §28.2 stores this on `design_asset` as `dpi_at_print_size`, and it is the
 * number a staff member actually needs during proofing: "1200px across 60mm" is
 * arithmetic, "508 DPI" is a judgement. Floored, because a file that lands at
 * 299.7 DPI has not met a 300 DPI requirement.
 *
 * ONE DIVISION, AT THE END. The obvious spelling — `px / (mm / MM_PER_INCH)` —
 * divides twice, and the intermediate quotient is inexact in binary floating
 * point. 1200px across 60mm is exactly 508 DPI; spelled that way it evaluates to
 * 507.99999999999994 and the floor reports **507**. A file that precisely meets
 * a 508 DPI requirement would be rejected, and the failure would be a single
 * digit in a proofing screen that nobody would ever think to distrust.
 */
export function dpiAtPrintSize(px: number, mm: number): number {
  if (!Number.isFinite(px) || px <= 0) {
    throw new PrintGeometryError(`A pixel dimension must be positive; received ${px}.`)
  }
  if (!Number.isFinite(mm) || mm <= 0) {
    throw new PrintGeometryError(`A print dimension must be positive; received ${mm}.`)
  }
  return Math.floor((px * MM_PER_INCH) / mm)
}

/**
 * The `minResolutionPx` for an image area, from its physical size and the
 * template's required DPI.
 *
 * Computed once when the area is created and **stored**, rather than derived on
 * every validation. That is deliberate and it is §14.3's immutability rule
 * reaching backwards: if the template's `required_dpi` is later raised, designs
 * already validated against the old figure must not retroactively become
 * invalid. A stored minimum is a record of what was actually asked of the
 * customer at the time.
 */
export function minResolutionForArea(input: {
  readonly widthMm: number
  readonly heightMm: number
  readonly requiredDpi: number
}): { readonly width: number; readonly height: number } {
  return {
    width: mmToPx(input.widthMm, input.requiredDpi),
    height: mmToPx(input.heightMm, input.requiredDpi),
  }
}

/**
 * Does this area fit inside the template's print area, including bleed?
 *
 * §14.3 lists bleed and safe margins on the template, and G4/§E5.4 make them
 * production-critical. An area that overruns the sheet is a template defect that
 * is invisible until the first print file is generated — by which point a
 * customer has approved a proof of something that cannot be produced.
 *
 * Bleed extends the sheet outward, so it is *added* to the printable extent: an
 * area may legitimately run into the bleed (that is what bleed is for), but not
 * past it.
 */
export function areaFitsTemplate(input: {
  readonly area: {
    readonly xMm: number
    readonly yMm: number
    readonly widthMm: number
    readonly heightMm: number
  }
  readonly template: {
    readonly printWidthMm: number
    readonly printHeightMm: number
    readonly bleedMm: number
  }
}): boolean {
  const { area, template } = input

  if (area.xMm < -template.bleedMm || area.yMm < -template.bleedMm) return false

  return (
    area.xMm + area.widthMm <= template.printWidthMm + template.bleedMm &&
    area.yMm + area.heightMm <= template.printHeightMm + template.bleedMm
  )
}
