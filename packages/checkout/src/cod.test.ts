/**
 * §18.2 / §20.1 / §11.2 — COD eligibility.
 *
 * The test that matters most is the first one in the second block: **a
 * personalised line refuses COD**. §11.2 makes it the default and §6.6 already
 * writes the microcopy for it. It is the single rule whose accidental removal
 * costs real money — an RTO on a mug with somebody else's child's name on it is
 * a total loss, not a restock.
 *
 * The second is that refusals accumulate. An order refused for value *and* for a
 * blocked pincode must say both, or the customer removes ₹2,000 of goods and is
 * refused again for a reason nobody mentioned.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  COD_REFUSALS,
  LAUNCH_COD_POLICY,
  decideCod,
  type CodCustomer,
  type CodDestination,
  type CodPolicy,
} from './cod.ts'
import { CheckoutDataError, type CartLine } from './types.ts'

const OPEN_DESTINATION: CodDestination = {
  pincode: '560001',
  cod_serviceable: true,
  blocked: false,
}

const CLEAN_CUSTOMER: CodCustomer = { identity_hash: 'sha256:abc', blocked: false }

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    line_id: 'li_1',
    variant_id: 'var_candle',
    quantity: 1,
    unit_price_minor: 129_900,
    personalisation_minor: 0,
    design_id: null,
    hsn_code: '3406',
    gst_rate_bps: 1200,
    ...overrides,
  }
}

function decide(input: {
  lines?: readonly CartLine[]
  total?: number
  policy?: CodPolicy
  destination?: CodDestination
  customer?: CodCustomer
}) {
  return decideCod({
    lines: input.lines ?? [line()],
    order_total_minor: input.total ?? 129_900,
    policy: input.policy ?? LAUNCH_COD_POLICY,
    destination: input.destination ?? OPEN_DESTINATION,
    customer: input.customer ?? CLEAN_CUSTOMER,
  })
}

describe('the ordinary case', () => {
  it('allows COD on a plain order to a serviceable pincode', () => {
    const decision = decide({})
    assert.equal(decision.allowed, true)
    assert.equal(decision.allowed && decision.advance_minor, 0)
    assert.equal(decision.allowed && decision.on_delivery_minor, 129_900)
  })
})

describe('§11.2 — a personalised line refuses COD, and this is the rule that matters', () => {
  it('refuses when any line carries a design', () => {
    const decision = decide({
      lines: [line({ line_id: 'a' }), line({ line_id: 'b', design_id: 'des_1' })],
    })

    assert.equal(decision.allowed, false)
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.PERSONALISED_ITEM))
  })

  it('is a default, not a law — the owner can switch it on', () => {
    const decision = decide({
      lines: [line({ design_id: 'des_1' })],
      policy: { ...LAUNCH_COD_POLICY, allow_on_personalised: true },
    })
    assert.equal(decision.allowed, true)
  })

  it('ships that default switched OFF (§11.2, §6.6)', () => {
    assert.equal(LAUNCH_COD_POLICY.allow_on_personalised, false)
  })
})

describe('§20.1 — the value ceiling', () => {
  it('allows an order at exactly the ceiling', () => {
    const decision = decide({ total: LAUNCH_COD_POLICY.max_order_value_minor })
    assert.equal(decision.allowed, true)
  })

  it('refuses one paisa above it', () => {
    const decision = decide({ total: LAUNCH_COD_POLICY.max_order_value_minor + 1 })
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.ABOVE_VALUE_CEILING))
  })
})

describe('§20.1 — destination and customer', () => {
  it('refuses a pincode the courier does not carry COD to', () => {
    const decision = decide({
      destination: { ...OPEN_DESTINATION, cod_serviceable: false },
    })
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.PINCODE_NOT_SERVICEABLE))
  })

  it('refuses a blocklisted pincode separately from an unserviceable one', () => {
    const decision = decide({ destination: { ...OPEN_DESTINATION, blocked: true } })
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.PINCODE_BLOCKED))
    assert.ok(!decision.allowed && !decision.refusals.includes(COD_REFUSALS.PINCODE_NOT_SERVICEABLE))
  })

  it('refuses the repeat-refuser list', () => {
    const decision = decide({ customer: { identity_hash: 'sha256:abc', blocked: true } })
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.CUSTOMER_BLOCKED))
  })

  it('refuses everything when COD is switched off entirely', () => {
    const decision = decide({ policy: { ...LAUNCH_COD_POLICY, enabled: false } })
    assert.ok(!decision.allowed && decision.refusals.includes(COD_REFUSALS.COD_DISABLED))
  })
})

describe('every reason, not the first', () => {
  it('reports all four when all four apply', () => {
    const decision = decide({
      lines: [line({ design_id: 'des_1' })],
      total: 900_000,
      destination: { pincode: '999999', cod_serviceable: false, blocked: true },
      customer: { identity_hash: 'sha256:abc', blocked: true },
    })

    assert.equal(decision.allowed, false)
    assert.deepEqual(
      decision.allowed ? [] : [...decision.refusals],
      [
        COD_REFUSALS.PERSONALISED_ITEM,
        COD_REFUSALS.ABOVE_VALUE_CEILING,
        COD_REFUSALS.PINCODE_NOT_SERVICEABLE,
        COD_REFUSALS.PINCODE_BLOCKED,
        COD_REFUSALS.CUSTOMER_BLOCKED,
      ],
    )
  })
})

describe('§18.2 — the optional partial advance', () => {
  const WITH_ADVANCE: CodPolicy = {
    enabled: true,
    max_order_value_minor: 1_000_000,
    allow_on_personalised: false,
    advance_required_above_minor: 300_000,
    advance_bps: 2_000,
  }

  it('asks for nothing at or below the threshold', () => {
    const decision = decide({ total: 300_000, policy: WITH_ADVANCE })
    assert.equal(decision.allowed && decision.advance_minor, 0)
  })

  it('takes 20% above it, and the two parts sum to the order exactly', () => {
    const decision = decide({ total: 500_000, policy: WITH_ADVANCE })
    assert.ok(decision.allowed)
    if (!decision.allowed) return
    assert.equal(decision.advance_minor, 100_000)
    assert.equal(decision.advance_minor + decision.on_delivery_minor, 500_000)
  })

  it('rounds the advance up, and still sums exactly', () => {
    // 20% of 300_001 is 60_000.2 — the fifth of a paisa goes to the advance.
    const decision = decide({ total: 300_001, policy: WITH_ADVANCE })
    assert.ok(decision.allowed)
    if (!decision.allowed) return
    assert.equal(decision.advance_minor, 60_001)
    assert.equal(decision.advance_minor + decision.on_delivery_minor, 300_001)
  })

  it('never asks for more than the order is worth', () => {
    const decision = decide({
      total: 400_000,
      policy: { ...WITH_ADVANCE, advance_bps: 10_000 },
    })
    assert.ok(decision.allowed)
    if (!decision.allowed) return
    assert.equal(decision.advance_minor, 400_000)
    assert.equal(decision.on_delivery_minor, 0)
  })
})

describe('a misconfigured policy stops the request rather than quietly misbehaving', () => {
  it('refuses an advance threshold at or above the ceiling — it can never be reached', () => {
    assert.throws(
      () =>
        decide({
          policy: {
            ...LAUNCH_COD_POLICY,
            advance_required_above_minor: LAUNCH_COD_POLICY.max_order_value_minor,
            advance_bps: 2_000,
          },
        }),
      CheckoutDataError,
    )
  })

  it('refuses a threshold with a zero rate — an advance of nothing', () => {
    assert.throws(
      () =>
        decide({
          policy: { ...LAUNCH_COD_POLICY, advance_required_above_minor: 100_000, advance_bps: 0 },
        }),
      CheckoutDataError,
    )
  })

  it('refuses a rate outside 0–100%', () => {
    assert.throws(
      () => decide({ policy: { ...LAUNCH_COD_POLICY, advance_bps: 10_001 } }),
      CheckoutDataError,
    )
    assert.throws(
      () => decide({ policy: { ...LAUNCH_COD_POLICY, advance_bps: -1 } }),
      CheckoutDataError,
    )
  })

  it('refuses a negative ceiling and says how to switch COD off instead', () => {
    assert.throws(
      () => decide({ policy: { ...LAUNCH_COD_POLICY, max_order_value_minor: -1 } }),
      CheckoutDataError,
    )
  })

  it('refuses a fractional order total', () => {
    assert.throws(() => decide({ total: 129_900.5 }), CheckoutDataError)
  })
})
