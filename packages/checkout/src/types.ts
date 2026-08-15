/**
 * `@tmm/checkout` — the shared vocabulary of the purchase path.
 *
 * Roadmap **E7**. Everything here is data, not behaviour: the shapes that cart
 * totalling, COD eligibility, reservation TTL and payment recovery all agree on.
 *
 * As in `@tmm/catalogue`, these projections are deliberately **not** the
 * database rows. They are the minimum each decision needs, which is what keeps
 * this package pure — a rule that takes a Medusa `Cart` entity is a rule that
 * cannot be unit-tested without a database, and §32 asks for the opposite.
 *
 * @see §18.1 Cart  ·  §18.2 Checkout  ·  §20.1 COD and RTO  ·  §43.4 Money
 */

/* ── Money ────────────────────────────────────────────────────────────────── */

/**
 * Integer paise. §43.4, restated because it is violated constantly: money is an
 * integer in minor units with an explicit currency, at every layer, including
 * analytics payloads. ₹1,299 is `129_900`.
 */
export type MinorUnits = number

/** Integer minor units with an explicit currency. No floating point, anywhere. */
export type Money = {
  readonly amountMinor: MinorUnits
  readonly currency: 'INR'
}

export const ZERO_INR: Money = Object.freeze({ amountMinor: 0, currency: 'INR' })

/** `YYYY-MM-DD`. Dates in this package are calendar dates, never instants. */
export type IsoDate = string

/**
 * Thrown when *our own* data or call site is wrong — a fractional paisa, a
 * negative quantity, a threshold below zero.
 *
 * Deliberately an exception rather than a refusal. A refusal is something a
 * customer did and can fix ("COD is not available for this pincode"); this is
 * something wrong in our database or our code, and it must stop the request
 * rather than quietly produce a number nobody meant.
 */
export class CheckoutDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CheckoutDataError'
  }
}

export function assertMinor(value: number, what: string): void {
  if (!Number.isInteger(value)) {
    throw new CheckoutDataError(
      `${what} is ${value}, which is not an integer. §43.4: money is an integer in paise — ` +
        'there is no half-paisa, and a float here becomes a rounding difference on an invoice.',
    )
  }
  if (!Number.isSafeInteger(value)) {
    throw new CheckoutDataError(`${what} is ${value}, beyond the safe integer range.`)
  }
}

/* ── Payment methods ──────────────────────────────────────────────────────── */

/**
 * §26.4's method set, exactly.
 *
 * **`cod` is in this union and that is a modelling compromise worth naming.**
 * §11.2 is emphatic that COD "is not a payment method here; it is an order
 * property with rules" — and the *rules* in `cod.ts` treat it that way. But the
 * checkout request body has one field for how the customer intends to pay, the
 * OpenAPI contract already publishes `cod` as one of its values, and inventing a
 * second parallel boolean would let the two disagree. So the wire carries one
 * enum, and the distinction §11.2 cares about is preserved where it matters:
 * COD does not open a Razorpay session, and it is the only value that has to
 * survive `decideCod` before an order may be created.
 */
export const PAYMENT_METHODS = {
  UPI: 'upi',
  CARD: 'card',
  NETBANKING: 'netbanking',
  WALLET: 'wallet',
  EMI: 'emi',
  COD: 'cod',
} as const

export type PaymentMethod = (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS]

export const ALL_PAYMENT_METHODS: readonly PaymentMethod[] = Object.freeze(
  Object.values(PAYMENT_METHODS),
)

/** Everything that settles through Razorpay before the goods move. */
export const PREPAID_METHODS: readonly PaymentMethod[] = Object.freeze(
  ALL_PAYMENT_METHODS.filter((method) => method !== PAYMENT_METHODS.COD),
)

export function isPrepaid(method: PaymentMethod): boolean {
  return method !== PAYMENT_METHODS.COD
}

/* ── The cart ─────────────────────────────────────────────────────────────── */

/**
 * One cart line, as totalling needs it.
 *
 * **Every money field on this type is server-computed** (§27.2, risk R7). The
 * line arrives from our own database, priced by `@tmm/personalisation-core` and
 * the engine's price list; nothing here is ever populated from a request body.
 * `totals.ts` takes no price parameter at all, which is a stronger guarantee
 * than validating one.
 */
export type CartLine = {
  readonly line_id: string
  readonly variant_id: string
  readonly quantity: number

  /** The variant's own price, per unit. Excludes personalisation. */
  readonly unit_price_minor: MinorUnits

  /**
   * The personalisation surcharge, **per unit**, from `priceDesign`.
   *
   * Per unit rather than per line so that changing the quantity of a
   * personalised line does not need the design re-priced. Two engraved candles
   * cost twice one engraved candle.
   */
  readonly personalisation_minor: MinorUnits

  /**
   * The attached design, if any. Its presence — not a separate boolean — is what
   * makes a line personalised, because a boolean and a design id can disagree
   * and the design id is the one that has to be true for production.
   */
  readonly design_id: string | null

  /** §30.4 — required on every sellable line; the invoice cannot be issued without it. */
  readonly hsn_code: string

  /**
   * GST rate in **basis points** (5% = `500`, 18% = `1800`).
   *
   * Basis points rather than a percentage float for the same reason money is
   * paise: 0.05 is not representable, and a tax line that is off by a paisa is a
   * statutory problem rather than a rounding curiosity. See `@tmm/tax-invoice`.
   */
  readonly gst_rate_bps: number
}

/** Whether a line carries personalisation. The single definition, used everywhere. */
export function isPersonalised(line: CartLine): boolean {
  return line.design_id !== null
}

/** Whether any line in the cart carries personalisation (§11.2's COD input). */
export function hasPersonalisedLine(lines: readonly CartLine[]): boolean {
  return lines.some(isPersonalised)
}

/* ── The things that adjust a cart ────────────────────────────────────────── */

/**
 * The shipping policy, as data.
 *
 * §18.1 asks the cart to show "free-shipping progress", which needs a threshold;
 * a threshold hard-coded in a component is a threshold the owner cannot change
 * without a deploy. Passed in, so it can come from configuration.
 */
export type ShippingPolicy = {
  readonly flat_rate_minor: MinorUnits
  /** Order value at or above which shipping is free. `null` disables the offer. */
  readonly free_above_minor: MinorUnits | null
}

/**
 * §8.1 / §12.2 — the gift options.
 *
 * `hide_invoice` is here rather than in the shipping payload because it is
 * bought at the same moment and refused for the same reason: the parcel is a
 * gift, so the price must not travel with it.
 */
export type GiftOptions = {
  readonly gift_wrap: boolean
  readonly gift_wrap_price_minor: MinorUnits
  readonly gift_note: string | null
  readonly hide_invoice: boolean
}

export const NO_GIFT_OPTIONS: GiftOptions = Object.freeze({
  gift_wrap: false,
  gift_wrap_price_minor: 0,
  gift_note: null,
  hide_invoice: false,
})

/**
 * A discount, already decided by the engine's promotion module.
 *
 * Deliberately an amount and not a rule. Working out *whether* a promotion
 * applies is the engine's job (§5.1: `discount` → `promotion`, do not rebuild);
 * this package's job is to place the resulting money in the right order relative
 * to shipping and tax, which is where totals actually go wrong.
 */
export type DiscountApplication = {
  readonly code: string
  readonly amount_minor: MinorUnits
}
