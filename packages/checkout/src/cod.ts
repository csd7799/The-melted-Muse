/**
 * §18.2 / §20.1 / §11.2 — cash on delivery.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * COD IS NOT A PAYMENT METHOD. IT IS AN ORDER PROPERTY WITH RULES.
 *
 * §11.2 says exactly that, and the distinction is the reason this file is a
 * decision engine rather than a boolean on a form. A prepaid order asks "did the
 * money arrive"; a COD order asks "are we willing to ship goods to this address,
 * unpaid, and carry the cost if it comes back". §20.1 makes RTO a named business
 * risk, and the answer is a policy with four independent inputs:
 *
 *   1. **The goods.**    A personalised item cannot be resold. §11.2 disables COD
 *                        for it by default, and §6.6's microcopy already tells
 *                        the customer why: *"This one is made to order, so we ask
 *                        for payment upfront."*
 *   2. **The value.**    A ceiling, because the loss on an RTO is the goods plus
 *                        both legs of freight.
 *   3. **The pincode.**  Courier COD coverage, and §20.1's risk rules.
 *   4. **The customer.** §20.1's repeat-refuser list — the only input that
 *                        learns, and the reason RTO outcomes feed back into
 *                        `cod_risk_rule`.
 *
 * Every one of them is evaluated **server-side at checkout** (§18.2). The client
 * may show or hide the COD option as a courtesy; it is never believed.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The decision returns *every* reason it refused, not the first. An order that
 * is both too expensive and personalised should not turn into a support thread
 * where the customer removes the engraving and is refused again for the value.
 */

import {
  assertMinor,
  hasPersonalisedLine,
  type CartLine,
  type MinorUnits,
  CheckoutDataError,
} from './types.ts'

/**
 * Why COD was refused. Stable strings: they are the key the storefront looks
 * microcopy up by, and they are logged, so renaming one is a breaking change to
 * both the UI and the reporting.
 */
export const COD_REFUSALS = {
  /** §11.2 + §6.6 — a made-to-order item cannot be resold after an RTO. */
  PERSONALISED_ITEM: 'personalised_item',
  /** §20.1 — above the value ceiling. */
  ABOVE_VALUE_CEILING: 'above_value_ceiling',
  /** The courier does not carry COD to this pincode. */
  PINCODE_NOT_SERVICEABLE: 'pincode_not_serviceable',
  /** §20.1 — the pincode is on the risk blocklist. */
  PINCODE_BLOCKED: 'pincode_blocked',
  /** §20.1 — the repeat-refuser list. */
  CUSTOMER_BLOCKED: 'customer_blocked',
  /** The owner has COD switched off entirely. */
  COD_DISABLED: 'cod_disabled',
} as const

export type CodRefusal = (typeof COD_REFUSALS)[keyof typeof COD_REFUSALS]

/**
 * §20.1's policy, as data rather than as code.
 *
 * All of it is owner-configurable, because all of it changes with the season: a
 * ceiling that is right in June is wrong during Diwali, and a rule that needs a
 * deploy to change is a rule that stays wrong until someone has time.
 */
export type CodPolicy = {
  /** The master switch. `false` refuses everything with `cod_disabled`. */
  readonly enabled: boolean

  /** §20.1's value ceiling, inclusive. An order at exactly the ceiling is allowed. */
  readonly max_order_value_minor: MinorUnits

  /**
   * §11.2's default, made explicit so that turning it on is a recorded decision
   * rather than a forgotten condition. `true` means a personalised line no longer
   * refuses COD by itself — the other three inputs still apply.
   */
  readonly allow_on_personalised: boolean

  /**
   * §18.2's "optional partial advance". Above this value the customer pays an
   * advance online and the balance on delivery. `null` disables the mechanism.
   *
   * Must be at or below `max_order_value_minor` to mean anything — an advance
   * threshold above the ceiling can never be reached, and the constructor says so
   * rather than letting it sit there looking configured.
   */
  readonly advance_required_above_minor: MinorUnits | null

  /** The advance itself, in basis points of the order value. 2000 = 20%. */
  readonly advance_bps: number
}

/** What we know about where it is going. From `pincode_serviceability` and `cod_risk_rule`. */
export type CodDestination = {
  readonly pincode: string
  /** Courier COD coverage for this pincode. */
  readonly cod_serviceable: boolean
  /** §20.1's manual blocklist — the cold-start risk input. */
  readonly blocked: boolean
}

/**
 * The customer, as the risk rules see them.
 *
 * A hash, never an address or a phone number: this shape is logged with the
 * decision, and §19's redaction rules keep contact details out of anything
 * persisted for analysis. The hash is enough to answer "is this the person who
 * refused three parcels", which is the only question §20.1 asks.
 */
export type CodCustomer = {
  readonly identity_hash: string
  /** On §20.1's repeat-refuser list. */
  readonly blocked: boolean
}

export type CodDecision =
  | {
      readonly allowed: true
      /** Paid online before dispatch. Zero when no advance is required. */
      readonly advance_minor: MinorUnits
      /** Collected by the courier. `order_total - advance_minor`. */
      readonly on_delivery_minor: MinorUnits
    }
  | {
      readonly allowed: false
      /** Every reason, not the first. Ordered as evaluated, so it is stable. */
      readonly refusals: readonly CodRefusal[]
    }

/**
 * May this order be placed as COD, and if so, on what terms?
 *
 * `order_total_minor` is the grand total from `computeCartTotals` — the amount
 * the customer would otherwise pay online, including shipping and gift wrap.
 * Passing the items subtotal instead understates the ceiling by exactly the
 * freight we would lose on an RTO, which is the wrong direction to be wrong in.
 */
export function decideCod(input: {
  readonly lines: readonly CartLine[]
  readonly order_total_minor: MinorUnits
  readonly policy: CodPolicy
  readonly destination: CodDestination
  readonly customer: CodCustomer
}): CodDecision {
  const { lines, order_total_minor, policy, destination, customer } = input

  assertMinor(order_total_minor, 'Order total')
  if (order_total_minor < 0) {
    throw new CheckoutDataError('Order total is negative; COD cannot be decided for it.')
  }
  assertPolicy(policy)

  const refusals: CodRefusal[] = []

  if (!policy.enabled) {
    refusals.push(COD_REFUSALS.COD_DISABLED)
  }
  if (!policy.allow_on_personalised && hasPersonalisedLine(lines)) {
    refusals.push(COD_REFUSALS.PERSONALISED_ITEM)
  }
  if (order_total_minor > policy.max_order_value_minor) {
    refusals.push(COD_REFUSALS.ABOVE_VALUE_CEILING)
  }
  if (!destination.cod_serviceable) {
    refusals.push(COD_REFUSALS.PINCODE_NOT_SERVICEABLE)
  }
  if (destination.blocked) {
    refusals.push(COD_REFUSALS.PINCODE_BLOCKED)
  }
  if (customer.blocked) {
    refusals.push(COD_REFUSALS.CUSTOMER_BLOCKED)
  }

  if (refusals.length > 0) {
    return { allowed: false, refusals }
  }

  const advance_minor = advanceFor(order_total_minor, policy)
  return {
    allowed: true,
    advance_minor,
    on_delivery_minor: order_total_minor - advance_minor,
  }
}

/**
 * §18.2's partial advance.
 *
 * Rounded **up** to the paisa. The advance is the part we are certain of; giving
 * the rounding to the courier means an RTO costs us the half-paisa, and doing it
 * consistently means the two amounts always sum to the order total exactly.
 */
function advanceFor(order_total_minor: MinorUnits, policy: CodPolicy): MinorUnits {
  if (policy.advance_required_above_minor === null) return 0
  if (order_total_minor <= policy.advance_required_above_minor) return 0

  const advance = Math.ceil((order_total_minor * policy.advance_bps) / 10_000)

  // A rate of 10000 bps or a rounding at the boundary must never ask for more
  // than the order is worth — the customer would be paying an advance and then
  // a negative balance on delivery.
  return Math.min(advance, order_total_minor)
}

function assertPolicy(policy: CodPolicy): void {
  assertMinor(policy.max_order_value_minor, 'COD value ceiling')
  if (policy.max_order_value_minor < 0) {
    throw new CheckoutDataError(
      'COD value ceiling is negative. To switch COD off, set `enabled: false` — a ceiling of ' +
        'minus one refuses everything for a reason nobody reading the log would guess.',
    )
  }

  if (!Number.isInteger(policy.advance_bps) || policy.advance_bps < 0 || policy.advance_bps > 10_000) {
    throw new CheckoutDataError(
      `COD advance is ${policy.advance_bps} bps. It must be a whole number of basis points ` +
        'between 0 and 10000 (0–100%).',
    )
  }

  if (policy.advance_required_above_minor !== null) {
    assertMinor(policy.advance_required_above_minor, 'COD advance threshold')
    if (policy.advance_required_above_minor < 0) {
      throw new CheckoutDataError('COD advance threshold is negative.')
    }
    if (policy.advance_required_above_minor >= policy.max_order_value_minor) {
      throw new CheckoutDataError(
        `COD advance threshold (${policy.advance_required_above_minor}) is at or above the value ` +
          `ceiling (${policy.max_order_value_minor}). No order can ever reach it, so the advance ` +
          'is configured but unreachable. Set the threshold below the ceiling, or to null.',
      )
    }
    if (policy.advance_bps === 0) {
      throw new CheckoutDataError(
        'A COD advance threshold is set but the advance rate is 0 bps, so the advance would be ' +
          'zero rupees. Set a rate, or set the threshold to null.',
      )
    }
  }
}

/**
 * The cold-start policy §20.1 describes: *"begin with value ceiling +
 * serviceability + manual blocklist."*
 *
 * Exported as the documented starting point rather than buried in a seed script,
 * so the numbers the business launches with are reviewable in the same place as
 * the rules that read them. ₹5,000 ceiling, no partial advance, COD off for
 * personalised items per §11.2.
 */
export const LAUNCH_COD_POLICY: CodPolicy = Object.freeze({
  enabled: true,
  max_order_value_minor: 500_000,
  allow_on_personalised: false,
  advance_required_above_minor: null,
  advance_bps: 0,
})
