/**
 * The Melted Muse — Reports (§34.3)
 *
 * The assertions worth reading are the ones about **unknown**. Every report here
 * can be handed a period with no denominator, and the failure this file guards
 * is a tile that renders "0%" for "we cannot tell".
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  abandonedCarts,
  bestsellers,
  personalisationAttachRate,
  ratio,
  repeatRate,
  revenueByCategory,
  type CartFact,
  type OrderFact,
  type SoldLine,
} from './reports.ts'
import { OperationsDataError } from './types.ts'

const NOW = '2026-10-20T12:00:00.000Z'

function hoursAgo(hours: number): string {
  return new Date(Date.parse(NOW) - hours * 3_600_000).toISOString()
}

function line(overrides: Partial<SoldLine> = {}): SoldLine {
  return {
    orderId: 'order_01',
    productId: 'prod_candle',
    productTitle: 'Amber Oud Soy Candle',
    variantId: 'var_1',
    categoryId: 'cat_candles',
    categoryTitle: 'Candles',
    quantity: 1,
    netRevenueMinor: 149_900,
    isPersonalised: false,
    ...overrides,
  }
}

function orderFact(overrides: Partial<OrderFact> = {}): OrderFact {
  return {
    orderId: 'order_01',
    customerId: 'cust_01',
    placedAt: hoursAgo(2),
    netRevenueMinor: 149_900,
    hasPersonalisedLine: false,
    ...overrides,
  }
}

function cart(overrides: Partial<CartFact> = {}): CartFact {
  return {
    cartId: 'cart_01',
    createdAt: hoursAgo(10),
    lastActivityAt: hoursAgo(10),
    valueMinor: 149_900,
    hasPersonalisedLine: false,
    lineCount: 1,
    ...overrides,
  }
}

describe('a rate that cannot be computed is unknown, never zero', () => {
  it('reports a null basisPoints for a zero denominator', () => {
    // "Repeat rate: 0%" is a business emergency. "Not computable" is a Tuesday.
    // A tile cannot tell them apart unless the type does.
    assert.equal(ratio(0, 0).basisPoints, null)
    assert.equal(repeatRate([]).repeatRate.basisPoints, null)
    assert.equal(abandonedCarts([], NOW).abandonmentRate.basisPoints, null)
    assert.equal(personalisationAttachRate([], []).orderAttachRate.basisPoints, null)
  })

  it('keeps both integers so the caller can render the fraction instead', () => {
    const value = ratio(1, 3)
    assert.equal(value.numerator, 1)
    assert.equal(value.denominator, 3)
    assert.equal(value.basisPoints, 3333)
  })

  it('refuses a negative or non-finite ratio', () => {
    assert.throws(() => ratio(-1, 2), OperationsDataError)
    assert.throws(() => ratio(1, Number.NaN), OperationsDataError)
  })
})

describe('bestsellers', () => {
  it('ranks by units, because that is the question the storefront rail asks', () => {
    const rows = bestsellers([
      line({ productId: 'cheap_many', productTitle: 'Keyring', quantity: 10, netRevenueMinor: 10_000 }),
      line({ productId: 'dear_few', productTitle: 'Hamper', quantity: 2, netRevenueMinor: 500_000 }),
    ])

    assert.deepEqual(rows.map((row) => row.productId), ['cheap_many', 'dear_few'])
    // Both numbers are on the row, so a revenue view is a re-sort, not a second query.
    assert.equal(rows[1]?.netRevenueMinor, 500_000)
  })

  it('aggregates a product across its variants and orders', () => {
    const rows = bestsellers([
      line({ variantId: 'v1', quantity: 2, netRevenueMinor: 200 }),
      line({ orderId: 'order_02', variantId: 'v2', quantity: 3, netRevenueMinor: 300 }),
    ])

    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.unitsSold, 5)
    assert.equal(rows[0]?.netRevenueMinor, 500)
  })

  it('counts personalised units separately — a product can sell because it personalises', () => {
    const rows = bestsellers([
      line({ quantity: 3, isPersonalised: true }),
      line({ orderId: 'order_02', quantity: 2, isPersonalised: false }),
    ])

    assert.equal(rows[0]?.unitsSold, 5)
    assert.equal(rows[0]?.personalisedUnits, 3)
  })

  it('honours a limit', () => {
    const rows = bestsellers(
      [line({ productId: 'a', quantity: 3 }), line({ productId: 'b', quantity: 2 }), line({ productId: 'c', quantity: 1 })],
      2,
    )
    assert.deepEqual(rows.map((row) => row.productId), ['a', 'b'])
  })
})

describe('revenue by category', () => {
  it('shares add to exactly the whole, because each line is attributed once', () => {
    const report = revenueByCategory([
      line({ categoryId: 'cat_candles', netRevenueMinor: 750 }),
      line({ orderId: 'order_02', categoryId: 'cat_frames', categoryTitle: 'Frames', netRevenueMinor: 250 }),
    ])

    assert.equal(report.totalNetRevenueMinor, 1000)
    assert.deepEqual(
      report.rows.map((row) => row.share.basisPoints),
      [7500, 2500],
    )
    // The classic form of this bug is a column that sums past 100% because a
    // product sat in two categories and the join counted it twice.
    assert.equal(
      report.rows.reduce((sum, row) => sum + (row.share.basisPoints ?? 0), 0),
      10_000,
    )
  })

  it('counts distinct orders per category, not lines', () => {
    const report = revenueByCategory([
      line({ orderId: 'order_01', variantId: 'v1' }),
      line({ orderId: 'order_01', variantId: 'v2' }),
      line({ orderId: 'order_02', variantId: 'v3' }),
    ])

    assert.equal(report.rows[0]?.orderCount, 2)
  })
})

describe('repeat rate', () => {
  it('counts customers with two or more orders in the window', () => {
    const report = repeatRate([
      orderFact({ orderId: 'a', customerId: 'cust_01' }),
      orderFact({ orderId: 'b', customerId: 'cust_01' }),
      orderFact({ orderId: 'c', customerId: 'cust_02' }),
    ])

    assert.equal(report.repeatCustomers, 1)
    assert.equal(report.identifiedCustomers, 2)
    assert.equal(report.repeatRate.basisPoints, 5000)
  })

  it('publishes the guest share rather than quietly computing over the minority', () => {
    // §18.2 keeps guest checkout first-class, so this is the normal case, not an
    // edge one — and a rate over the identified 20% presented as the whole book
    // is the most misleading number this file can produce.
    const report = repeatRate([
      orderFact({ orderId: 'a', customerId: 'cust_01' }),
      orderFact({ orderId: 'b', customerId: 'cust_01' }),
      ...Array.from({ length: 8 }, (_unused, index) =>
        orderFact({ orderId: `guest_${String(index)}`, customerId: null }),
      ),
    ])

    assert.equal(report.guestOrders, 8)
    assert.equal(report.totalOrders, 10)
    assert.equal(report.coverage.basisPoints, 2000)
    assert.equal(report.repeatRate.basisPoints, 10_000)
  })

  it('is unknown, not zero, when every order was a guest', () => {
    const report = repeatRate([orderFact({ customerId: null })])
    assert.equal(report.repeatRate.basisPoints, null)
    assert.equal(report.coverage.basisPoints, 0)
  })
})

describe('abandoned carts', () => {
  it('measures idleness from the last touch, not from creation', () => {
    // A cart built this morning and paid for at lunchtime is not abandoned.
    const report = abandonedCarts(
      [cart({ createdAt: hoursAgo(48), lastActivityAt: hoursAgo(1) })],
      NOW,
    )
    assert.equal(report.abandonedCarts, 0)
  })

  it('ignores empty carts — that is browsing, not abandonment', () => {
    const report = abandonedCarts([cart({ lineCount: 0, lastActivityAt: hoursAgo(48) })], NOW)
    assert.equal(report.cartsWithLines, 0)
    assert.equal(report.abandonmentRate.basisPoints, null)
  })

  it('ignores converted carts', () => {
    const report = abandonedCarts(
      [cart({ convertedOrderId: 'order_01', lastActivityAt: hoursAgo(48) })],
      NOW,
    )
    assert.equal(report.abandonedCarts, 0)
    assert.equal(report.cartsWithLines, 1)
  })

  it('totals the value and separates the ones carrying a design', () => {
    const report = abandonedCarts(
      [
        cart({ cartId: 'a', lastActivityAt: hoursAgo(48), valueMinor: 100, hasPersonalisedLine: true }),
        cart({ cartId: 'b', lastActivityAt: hoursAgo(48), valueMinor: 250 }),
        cart({ cartId: 'c', lastActivityAt: hoursAgo(1) }),
      ],
      NOW,
    )

    assert.equal(report.abandonedCarts, 2)
    assert.equal(report.abandonedValueMinor, 350)
    assert.equal(report.abandonedWithPersonalisation, 1)
    assert.equal(report.abandonmentRate.basisPoints, 6667)
  })

  it('respects a caller-supplied idle window', () => {
    const carts = [cart({ lastActivityAt: hoursAgo(3) })]
    assert.equal(abandonedCarts(carts, NOW).abandonedCarts, 0)
    assert.equal(abandonedCarts(carts, NOW, 2).abandonedCarts, 1)
  })
})

describe('personalisation attach rate', () => {
  it('measures three different questions and does not conflate them', () => {
    const orders = [
      orderFact({ orderId: 'order_01', hasPersonalisedLine: true }),
      orderFact({ orderId: 'order_02', hasPersonalisedLine: false }),
    ]
    const lines = [
      line({ orderId: 'order_01', quantity: 1, netRevenueMinor: 200_000, isPersonalised: true }),
      line({ orderId: 'order_02', quantity: 3, netRevenueMinor: 200_000, isPersonalised: false }),
    ]

    const report = personalisationAttachRate(orders, lines)

    // Half the orders, a quarter of the units, half the money — three answers
    // that support three different decisions.
    assert.equal(report.orderAttachRate.basisPoints, 5000)
    assert.equal(report.unitAttachRate.basisPoints, 2500)
    assert.equal(report.revenueAttachRate.basisPoints, 5000)
  })
})

describe('money is integer minor units at every layer (§43.4)', () => {
  it('refuses a decimal revenue figure', () => {
    // The S1 defect in miniature: Medusa v2 stores decimal *major* units, and a
    // route that forwards them unconverted makes every total a hundredth of
    // itself — a plausible-looking number, not a crash.
    assert.throws(() => bestsellers([line({ netRevenueMinor: 1499.5 })]), OperationsDataError)
  })

  it('refuses a fractional quantity', () => {
    assert.throws(() => bestsellers([line({ quantity: 1.5 })]), OperationsDataError)
  })
})
