/**
 * The Melted Muse — The packing slip (§36.1, §36.4, roadmap E8)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE RULE THAT MAKES THIS A DOMAIN FILE RATHER THAN A TEMPLATE
 *
 * §8.1 and §12.2 give an order a **hide-invoice flag**: a gift bought by one
 * person and delivered to another must not arrive with the price in the box.
 *
 * That is a single boolean, and every failure of it is identical — somebody
 * added a `₹` column to a print template. It cannot be caught by review of the
 * template, because the template looks fine; it can only be caught by a test
 * that asserts no money appears in the document when the flag is set. So the
 * document is built here, as data, with the money **absent rather than hidden**:
 * `lines[].unitPriceMinor` is not `null` when the flag is set, it does not
 * exist, and `packing-slip.test.ts` walks the whole structure looking for a
 * number that should not be there.
 *
 * A renderer cannot print a field that is not in the object it was given.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §19 DATA MINIMISATION APPLIES TO PAPER TOO
 *
 * The slip carries no email address and no telephone number. Neither is needed
 * to pack a box, both end up in a bin behind a warehouse, and §19's rule is that
 * personal data is not persisted to a surface that does not need it — a printed
 * page being the most durable surface there is.
 *
 * @see Website Planning Document v6.0 §8.1, §12.2, §19, §36.1, §36.4
 */

import { OperationsDataError, REFERENCED_STATES as S, type IsoInstant } from './types.ts'

/* ========================================================================== *
 * INPUT
 * ========================================================================== */

export interface PackingSlipLineInput {
  readonly lineId: string
  readonly productTitle: string
  /** e.g. "Large / Amber". Absent for a single-variant product. */
  readonly variantTitle?: string
  readonly quantity: number
  readonly unitPriceMinor: number

  /**
   * The design on this line, if any.
   *
   * The packer's job on a personalised line is to check that the item in their
   * hand is the item on the slip, so the reference has to be the one printed on
   * the artefact — not the design id, which appears nowhere physical.
   */
  readonly personalisation?: {
    readonly designId: string
    /** A short human-readable summary, e.g. "Name: Aarav · Font: Serif". */
    readonly summary: string
    /** True once the customer approved this exact artwork (§43.3's evidence). */
    readonly proofApproved: boolean
  }

  /** §16 — a digitised embroidery run has its own handling note on the floor. */
  readonly handlingNote?: string
}

export interface PackingSlipInput {
  readonly orderId: string
  readonly displayId: string
  readonly placedAt: IsoInstant
  readonly state: string

  /** §8.1 / §12.2. When true, no money appears anywhere in the output. */
  readonly hideInvoice: boolean

  /** §12.2's gift wrap upgrade. The packer needs to know before they seal it. */
  readonly giftWrap: boolean

  /**
   * The gift message, if one was written.
   *
   * Carried so the packer can transcribe or insert the card — and marked in the
   * output as belonging on the card, not on the slip. §19 lists gift-note
   * contents among the things that must never reach a diagnostic surface, so a
   * caller logging this object wholesale is a bug; the field is deliberately
   * nested under `giftCard` rather than sitting beside the line items so that
   * "print the slip" and "print the card" are two different reads.
   */
  readonly giftMessage?: string

  readonly lines: readonly PackingSlipLineInput[]

  /** The recipient's name, for the box. No contact details — see the header. */
  readonly recipientName: string

  /** Shipping address lines, as they should be read by a person checking a parcel. */
  readonly addressLines: readonly string[]

  readonly shippingMinor: number
  readonly grandTotalMinor: number
  readonly currency: string
}

/* ========================================================================== *
 * OUTPUT
 * ========================================================================== */

/**
 * A line as it appears on the slip.
 *
 * The money fields are optional **in the type**, which is what makes the
 * hide-invoice rule checkable by the compiler as well as by a test: a renderer
 * that prints `line.unitPriceMinor` unconditionally does not compile.
 */
export interface PackingSlipLine {
  readonly lineId: string
  readonly description: string
  readonly quantity: number
  readonly unitPriceMinor?: number
  readonly lineTotalMinor?: number
  readonly personalisation?: {
    readonly designId: string
    readonly summary: string
    readonly proofApproved: boolean
  }
  readonly handlingNote?: string
}

export interface PackingSlip {
  readonly orderId: string
  readonly displayId: string
  readonly placedAt: IsoInstant
  readonly recipientName: string
  readonly addressLines: readonly string[]
  readonly lines: readonly PackingSlipLine[]

  /** Absent entirely when the invoice is hidden. */
  readonly totals?: {
    readonly currency: string
    readonly shippingMinor: number
    readonly grandTotalMinor: number
  }

  /** Present only when a message was written. Belongs on the card, not the slip. */
  readonly giftCard?: { readonly message: string }

  readonly giftWrap: boolean

  /**
   * Things the packer must check before sealing the box, in the order they
   * should be checked. Generated rather than typed into a template, so a new
   * rule reaches every printer at once.
   */
  readonly checklist: readonly string[]

  /**
   * True when the invoice was suppressed.
   *
   * On the document itself, so the slip can say "prices withheld — this is a
   * gift" rather than looking like a slip that lost its price column. A packer
   * who cannot tell those apart will go and find the price.
   */
  readonly invoiceHidden: boolean
}

/* ========================================================================== *
 * BUILDING IT
 * ========================================================================== */

/**
 * States from which a packing slip is a real document.
 *
 * Earlier than `in_production` it is a document about an item that does not
 * exist and, for a personalised line, may still change — §43.3 locks the design
 * at `in_production` and not before. Printing one earlier is how a box gets
 * packed against superseded artwork.
 */
const PACKABLE_STATES: readonly string[] = Object.freeze([
  S.IN_PRODUCTION,
  S.READY_TO_PACK,
  S.PACKED,
  S.SHIPPED,
  S.DELIVERED,
])

export function buildPackingSlip(input: PackingSlipInput): PackingSlip {
  if (!PACKABLE_STATES.includes(input.state)) {
    throw new OperationsDataError(
      `Order \`${input.displayId}\` is in \`${input.state}\`; a packing slip is only a real document from ` +
        `${PACKABLE_STATES.join(', ')}. Before \`in_production\` the design is still mutable (§43.3), so a slip ` +
        'printed now can describe artwork the customer has since changed.',
    )
  }

  if (input.lines.length === 0) {
    throw new OperationsDataError(
      `Order \`${input.displayId}\` has no lines. An empty packing slip is a box nobody can check.`,
    )
  }

  const lines: PackingSlipLine[] = input.lines.map((line) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new OperationsDataError(
        `Line \`${line.lineId}\` has quantity ${String(line.quantity)}; expected a positive integer.`,
      )
    }

    return {
      lineId: line.lineId,
      description:
        line.variantTitle === undefined
          ? line.productTitle
          : `${line.productTitle} — ${line.variantTitle}`,
      quantity: line.quantity,
      // The hide-invoice rule, applied once, here. Not `null`, not zero: absent.
      ...(input.hideInvoice
        ? {}
        : {
            unitPriceMinor: line.unitPriceMinor,
            lineTotalMinor: line.unitPriceMinor * line.quantity,
          }),
      ...(line.personalisation === undefined ? {} : { personalisation: line.personalisation }),
      ...(line.handlingNote === undefined ? {} : { handlingNote: line.handlingNote }),
    }
  })

  return Object.freeze({
    orderId: input.orderId,
    displayId: input.displayId,
    placedAt: input.placedAt,
    recipientName: input.recipientName,
    addressLines: Object.freeze([...input.addressLines]),
    lines: Object.freeze(lines),
    ...(input.hideInvoice
      ? {}
      : {
          totals: {
            currency: input.currency,
            shippingMinor: input.shippingMinor,
            grandTotalMinor: input.grandTotalMinor,
          },
        }),
    ...(input.giftMessage === undefined ? {} : { giftCard: { message: input.giftMessage } }),
    giftWrap: input.giftWrap,
    checklist: buildChecklist(input),
    invoiceHidden: input.hideInvoice,
  })
}

/**
 * The §36.4 packing checks, derived from what is actually in the box.
 *
 * Ordered by cost of getting it wrong: artwork first (a wrong personalised item
 * is a remake and a disappointed recipient), then the things that can be fixed
 * by opening the box again.
 */
function buildChecklist(input: PackingSlipInput): readonly string[] {
  const checks: string[] = []

  const personalised = input.lines.filter((line) => line.personalisation !== undefined)

  if (personalised.length > 0) {
    checks.push(
      `Check the artwork on ${String(personalised.length)} personalised item${personalised.length === 1 ? '' : 's'} against the summary on this slip.`,
    )

    const unapproved = personalised.filter(
      (line) => line.personalisation?.proofApproved !== true,
    )
    if (unapproved.length > 0) {
      // Reachable only if the projection was assembled from stale data, because
      // §43.3's guard makes `in_production` unreachable without `proof_approved`
      // for a personalised order. It is on the checklist anyway: the guard
      // protects the database, and this protects the box.
      checks.push(
        `STOP — ${String(unapproved.length)} personalised line${unapproved.length === 1 ? ' has' : 's have'} no recorded proof approval. Do not pack; raise it.`,
      )
    }
  }

  if (input.giftWrap) checks.push('Gift wrap this order (§12.2 upgrade purchased).')
  if (input.giftMessage !== undefined) {
    checks.push('Write the gift card and enclose it. The message is on the card sheet, not on this slip.')
  }
  if (input.hideInvoice) {
    checks.push('This is a gift: no invoice, no price and no delivery note showing value goes in the box (§8.1).')
  }

  const handling = input.lines.filter((line) => line.handlingNote !== undefined)
  for (const line of handling) {
    checks.push(`${line.productTitle}: ${String(line.handlingNote)}`)
  }

  return Object.freeze(checks)
}
