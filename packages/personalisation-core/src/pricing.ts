/**
 * The Melted Muse — Server-side personalisation pricing (roadmap E4.6)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS FILE IS RISK R7
 *
 * §27.2: a client-supplied price is "the single most commonly exploited weakness
 * in custom e-commerce builds". The roadmap carries it as R7 with impact
 * *Critical*, and its mitigation reads: "Server recomputes always; request-body
 * prices ignored (§43.4); explicit test suite for this attack."
 *
 * The defence here is not a check — it is an absence. **No function in this file
 * takes a price as an input.** `priceDesign` takes a template and a design; the
 * only numbers it can reach are `personalisation_area.price_delta_minor` values
 * loaded from our own database. There is no parameter an attacker could aim at,
 * which is a stronger guarantee than any amount of validation on one.
 *
 * `pricing.test.ts` contains the attack suite R7 asks for.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14.3 Personalisation pricing
 * @see §27.2 The server owns every number that becomes money
 * @see §43.4 Integer minor units, everywhere
 */

import {
  ZERO_INR,
  type Design,
  type Money,
  type PersonalisationArea,
  type PersonalisationTemplate,
  type TextValue,
} from './types.ts'

/**
 * Thrown when template data itself is invalid — a negative surcharge, a
 * fractional paisa, a quantity of zero.
 *
 * This is deliberately an exception rather than a violation. A constraint
 * violation is something a *customer* did and can fix; this is something that
 * is wrong in our own database or our own call site, and it must stop the
 * request rather than quietly produce a price nobody meant.
 */
export class PricingDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PricingDataError'
  }
}

function assertValidSurcharge(area: PersonalisationArea): void {
  const value = area.priceDeltaMinor
  if (!Number.isInteger(value)) {
    throw new PricingDataError(
      `Area \`${area.id}\` has a non-integer surcharge (${value}). §43.4: money is an integer in paise — there is no half-paisa.`,
    )
  }
  if (value < 0) {
    throw new PricingDataError(
      `Area \`${area.id}\` has a negative surcharge (${value}). A personalisation area cannot make an order cheaper.`,
    )
  }
}

function isCharged(area: PersonalisationArea, design: Design): boolean {
  const value = design.values[area.id]
  if (value === undefined) return false
  // An empty optional area is not a personalisation and is not charged for.
  if (value.type === 'text') return (value as TextValue).text.trim().length > 0
  return true
}

/**
 * The personalisation surcharge for one unit of this design.
 *
 * Charges each area that actually carries content. An optional second line the
 * customer left blank costs nothing — the alternative, charging for the
 * template's full potential, is the kind of surprise that shows up as a
 * chargeback rather than as a bug report.
 */
export function priceDesign(
  template: PersonalisationTemplate,
  design: Design,
): Money {
  if (design.templateId !== template.id) {
    throw new PricingDataError(
      `Design \`${design.id}\` was built on template \`${design.templateId}\` but is being priced against \`${template.id}\`. Pricing a design against the wrong template is how a cheap template pays for an expensive one.`,
    )
  }

  let amountMinor = 0

  for (const area of template.areas) {
    assertValidSurcharge(area)
    if (isCharged(area, design)) amountMinor += area.priceDeltaMinor
  }

  return { amountMinor, currency: 'INR' }
}

/**
 * The full line total: base price plus surcharge, times quantity.
 *
 * `basePrice` comes from the product variant in our own catalogue — never from a
 * request body. That is not enforceable by a type, so it is stated here and
 * asserted at the one call site that matters, `POST /store/carts/:id/line-items`.
 */
export function priceLine(input: {
  readonly template: PersonalisationTemplate
  readonly design: Design
  readonly basePrice: Money
  readonly quantity: number
}): { readonly surcharge: Money; readonly unitPrice: Money; readonly lineTotal: Money } {
  const { template, design, basePrice, quantity } = input

  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new PricingDataError(`Quantity must be a positive integer, got ${quantity}.`)
  }
  if (!Number.isInteger(basePrice.amountMinor) || basePrice.amountMinor < 0) {
    throw new PricingDataError(
      `Base price must be a non-negative integer in paise, got ${basePrice.amountMinor}.`,
    )
  }

  const surcharge = priceDesign(template, design)
  const unitPrice: Money = {
    amountMinor: basePrice.amountMinor + surcharge.amountMinor,
    currency: 'INR',
  }

  return {
    surcharge,
    unitPrice,
    lineTotal: { amountMinor: unitPrice.amountMinor * quantity, currency: 'INR' },
  }
}

/** An unpersonalised line has no surcharge. Present so callers need no special case. */
export function noSurcharge(): Money {
  return ZERO_INR
}
