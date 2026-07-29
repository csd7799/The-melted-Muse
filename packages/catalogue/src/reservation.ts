/**
 * §21.4 / §27.2 — stock reservation.
 *
 * > "Stock is reserved **atomically**. Reservation happens in a transaction at
 * >  order creation, with release on payment failure, cancellation, or timeout.
 * >  Overselling during a festive rush is a customer-service disaster and a brand
 * >  risk." (§27.2)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DIVISION OF LABOUR, WHICH IS THE WHOLE DESIGN
 *
 * Atomicity cannot be achieved in a pure function; it is a property of a
 * database statement. So this file does not attempt it. It does the part that
 * *can* be tested exhaustively and gets subtly wrong in production:
 *
 *   1. **Expansion** — turning a cart of lines, some of which are bundles, into
 *      a demand per real variant (§21.3: a bundle draws stock from components).
 *   2. **Aggregation** — merging the same variant appearing in three lines into
 *      one claim. This is the step that, skipped, oversells: three separate
 *      checks of "is there one left?" all pass against the same one.
 *   3. **The ledger rows** — what §21.4 requires be written for the movement.
 *
 * The single guarded `UPDATE` that makes the claim indivisible lives in
 * `apps/backend/src/modules/catalogue/service.ts`. It consumes this plan.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  CatalogueDataError,
  LEDGER_REASONS,
  type BundleComponent,
  type LedgerEntry,
  type OrderLine,
  type StockLevel,
} from './types.ts'

/** One variant's total claim across the whole order, after expansion. */
export type VariantDemand = {
  readonly variant_id: string
  readonly quantity: number
}

export type ReservationPlan = {
  /** Sorted by `variant_id`. See the note on lock ordering below. */
  readonly demands: readonly VariantDemand[]
}

/**
 * Turn a cart into a per-variant claim.
 *
 * `bundleComponents` maps a bundle's own variant id to its components. A line
 * whose variant is absent from the map is an ordinary product and claims itself.
 *
 * **The result is sorted by `variant_id`, and that is load-bearing.** The service
 * takes row locks in this order. Two concurrent orders that lock the same two
 * variants in opposite orders deadlock; both locking in ascending id order
 * cannot. Sorting here rather than at the call site means every caller inherits
 * the property without knowing it exists.
 *
 * **Nested bundles are refused, not resolved.** A bundle containing a bundle
 * makes expansion recursive, which makes a cycle possible, which makes a cart
 * hang. §21.3 describes bundles as sets of products; if that ever changes, the
 * fix is cycle detection here, not a recursion someone adds without one.
 */
export function planReservation(
  lines: readonly OrderLine[],
  bundleComponents: ReadonlyMap<string, readonly BundleComponent[]>,
): ReservationPlan {
  if (lines.length === 0) {
    throw new CatalogueDataError('An order with no lines reserves nothing; do not call this.')
  }

  const totals = new Map<string, number>()

  const claim = (variant_id: string, quantity: number): void => {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new CatalogueDataError(
        `Line for \`${variant_id}\` claims ${quantity} units. Quantity must be a positive integer — ` +
          'a zero or fractional quantity here is a validation failure upstream, not something to round.',
      )
    }
    totals.set(variant_id, (totals.get(variant_id) ?? 0) + quantity)
  }

  for (const line of lines) {
    const components = bundleComponents.get(line.variant_id)

    if (components === undefined) {
      claim(line.variant_id, line.quantity)
      continue
    }

    if (components.length === 0) {
      throw new CatalogueDataError(
        `Bundle \`${line.variant_id}\` has no components. It should never have been publishable ` +
          '(§21.3, and the publish gate refuses it) — reserving it would take stock from nothing.',
      )
    }

    for (const component of components) {
      if (bundleComponents.has(component.variant_id)) {
        throw new CatalogueDataError(
          `Bundle \`${line.variant_id}\` contains bundle \`${component.variant_id}\`. ` +
            'Nested bundles are not supported: expansion would be recursive and a cycle would hang ' +
            'the cart. Compose the bundle from product variants.',
        )
      }
      claim(component.variant_id, component.quantity_per_bundle * line.quantity)
    }
  }

  const demands = [...totals.entries()]
    .map(([variant_id, quantity]) => ({ variant_id, quantity }))
    .sort((a, b) => (a.variant_id < b.variant_id ? -1 : a.variant_id > b.variant_id ? 1 : 0))

  return { demands }
}

export type Shortfall = {
  readonly variant_id: string
  readonly requested: number
  readonly available: number
}

export type ReservationFeasibility =
  | { readonly ok: true }
  | { readonly ok: false; readonly shortfalls: readonly Shortfall[] }

/**
 * Can this plan be satisfied by these levels?
 *
 * **This is advisory, not the guarantee.** It exists so the cart and the PDP can
 * say "only two left" before checkout, and so a doomed checkout fails with a
 * useful message instead of a constraint violation. Between this check and the
 * `UPDATE`, another customer may take the last one — which is exactly why the
 * `UPDATE` re-asserts the condition rather than trusting this.
 *
 * Available-to-promise is `stocked - reserved`. Incoming stock is deliberately
 * excluded: §21.4's automatic out-of-stock happens "at zero", and promising
 * against a purchase order that has not landed is how a festive order ships in
 * January.
 */
export function checkReservationFeasible(
  plan: ReservationPlan,
  levels: readonly StockLevel[],
): ReservationFeasibility {
  const byVariant = new Map(levels.map((level) => [level.variant_id, level]))
  const shortfalls: Shortfall[] = []

  for (const demand of plan.demands) {
    const level = byVariant.get(demand.variant_id)

    if (level === undefined) {
      throw new CatalogueDataError(
        `No stock level for variant \`${demand.variant_id}\`. Every variant has its own count ` +
          '(§21.4); a missing level is a variant created outside the catalogue path, and treating it ' +
          'as zero would hide that.',
      )
    }

    const available = level.stocked_quantity - level.reserved_quantity
    if (available < demand.quantity) {
      shortfalls.push({
        variant_id: demand.variant_id,
        requested: demand.quantity,
        available: Math.max(0, available),
      })
    }
  }

  return shortfalls.length === 0 ? { ok: true } : { ok: false, shortfalls }
}

/* ── The ledger rows ──────────────────────────────────────────────────────── */

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A RESERVATION IS LEDGERED AS `sale`
 *
 * The `stock_ledger` enum (I10, `apps/backend/src/modules/compliance/models`)
 * carries `reservation_release` but no `reservation_created`. That asymmetry is
 * not an oversight to work around — it is the enum telling us where the movement
 * happens.
 *
 * Stock leaves the sellable pool the moment it is reserved, not the moment the
 * payment settles. That is the *point* of reserving: §27.2 reserves at order
 * creation precisely so a second customer cannot be sold the same unit while the
 * first is on the Razorpay page. So the negative movement is written then, with
 * reason `sale` and the order as its reference, and `reservation_release` is its
 * compensating positive when payment fails, the order is cancelled, or the TTL
 * expires.
 *
 * The alternative — ledger nothing at reservation, write `sale` at payment —
 * leaves a window in which the ledger and the sellable count disagree by however
 * many carts are mid-checkout. §18's nightly reconciliation would report that
 * window as a discrepancy every single night, which is how a reconciliation
 * report becomes something nobody reads.
 *
 * This is recorded rather than assumed: if the owner later wants reservations
 * distinguishable from settled sales in the ledger, that is a new enum value and
 * a migration, not a reinterpretation of these rows.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function ledgerEntriesForReservation(
  plan: ReservationPlan,
  order_id: string,
): readonly LedgerEntry[] {
  return plan.demands.map((demand) => ({
    variant_id: demand.variant_id,
    // Signed, negative: stock leaves the sellable pool (§21.4).
    delta: -demand.quantity,
    reason: LEDGER_REASONS.SALE,
    reference_id: order_id,
  }))
}

/**
 * The compensating entries for §27.2's "release on payment failure, cancellation,
 * or timeout".
 *
 * Appended, never used to edit or delete the reservation rows — the ledger is
 * append-only at the database level, and the pair of rows is the record that the
 * stock went and came back. A reservation silently deleted looks identical to one
 * that never happened, and those are very different things when a customer asks
 * why their order vanished.
 */
export function ledgerEntriesForRelease(
  plan: ReservationPlan,
  order_id: string,
): readonly LedgerEntry[] {
  return plan.demands.map((demand) => ({
    variant_id: demand.variant_id,
    delta: demand.quantity,
    reason: LEDGER_REASONS.RESERVATION_RELEASE,
    reference_id: order_id,
  }))
}
