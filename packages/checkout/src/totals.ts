/**
 * §18.1 / §43.4 — what the cart adds up to.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * PRICES IN THIS SYSTEM ARE GST-INCLUSIVE, AND THAT IS A DECISION
 *
 * ₹1,299 on the product page is ₹1,299 at the payment screen. Indian retail
 * quotes the price the customer pays; a checkout that adds 18% at the last step
 * is the single most reliable way to lose an Indian cart, and §18.2's "no
 * surprises at checkout" is explicit about it.
 *
 * The consequence is that **tax is extracted, not added**. The taxable value and
 * the CGST/SGST/IGST split are back-computed from the inclusive line total by
 * `@tmm/tax-invoice`; nothing in this file adds a tax component, and the grand
 * total here is already the amount that goes to Razorpay.
 *
 * If that ever flips to tax-exclusive display, it is a change to this comment,
 * `@tmm/tax-invoice`'s extraction direction, and every price shown in the UI —
 * not something to be inferred from a total that suddenly disagrees.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The order of operations is the other thing that goes wrong, so it is fixed
 * here and stated once:
 *
 *     items → discount → shipping (decided on the DISCOUNTED value) → gift wrap
 *
 * Shipping is decided after the discount deliberately. A ₹500 free-shipping
 * threshold met only by a coupon the customer then removed is a threshold that
 * pays for shipping twice.
 */

import {
  ZERO_INR,
  assertMinor,
  type CartLine,
  type DiscountApplication,
  type GiftOptions,
  type Money,
  type MinorUnits,
  type ShippingPolicy,
  CheckoutDataError,
} from './types.ts'

/** One line, priced. `unit_total` is the variant plus its personalisation. */
export type LineTotal = {
  readonly line_id: string
  readonly quantity: number
  readonly unit_price_minor: MinorUnits
  readonly personalisation_minor: MinorUnits
  /** `unit_price + personalisation`, per unit. */
  readonly unit_total_minor: MinorUnits
  /** `unit_total × quantity`. GST-inclusive. */
  readonly line_total_minor: MinorUnits
}

export type CartTotals = {
  readonly lines: readonly LineTotal[]
  /** Sum of every line total, before any adjustment. */
  readonly items_minor: MinorUnits
  /** The part of `items_minor` that is personalisation surcharge (§34's attach-rate metric). */
  readonly personalisation_minor: MinorUnits
  readonly discount_minor: MinorUnits
  readonly shipping_minor: MinorUnits
  readonly gift_wrap_minor: MinorUnits
  /** What the customer pays. GST-inclusive; the amount handed to Razorpay. */
  readonly grand_total: Money
  /**
   * §18.1's free-shipping progress. `null` when there is no offer, or when
   * shipping is already free.
   */
  readonly free_shipping_remaining_minor: MinorUnits | null
}

/**
 * Add up a cart.
 *
 * **This function takes no price as an argument.** Every number it reads is on a
 * `CartLine` the server built from its own database (risk R7, §27.2) or on a
 * policy the owner configured. There is no parameter an attacker can aim at.
 */
export function computeCartTotals(input: {
  readonly lines: readonly CartLine[]
  readonly shipping: ShippingPolicy
  readonly gift: GiftOptions
  readonly discounts: readonly DiscountApplication[]
}): CartTotals {
  const { lines, shipping, gift, discounts } = input

  assertMinor(shipping.flat_rate_minor, 'Flat shipping rate')
  if (shipping.flat_rate_minor < 0) {
    throw new CheckoutDataError('Flat shipping rate is negative. Shipping cannot pay the customer.')
  }
  if (shipping.free_above_minor !== null) {
    assertMinor(shipping.free_above_minor, 'Free-shipping threshold')
    if (shipping.free_above_minor < 0) {
      throw new CheckoutDataError('Free-shipping threshold is negative.')
    }
  }

  const lineTotals = lines.map(priceLine)

  const items_minor = sum(lineTotals.map((line) => line.line_total_minor))
  const personalisation_minor = sum(
    lineTotals.map((line) => line.personalisation_minor * line.quantity),
  )

  let discount_minor = 0
  for (const discount of discounts) {
    assertMinor(discount.amount_minor, `Discount \`${discount.code}\``)
    if (discount.amount_minor < 0) {
      throw new CheckoutDataError(
        `Discount \`${discount.code}\` is negative (${discount.amount_minor}). A discount that ` +
          'increases the total is a surcharge wearing a coupon code.',
      )
    }
    discount_minor += discount.amount_minor
  }

  // Clamped rather than refused. A promotion stack worth more than the cart is a
  // legitimate configuration (two ₹200 coupons on a ₹300 order); what must never
  // happen is a negative total, which reaches Razorpay as a refund request.
  discount_minor = Math.min(discount_minor, items_minor)

  const discounted_items = items_minor - discount_minor

  const qualifiesFree =
    shipping.free_above_minor !== null && discounted_items >= shipping.free_above_minor

  // An empty cart is not a free-shipping win. Zero lines charges zero shipping;
  // the alternative bills a visitor who is not buying anything.
  const shipping_minor = lines.length === 0 || qualifiesFree ? 0 : shipping.flat_rate_minor

  const gift_wrap_minor = giftWrapCharge(gift)

  const grand_total: Money = {
    amountMinor: discounted_items + shipping_minor + gift_wrap_minor,
    currency: 'INR',
  }

  return {
    lines: lineTotals,
    items_minor,
    personalisation_minor,
    discount_minor,
    shipping_minor,
    gift_wrap_minor,
    grand_total,
    free_shipping_remaining_minor:
      shipping.free_above_minor === null || qualifiesFree || lines.length === 0
        ? null
        : shipping.free_above_minor - discounted_items,
  }
}

function priceLine(line: CartLine): LineTotal {
  if (!Number.isInteger(line.quantity) || line.quantity < 1) {
    throw new CheckoutDataError(
      `Line \`${line.line_id}\` has quantity ${line.quantity}. A cart line is at least one whole ` +
        'unit; a zero-quantity line is a removal that was never performed.',
    )
  }

  assertMinor(line.unit_price_minor, `Line \`${line.line_id}\` unit price`)
  assertMinor(line.personalisation_minor, `Line \`${line.line_id}\` personalisation surcharge`)

  if (line.unit_price_minor < 0) {
    throw new CheckoutDataError(`Line \`${line.line_id}\` has a negative unit price.`)
  }
  if (line.personalisation_minor < 0) {
    throw new CheckoutDataError(
      `Line \`${line.line_id}\` has a negative personalisation surcharge. ` +
        '`@tmm/personalisation-core` refuses to produce one; this line did not come from it.',
    )
  }
  if (line.personalisation_minor > 0 && line.design_id === null) {
    throw new CheckoutDataError(
      `Line \`${line.line_id}\` carries a personalisation surcharge with no design attached. ` +
        'That is a charge with nothing to produce against — G2, the cart↔design contract.',
    )
  }

  const unit_total_minor = line.unit_price_minor + line.personalisation_minor

  return {
    line_id: line.line_id,
    quantity: line.quantity,
    unit_price_minor: line.unit_price_minor,
    personalisation_minor: line.personalisation_minor,
    unit_total_minor,
    line_total_minor: unit_total_minor * line.quantity,
  }
}

function giftWrapCharge(gift: GiftOptions): MinorUnits {
  if (!gift.gift_wrap) return 0
  assertMinor(gift.gift_wrap_price_minor, 'Gift wrap price')
  if (gift.gift_wrap_price_minor < 0) {
    throw new CheckoutDataError('Gift wrap price is negative.')
  }
  return gift.gift_wrap_price_minor
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHERE THE PER-LINE SPLIT OF THESE ORDER-LEVEL AMOUNTS LIVES
 *
 * The discount, the shipping and the gift wrap are each charged once against the
 * whole cart, and each has to be split across the lines to be *taxed* — a
 * composite supply is taxed at the rate of its principal supply, per line, and
 * this cart may hold two rates.
 *
 * That split is `apportion`, and it lives in `@tmm/tax-invoice` rather than
 * here. It is not cart arithmetic: nothing on this page needs it, and the
 * property it guarantees — the parts sum exactly to the whole, always — exists
 * for the benefit of a statutory document. Putting it next to the invoice keeps
 * both packages zero-dependency, and keeps there being exactly one
 * implementation of a rounding rule that must never have two.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** A cart with nothing in it. Exported so the storefront's empty state is the same shape. */
export const EMPTY_TOTALS: CartTotals = Object.freeze({
  lines: Object.freeze([]),
  items_minor: 0,
  personalisation_minor: 0,
  discount_minor: 0,
  shipping_minor: 0,
  gift_wrap_minor: 0,
  grand_total: ZERO_INR,
  free_shipping_remaining_minor: null,
})
