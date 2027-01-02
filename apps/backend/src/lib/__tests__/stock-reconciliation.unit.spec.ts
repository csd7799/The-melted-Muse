import {
  type InventoryVariant,
  positionOf,
  reconcile,
} from '../stock-reconciliation'

/**
 * Stock reconciliation — E12 / §32.1 item 7, and the load test's pass condition.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS SUITE MATTERS MORE THAN ITS SIZE SUGGESTS
 *
 * The function under test is a **go/no-go on a destructive restore**
 * (`docs/runbooks/database-restore.md` §3.3 → §3.4) and the condition that
 * decides whether a load run passed. Both are gates that are consulted exactly
 * once, under pressure, by somebody who did not write them.
 *
 * Its two failure directions are asymmetric and both expensive:
 *
 *   - a **false fail** wastes a restore attempt and trains people to re-run the
 *     check until it passes, which is how a real divergence gets waved through;
 *   - a **false pass** cuts over to a corrupt database, or certifies a load run
 *     that silently corrupted stock.
 *
 * So the cases below are deliberately weighted towards the ones where a *wrong*
 * implementation still looks right — an open cart, a soft-deleted variant, a
 * variant with no ledger history at all.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE IDENTITY, AND THE BUG THIS SUITE EXISTS TO PREVENT
 *
 *     SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
 *
 * `database-restore.md` §3.3 originally asked whether the ledger sum "matches
 * on-hand", which reads as `== stocked_quantity`. That is wrong, and the
 * `an open reservation` case below is the one that proves it: under the naive
 * reading, a completely healthy database fails its restore gate the moment one
 * customer has something in a cart.
 *
 * OQ18 (ruled 2026-07-29) is why — a reservation is ledgered immediately as
 * `sale`, so the ledger tracks *available*, not physical.
 *
 * @see apps/backend/src/lib/stock-reconciliation.ts
 * @see apps/backend/src/scripts/reconcile-stock.ts — the plumbing
 * @see docs/archive/OPEN_QUESTIONS.md OQ18
 */

/** A managed variant with one location. Overridable per case. */
function variant(
  id: string,
  stocked: number,
  reserved = 0,
  overrides: Partial<InventoryVariant> = {},
): InventoryVariant {
  return {
    id,
    label: `Candle / ${id}`,
    manage_inventory: true,
    levels: [{ stocked_quantity: stocked, reserved_quantity: reserved }],
    ...overrides,
  }
}

function run(
  variants: InventoryVariant[],
  ledger: Record<string, number> = {},
  held: Record<string, number> = {},
) {
  return reconcile({
    variants,
    ledgerByVariant: new Map(Object.entries(ledger)),
    heldByVariant: new Map(Object.entries(held)),
  })
}

describe('positionOf', () => {
  it('sums raw totals across every location level', () => {
    const v = variant('v1', 0, 0, {
      levels: [
        { stocked_quantity: 10, reserved_quantity: 2 },
        { stocked_quantity: 5, reserved_quantity: 1 },
      ],
    })

    expect(positionOf(v)).toEqual({ stocked: 15, reserved: 3 })
  })

  it('is zero for a variant the engine backs with no inventory at all', () => {
    expect(positionOf(variant('v1', 0, 0, { levels: [] }))).toEqual({
      stocked: 0,
      reserved: 0,
    })
  })

  /**
   * Guards the distinction from `delivery-estimate`'s `stockedFor`, which
   * divides by `required_quantity` and takes the *lowest* across items because
   * it answers "how many can I sell". Reconciliation counts units, so a naive
   * copy of that function here would under-report and fail healthy databases.
   */
  it('does not subtract reserved from stocked — they are reported separately', () => {
    const { stocked, reserved } = positionOf(variant('v1', 10, 4))

    expect(stocked).toBe(10)
    expect(reserved).toBe(4)
  })
})

describe('the identity: ledger == stocked - reserved', () => {
  it('is clean on a settled variant with nothing reserved', () => {
    const report = run([variant('v1', 10)], { v1: 10 })

    expect(report.clean).toBe(true)
    expect(report.findings).toEqual([])
    expect(report.positions[0]).toMatchObject({
      stocked: 10,
      reserved: 0,
      available: 10,
      ledger: 10,
    })
  })

  /**
   * THE CASE THE RUNBOOK'S ORIGINAL WORDING GOT WRONG.
   *
   * One unit reserved: the engine still holds 10 physically, counts 1 reserved,
   * and OQ18 has already written a `sale` of -1 to the ledger. Ledger 9,
   * available 9 — clean.
   *
   * Compared against `stocked_quantity` (10) instead, this reports a divergence
   * of 1 on a database where nothing whatsoever is wrong. That false fail on a
   * restore go/no-go is the specific bug this suite exists to prevent.
   */
  it('is clean with an open reservation — the ledger tracks available, not physical', () => {
    const report = run([variant('v1', 10, 1)], { v1: 9 }, { v1: 1 })

    expect(report.clean).toBe(true)
    expect(report.findings).toEqual([])
  })

  it('is clean after a reservation is released — the compensating row restores it', () => {
    // `reservation_release` returns the ledger to 10 and the engine's counter to 0.
    const report = run([variant('v1', 10, 0)], { v1: 10 }, {})

    expect(report.clean).toBe(true)
  })

  it('is clean after a shipment — stocked drops and the ledger already had', () => {
    // The `sale` of -1 was written at reservation time; fulfilment moves the
    // engine's physical count down to match and clears the claim.
    const report = run([variant('v1', 9, 0)], { v1: 9 }, {})

    expect(report.clean).toBe(true)
  })

  it('fails, with the drift signed, when the ledger has drifted low', () => {
    const report = run([variant('v1', 10)], { v1: 7 })

    expect(report.clean).toBe(false)
    expect(report.failures).toHaveLength(1)
    expect(report.failures[0]).toMatchObject({
      severity: 'fail',
      check: 'ledger-identity',
      variant_id: 'v1',
    })
    expect(report.failures[0]?.detail).toContain('drift -3')
  })

  it('fails when the ledger has drifted high', () => {
    const report = run([variant('v1', 10)], { v1: 12 })

    expect(report.failures[0]?.detail).toContain('drift 2')
  })

  /**
   * A variant with stock and no ledger history is a divergence, not an absence.
   * I10 seeds an `opening_balance` for exactly this reason — "a ledger that
   * starts late has an opening balance nobody can explain" — so a missing sum
   * means the seed never ran, or the restore predates it.
   *
   * The obvious implementation skips variants absent from the ledger map, and
   * that is a false pass on precisely the database this check is run against.
   */
  it('fails a stocked variant with no ledger rows at all, rather than skipping it', () => {
    const report = run([variant('v1', 10)], {})

    expect(report.clean).toBe(false)
    expect(report.failures[0]).toMatchObject({ check: 'ledger-identity' })
    expect(report.positions[0]?.ledger).toBe(0)
  })

  it('is clean when a variant legitimately holds nothing and has no ledger rows', () => {
    const report = run([variant('v1', 0)], {})

    expect(report.clean).toBe(true)
  })
})

describe('manage_inventory: false', () => {
  /**
   * "Sell it regardless" — there is no position to reconcile, so a ledger sum
   * for it is meaningless rather than wrong. Skipping is a decision, so it is
   * tested rather than assumed.
   */
  it('is excluded from positions and never produces a finding', () => {
    const report = run(
      [variant('v1', 10, 0, { manage_inventory: false })],
      { v1: 999 },
      { v1: 5 },
    )

    expect(report.positions).toEqual([])
    expect(report.findings).toEqual([])
    expect(report.clean).toBe(true)
  })

  it('does not suppress a managed variant alongside it', () => {
    const report = run(
      [variant('v1', 10, 0, { manage_inventory: false }), variant('v2', 10)],
      { v1: 999, v2: 3 },
    )

    expect(report.positions).toHaveLength(1)
    expect(report.failures).toHaveLength(1)
    expect(report.failures[0]?.variant_id).toBe('v2')
  })
})

describe('the oversell invariant: held <= stocked', () => {
  /**
   * `models/stock-reservation.ts` asserts this inside the reservation
   * transaction. Re-checking it from outside is the point: a breach means units
   * have been promised that do not physically exist, which is the exact failure
   * §21.4 reserves stock to prevent.
   */
  it('fails when more is held than physically exists', () => {
    const report = run([variant('v1', 3, 4)], { v1: -1 }, { v1: 4 })

    expect(report.clean).toBe(false)
    expect(report.failures.map((f) => f.check)).toContain('oversold')
  })

  it('is clean when held exactly equals stocked', () => {
    const report = run([variant('v1', 3, 3)], { v1: 0 }, { v1: 3 })

    expect(report.clean).toBe(true)
  })

  it('reports both failures when a variant is oversold and drifted at once', () => {
    const report = run([variant('v1', 3, 4)], { v1: 99 }, { v1: 4 })

    expect(report.failures.map((f) => f.check).sort()).toEqual([
      'ledger-identity',
      'oversold',
    ])
  })
})

describe('claim agreement is a warning, never a failure', () => {
  /**
   * Our `stock_reservation` table and the engine's `reserved_quantity` are two
   * records of the same fact, and §31.3 lists their divergence as an alerting
   * condition — but a reservation created microseconds ago can legitimately be
   * visible in one and not yet the other.
   *
   * A drill that fails on that race is a drill people learn to re-run until it
   * passes, and that habit is worse than the gap it hides.
   */
  it('warns when the claim table and the engine counter disagree', () => {
    // Ledger still matches available, so the identity itself is fine.
    const report = run([variant('v1', 10, 1)], { v1: 9 }, { v1: 0 })

    expect(report.clean).toBe(true)
    expect(report.warnings.map((w) => w.check)).toContain('claim-agreement')
  })

  it('does not warn when they agree', () => {
    const report = run([variant('v1', 10, 2)], { v1: 8 }, { v1: 2 })

    expect(report.warnings).toEqual([])
  })
})

describe('orphaned ledger rows', () => {
  /**
   * `models/stock-ledger.ts` is explicit that a ledger row must survive its
   * variant being soft-deleted, "or the history of a discontinued product
   * disappears with it". So this is expected on a mature catalogue and must not
   * fail a restore.
   *
   * It is surfaced anyway because, immediately after a restore, it is also what
   * a restore taken from the wrong point in time looks like.
   */
  it('warns rather than fails for a ledger sum with no matching variant', () => {
    const report = run([variant('v1', 10)], { v1: 10, gone: 4 })

    expect(report.clean).toBe(true)
    expect(report.warnings).toHaveLength(1)
    expect(report.warnings[0]).toMatchObject({
      check: 'orphaned-ledger',
      variant_id: 'gone',
    })
  })

  it('does not treat an unmanaged variant as orphaned — it was returned by the engine', () => {
    const report = run(
      [variant('v1', 10, 0, { manage_inventory: false })],
      { v1: 5 },
    )

    expect(report.warnings).toEqual([])
  })
})

describe('the report contract the gate depends on', () => {
  it('is clean only when there are no failures — warnings do not disqualify', () => {
    const report = run([variant('v1', 10, 1)], { v1: 9, gone: 2 }, { v1: 0 })

    expect(report.warnings.length).toBeGreaterThan(0)
    expect(report.failures).toEqual([])
    expect(report.clean).toBe(true)
  })

  it('partitions findings into failures and warnings without dropping any', () => {
    const report = run(
      [variant('v1', 3, 4), variant('v2', 10, 1)],
      { v1: 99, gone: 1 },
      { v1: 4, v2: 0 },
    )

    expect(report.failures.length + report.warnings.length).toBe(report.findings.length)
    expect(report.findings.length).toBeGreaterThan(0)
  })

  /**
   * A drill record is diffed against the previous one by a second person
   * (`docs/evidence/restore-drill.md`). Findings that reshuffle between runs
   * make that diff unreadable, so the order is part of the contract.
   */
  it('orders findings by variant, then by check, with orphans last', () => {
    // v1 is deliberately made to trip all three per-variant checks at once:
    // ledger 99 against available -1, held 5 above stocked 3, and held 5
    // disagreeing with the engine's reserved 4.
    const report = run(
      [variant('v1', 3, 4), variant('v2', 10)],
      { v1: 99, v2: 3, gone: 1 },
      { v1: 5 },
    )

    expect(report.findings.map((f) => `${f.variant_id}:${f.check}`)).toEqual([
      'v1:ledger-identity',
      'v1:oversold',
      'v1:claim-agreement',
      'v2:ledger-identity',
      'gone:orphaned-ledger',
    ])
  })

  it('is clean and empty against an empty database', () => {
    const report = run([], {}, {})

    expect(report).toMatchObject({
      positions: [],
      findings: [],
      failures: [],
      warnings: [],
      clean: true,
    })
  })
})
