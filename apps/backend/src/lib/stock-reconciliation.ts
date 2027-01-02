/**
 * Stock reconciliation — the decisions, with no database attached.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SEPARATE FILE FROM THE SCRIPT THAT RUNS IT
 *
 * `scripts/reconcile-stock.ts` is a **go/no-go on a destructive restore**
 * (`docs/runbooks/database-restore.md` §3.3) and the pass condition for a load
 * run (`load-tests/README.md`). Both are gates, and a gate whose logic can only
 * be exercised by provisioning Postgres is a gate that gets tested for the first
 * time on the day it is trusted.
 *
 * So the arithmetic lives here — pure, no container, no I/O — and the script
 * keeps the wiring. This is the same split as `@tmm/operations` holding §36.1's
 * classification while the admin routes hold the requests, and it is why the
 * identity below can be proven before a database exists rather than after.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE IDENTITY
 *
 *     SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
 *
 * **Not** `== stocked_quantity`, which is what `database-restore.md` §3.3's
 * original wording implied. OQ18 (ruled 2026-07-29) ledgers a reservation
 * immediately as `sale`, with `reservation_release` as its compensating
 * positive, because stock genuinely leaves the sellable pool the moment it is
 * reserved (§27.2). Verified in `workflows/reserve-stock.ts`, which writes that
 * row rather than merely intending to.
 *
 * So the ledger tracks **available**, and against the physical count it would
 * diverge for every cart currently open. Both error directions are expensive: a
 * false fail wastes a restore attempt, a false pass cuts over to a corrupt
 * database. The test suite pins this identity specifically.
 *
 * @see docs/runbooks/database-restore.md §3.3, §4
 * @see load-tests/README.md — "What passing means"
 * @see docs/archive/OPEN_QUESTIONS.md OQ18
 * @see §21.4, §27.2, §31.3
 */

/**
 * One variant as the engine reports it, flattened out of the query graph.
 *
 * Deliberately not Medusa's shape: the remote-query result nests location levels
 * under inventory items under a link table whose name is generated. Mapping to
 * this at the edge keeps that shape in one file and keeps this one testable with
 * an object literal.
 */
export type InventoryVariant = {
  id: string
  /** Human-readable, for the report. Never used in a comparison. */
  label: string
  /** `false` means "sell it regardless" — there is no position to reconcile. */
  manage_inventory: boolean
  /** Every location level for every inventory item backing this variant. */
  levels: readonly { stocked_quantity: number; reserved_quantity: number }[]
}

/** One variant's position, from both sides of the identity. */
export type Position = {
  variant_id: string
  label: string
  /** Physical count across every location. */
  stocked: number
  /** The engine's own claim counter across every location. */
  reserved: number
  /** `stocked - reserved` — what the ledger should equal. */
  available: number
  /** `SUM(delta)` over every ledger row for this variant. */
  ledger: number
  /** `SUM(quantity)` over `stock_reservation` rows in state `held`. */
  held: number
}

export type FindingCheck =
  | 'ledger-identity'
  | 'oversold'
  | 'claim-agreement'
  | 'orphaned-ledger'

export type Finding = {
  severity: 'fail' | 'warn'
  check: FindingCheck
  variant_id: string
  label: string
  detail: string
}

export type ReconciliationReport = {
  /** Inventory-managed variants only — see `manage_inventory`. */
  positions: Position[]
  findings: Finding[]
  failures: Finding[]
  warnings: Finding[]
  /** No `fail`-severity findings. Warnings do not disqualify. */
  clean: boolean
}

export type ReconciliationInput = {
  variants: readonly InventoryVariant[]
  /** `variant_id` → `SUM(delta)`. */
  ledgerByVariant: ReadonlyMap<string, number>
  /** `variant_id` → `SUM(quantity)` where `state = 'held'`. */
  heldByVariant: ReadonlyMap<string, number>
}

/**
 * Sums stocked and reserved across every location level.
 *
 * Note this is NOT `delivery-estimate`'s `stockedFor`, and the difference is
 * deliberate. That function answers "how many can I sell", so it divides by
 * `required_quantity` and takes the lowest across inventory items — a bundle is
 * limited by its scarcest component. This is reconciling a ledger of movements
 * against a count of units, so it wants the raw totals.
 */
export function positionOf(
  variant: InventoryVariant,
): { stocked: number; reserved: number } {
  let stocked = 0
  let reserved = 0

  for (const level of variant.levels) {
    stocked += level.stocked_quantity
    reserved += level.reserved_quantity
  }

  return { stocked, reserved }
}

/**
 * The four checks. Pure: same input, same report, no clock and no network.
 *
 * Ordering within `findings` is stable — variants in the order given, checks in
 * the order below, orphans last — so a drill record diffs cleanly against the
 * previous one instead of reshuffling.
 */
export function reconcile(input: ReconciliationInput): ReconciliationReport {
  const positions: Position[] = []
  const findings: Finding[] = []

  for (const variant of input.variants) {
    // A variant the engine is not counting has no position to reconcile.
    // Skipping is correct and is stated rather than silent: `manage_inventory:
    // false` means "sell it regardless", so a ledger sum for it is meaningless
    // rather than wrong.
    if (!variant.manage_inventory) continue

    const { stocked, reserved } = positionOf(variant)
    const position: Position = {
      variant_id: variant.id,
      label: variant.label,
      stocked,
      reserved,
      available: stocked - reserved,
      ledger: input.ledgerByVariant.get(variant.id) ?? 0,
      held: input.heldByVariant.get(variant.id) ?? 0,
    }
    positions.push(position)

    // CHECK 1 — the identity. This is database-restore.md §3.3 item 3, and the
    // reason this module exists.
    if (position.ledger !== position.available) {
      findings.push({
        severity: 'fail',
        check: 'ledger-identity',
        variant_id: variant.id,
        label: variant.label,
        detail:
          `ledger sum ${position.ledger} != available ${position.available} ` +
          `(stocked ${stocked} - reserved ${reserved}); ` +
          `drift ${position.ledger - position.available}`,
      })
    }

    // CHECK 2 — the invariant asserted inside the reservation transaction,
    // re-checked here from outside it. `models/stock-reservation.ts` states it
    // as SUM(quantity WHERE state = 'held') <= stocked_quantity. A breach means
    // units have been promised that do not physically exist: overselling, the
    // exact failure §21.4 reserves stock to prevent.
    if (position.held > position.stocked) {
      findings.push({
        severity: 'fail',
        check: 'oversold',
        variant_id: variant.id,
        label: variant.label,
        detail:
          `held ${position.held} > stocked ${position.stocked} — ` +
          `units promised that do not exist`,
      })
    }

    // CHECK 3 — our claim table against the engine's counter. Two records of the
    // same fact, and §31.3 lists their divergence as an alerting condition.
    //
    // Warn rather than fail: a reservation created microseconds ago can
    // legitimately be visible in one and not yet the other, and a drill that
    // fails on a race is a drill people learn to re-run until it passes. That
    // habit is worse than the gap it hides.
    if (position.held !== position.reserved) {
      findings.push({
        severity: 'warn',
        check: 'claim-agreement',
        variant_id: variant.id,
        label: variant.label,
        detail:
          `stock_reservation held ${position.held} != ` +
          `engine reserved ${position.reserved}`,
      })
    }
  }

  // CHECK 4 — ledger rows for variants the engine did not return.
  //
  // Not a failure. `models/stock-ledger.ts` is explicit that a ledger row must
  // survive its variant being soft-deleted, "or the history of a discontinued
  // product disappears with it". So this is expected on a mature catalogue —
  // and it is surfaced anyway because, on a *restored* database, it is also
  // exactly what a restore taken from the wrong point in time looks like.
  const known = new Set(input.variants.map((v) => v.id))
  for (const [variantId, sum] of input.ledgerByVariant) {
    if (known.has(variantId)) continue
    findings.push({
      severity: 'warn',
      check: 'orphaned-ledger',
      variant_id: variantId,
      label: '(variant not returned by the engine)',
      detail:
        `ledger sum ${sum} for a variant that does not exist — ` +
        `expected for a discontinued product, suspicious immediately after a restore`,
    })
  }

  const failures = findings.filter((f) => f.severity === 'fail')
  const warnings = findings.filter((f) => f.severity === 'warn')

  return { positions, findings, failures, warnings, clean: failures.length === 0 }
}
