/**
 * §21.4 / §27.2 — reservation planning.
 *
 * The atomic `UPDATE` lives in the module service and needs a database to
 * exercise. What lives here is the part that gets subtly wrong without one, and
 * whose failure mode is an oversell: expanding bundles into their components, and
 * merging the same variant appearing in several lines into ONE claim.
 *
 * That aggregation test is the most important one in this file. Three lines each
 * asking "is there one left?" against the same single unit all answer yes.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  checkReservationFeasible,
  ledgerEntriesForRelease,
  ledgerEntriesForReservation,
  planReservation,
} from './reservation.ts'
import {
  CatalogueDataError,
  LEDGER_REASONS,
  type BundleComponent,
  type StockLevel,
} from './types.ts'

const NO_BUNDLES = new Map<string, readonly BundleComponent[]>()

function level(overrides: Partial<StockLevel> = {}): StockLevel {
  return { variant_id: 'var_a', stocked_quantity: 10, reserved_quantity: 0, ...overrides }
}

describe('§21.3 — expansion: a bundle claims its components, not itself', () => {
  it('leaves an ordinary line alone', () => {
    const plan = planReservation([{ variant_id: 'var_candle', quantity: 2 }], NO_BUNDLES)
    assert.deepEqual(plan.demands, [{ variant_id: 'var_candle', quantity: 2 }])
  })

  it('replaces a bundle line with its components', () => {
    const bundles = new Map<string, readonly BundleComponent[]>([
      [
        'bundle_diwali',
        [
          {
            variant_id: 'var_candle',
            quantity_per_bundle: 1,
            available_quantity: 9,
            lead_time_days: 2,
          },
          {
            variant_id: 'var_teddy',
            quantity_per_bundle: 1,
            available_quantity: 9,
            lead_time_days: 7,
          },
        ],
      ],
    ])

    const plan = planReservation([{ variant_id: 'bundle_diwali', quantity: 3 }], bundles)

    assert.deepEqual(plan.demands, [
      { variant_id: 'var_candle', quantity: 3 },
      { variant_id: 'var_teddy', quantity: 3 },
    ])
  })

  it('multiplies the per-bundle quantity by the line quantity', () => {
    const bundles = new Map<string, readonly BundleComponent[]>([
      [
        'bundle_pair',
        [
          {
            variant_id: 'var_candle',
            quantity_per_bundle: 2,
            available_quantity: 99,
            lead_time_days: 2,
          },
        ],
      ],
    ])

    const plan = planReservation([{ variant_id: 'bundle_pair', quantity: 4 }], bundles)
    assert.deepEqual(plan.demands, [{ variant_id: 'var_candle', quantity: 8 }])
  })

  it('refuses a nested bundle rather than recursing into a possible cycle', () => {
    const bundles = new Map<string, readonly BundleComponent[]>([
      [
        'bundle_outer',
        [
          {
            variant_id: 'bundle_inner',
            quantity_per_bundle: 1,
            available_quantity: 5,
            lead_time_days: 1,
          },
        ],
      ],
      ['bundle_inner', []],
    ])

    assert.throws(
      () => planReservation([{ variant_id: 'bundle_outer', quantity: 1 }], bundles),
      CatalogueDataError,
    )
  })

  it('refuses a bundle with no components', () => {
    const bundles = new Map<string, readonly BundleComponent[]>([['bundle_empty', []]])
    assert.throws(
      () => planReservation([{ variant_id: 'bundle_empty', quantity: 1 }], bundles),
      CatalogueDataError,
    )
  })
})

describe('§27.2 — aggregation is what prevents the oversell', () => {
  it('merges the same variant appearing in several lines into one claim', () => {
    // THE TEST THIS FILE EXISTS FOR. Three lines of one unit each, checked
    // separately against a stock of one, all pass — and two customers get the
    // same candle. Merged first, the claim is three and the check fails.
    const plan = planReservation(
      [
        { variant_id: 'var_candle', quantity: 1 },
        { variant_id: 'var_candle', quantity: 1 },
        { variant_id: 'var_candle', quantity: 1 },
      ],
      NO_BUNDLES,
    )

    assert.deepEqual(plan.demands, [{ variant_id: 'var_candle', quantity: 3 }])

    assert.deepEqual(
      checkReservationFeasible(plan, [
        level({ variant_id: 'var_candle', stocked_quantity: 1 }),
      ]),
      { ok: false, shortfalls: [{ variant_id: 'var_candle', requested: 3, available: 1 }] },
    )
  })

  it('merges a bundle component with the same variant bought loose', () => {
    // A customer buying the gift set AND a spare candle claims both candles.
    const bundles = new Map<string, readonly BundleComponent[]>([
      [
        'bundle_set',
        [
          {
            variant_id: 'var_candle',
            quantity_per_bundle: 1,
            available_quantity: 3,
            lead_time_days: 2,
          },
        ],
      ],
    ])

    const plan = planReservation(
      [
        { variant_id: 'bundle_set', quantity: 2 },
        { variant_id: 'var_candle', quantity: 1 },
      ],
      bundles,
    )

    assert.deepEqual(plan.demands, [{ variant_id: 'var_candle', quantity: 3 }])
  })

  it('returns demands sorted by variant id, because the service locks in that order', () => {
    // Two concurrent orders locking the same two rows in opposite orders
    // deadlock; both locking in ascending order cannot.
    const plan = planReservation(
      [
        { variant_id: 'var_zebra', quantity: 1 },
        { variant_id: 'var_apple', quantity: 1 },
        { variant_id: 'var_mango', quantity: 1 },
      ],
      NO_BUNDLES,
    )

    assert.deepEqual(
      plan.demands.map((demand) => demand.variant_id),
      ['var_apple', 'var_mango', 'var_zebra'],
    )
  })

  it('refuses a zero or fractional quantity rather than rounding it', () => {
    assert.throws(
      () => planReservation([{ variant_id: 'var_a', quantity: 0 }], NO_BUNDLES),
      CatalogueDataError,
    )
    assert.throws(
      () => planReservation([{ variant_id: 'var_a', quantity: 1.5 }], NO_BUNDLES),
      CatalogueDataError,
    )
    assert.throws(
      () => planReservation([{ variant_id: 'var_a', quantity: -2 }], NO_BUNDLES),
      CatalogueDataError,
    )
  })

  it('refuses an empty order', () => {
    assert.throws(() => planReservation([], NO_BUNDLES), CatalogueDataError)
  })
})

describe('§21.4 — available-to-promise', () => {
  const plan = planReservation([{ variant_id: 'var_a', quantity: 3 }], NO_BUNDLES)

  it('subtracts what other in-flight orders already hold', () => {
    assert.deepEqual(
      checkReservationFeasible(plan, [
        level({ stocked_quantity: 10, reserved_quantity: 8 }),
      ]),
      { ok: false, shortfalls: [{ variant_id: 'var_a', requested: 3, available: 2 }] },
    )
  })

  it('permits a claim that takes the last unit exactly', () => {
    assert.deepEqual(
      checkReservationFeasible(plan, [level({ stocked_quantity: 5, reserved_quantity: 2 })]),
      { ok: true },
    )
  })

  it('never reports a negative availability to the customer', () => {
    const result = checkReservationFeasible(plan, [
      level({ stocked_quantity: 1, reserved_quantity: 4 }),
    ])
    assert.equal(result.ok, false)
    assert.equal(result.shortfalls[0]?.available, 0)
  })

  it('reports every short variant, not only the first', () => {
    const multi = planReservation(
      [
        { variant_id: 'var_a', quantity: 5 },
        { variant_id: 'var_b', quantity: 5 },
      ],
      NO_BUNDLES,
    )

    const result = checkReservationFeasible(multi, [
      level({ variant_id: 'var_a', stocked_quantity: 1 }),
      level({ variant_id: 'var_b', stocked_quantity: 0 }),
    ])

    assert.equal(result.ok, false)
    assert.equal(result.shortfalls.length, 2)
  })

  it('treats a missing stock level as broken data, not as zero stock', () => {
    // Every variant has its own count (§21.4). A missing one is a variant created
    // outside the catalogue path, and calling it zero would hide that.
    assert.throws(() => checkReservationFeasible(plan, []), CatalogueDataError)
  })
})

describe('§21.4 — the ledger rows a reservation produces', () => {
  const plan = planReservation(
    [
      { variant_id: 'var_a', quantity: 2 },
      { variant_id: 'var_b', quantity: 1 },
    ],
    NO_BUNDLES,
  )

  it('writes one negative entry per variant, referencing the order', () => {
    assert.deepEqual(ledgerEntriesForReservation(plan, 'order_123'), [
      { variant_id: 'var_a', delta: -2, reason: LEDGER_REASONS.SALE, reference_id: 'order_123' },
      { variant_id: 'var_b', delta: -1, reason: LEDGER_REASONS.SALE, reference_id: 'order_123' },
    ])
  })

  it('writes the mirror-image positive entries on release', () => {
    assert.deepEqual(ledgerEntriesForRelease(plan, 'order_123'), [
      {
        variant_id: 'var_a',
        delta: 2,
        reason: LEDGER_REASONS.RESERVATION_RELEASE,
        reference_id: 'order_123',
      },
      {
        variant_id: 'var_b',
        delta: 1,
        reason: LEDGER_REASONS.RESERVATION_RELEASE,
        reference_id: 'order_123',
      },
    ])
  })

  it('nets to zero when a reservation is taken and then released', () => {
    // The ledger is append-only, so a released reservation is a PAIR of rows, not
    // a deleted one. Reconciliation (§18) must see the balance return to where it
    // started — and a reader must be able to tell "reserved then released" from
    // "never happened", which are very different things in a customer dispute.
    const net = [
      ...ledgerEntriesForReservation(plan, 'order_123'),
      ...ledgerEntriesForRelease(plan, 'order_123'),
    ].reduce((sum, entry) => sum + entry.delta, 0)

    assert.equal(net, 0)
  })

  it('never emits a zero delta — a movement of nothing is not a movement', () => {
    for (const entry of ledgerEntriesForReservation(plan, 'order_123')) {
      assert.notEqual(entry.delta, 0)
    }
  })
})
