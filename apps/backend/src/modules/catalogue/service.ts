import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from '@medusajs/framework/utils'
import type { Context } from '@medusajs/framework/types'
import type { Shortfall, VariantDemand } from '@tmm/catalogue'

import { Bundle } from './models/bundle'
import { BundleComponent } from './models/bundle-component'
import { CollectionRule } from './models/collection-rule'
import { ProductShot } from './models/product-shot'
import { ProductTag } from './models/product-tag'
import { Redirect } from './models/redirect'
import { StockReservation } from './models/stock-reservation'

/**
 * The catalogue module's persistence. **It holds no catalogue rules.**
 *
 * What may be published, what belongs in a collection, whether a bundle can be
 * sold, and how much stock an order claims are all decided by `@tmm/catalogue`,
 * which is pure and exhaustively tested. This service reads rows, writes rows,
 * and does as it is told — the same arrangement `OrderLifecycleModuleService`
 * has with `@tmm/order-lifecycle`, and for the same reason: a rule with two
 * implementations has two behaviours.
 *
 * The one exception is deliberate and is the whole reason this file is
 * interesting: **atomicity is not a rule, it is a property of a transaction**,
 * and it cannot be expressed in a pure function. `reserveAtomically` is that
 * property. It still takes its arithmetic from the package.
 */

/** The minimum of MikroORM's EntityManager this service uses. Kept narrow deliberately. */
type SqlManager = {
  execute: <T = Record<string, unknown>[]>(sql: string, params?: unknown[]) => Promise<T>
}

export type ReserveInput = {
  readonly order_id: string
  /**
   * From `planReservation` in `@tmm/catalogue`: bundles already expanded,
   * duplicate variants already merged, **sorted by `variant_id`**. The sort is
   * load-bearing — see the lock ordering note in `reserveAtomically`.
   */
  readonly demands: readonly VariantDemand[]
  /**
   * `stocked_quantity` per variant, read from the engine's inventory module by
   * the caller. Passed in rather than read here because the inventory tables
   * belong to another module (§4.2), and because it makes this method testable
   * against a fixture.
   */
  readonly stocked: ReadonlyMap<string, number>
  /** §43.3's `reserve_stock_with_ttl`. `null` for a paid order that holds indefinitely. */
  readonly expires_at: Date | null
}

export type ReserveResult =
  | { readonly ok: true; readonly replayed: boolean }
  | { readonly ok: false; readonly shortfalls: readonly Shortfall[] }

/**
 * A namespace for this module's advisory locks, so a lock taken here can never
 * collide with one taken by another part of the system that happened to hash a
 * string to the same number. Arbitrary, fixed, and never reused.
 */
const ADVISORY_LOCK_CLASS = 0x746d_6d01 | 0

class CatalogueModuleService extends MedusaService({
  ProductShot,
  ProductTag,
  CollectionRule,
  Bundle,
  BundleComponent,
  StockReservation,
  Redirect,
}) {
  /**
   * ───────────────────────────────────────────────────────────────────────────
   * §27.2 — "Stock is reserved **atomically**."
   *
   * THE ONLY LEGAL WRITER OF A STOCK HOLD. Nothing else creates a
   * `stock_reservation` row. Everything that wants to reserve calls this.
   *
   * The naive implementation — read the count, compare, write — is a
   * read-then-write race, and the window between the two is exactly where
   * overselling lives. Two checkouts for the last teddy both read `1`, both
   * decide yes, and both write. §27.2 calls the result "a customer-service
   * disaster and a brand risk", and §38.3's festive volume is when it happens.
   *
   * THE THREE THINGS THAT MAKE IT SAFE:
   *
   * 1. **An advisory lock per variant, taken before anything is read.** Two
   *    transactions claiming the same variant serialise; the second reads the
   *    first's committed rows rather than the stale count. The lock is
   *    transaction-scoped (`_xact_`), so it is released by COMMIT or ROLLBACK
   *    and cannot be leaked by a crash.
   *
   * 2. **Locks taken in ascending `variant_id` order.** Two orders that claim
   *    the same two variants in opposite orders deadlock; both claiming in
   *    ascending order cannot. `planReservation` sorts its output for precisely
   *    this reason, and the assertion below refuses input that is not sorted —
   *    a caller that hand-builds demands would otherwise reintroduce the
   *    deadlock silently, and it would only appear under load.
   *
   * 3. **The availability sum is taken inside the lock**, from committed rows,
   *    and re-asserts the invariant `SUM(held) + requested ≤ stocked`. The
   *    advisory check in `checkReservationFeasible` that the cart already ran is
   *    advisory precisely because of this — between that call and this one,
   *    someone else may have taken the last one.
   *
   * REPLAY SAFETY (§27.2: "safe to replay"). A retried checkout for an order
   * that already holds reservations returns `{ ok: true, replayed: true }` and
   * changes nothing. A payment provider that retries must not reserve twice, and
   * the unique index on `(order_id, variant_id)` is the backstop if this check is
   * ever bypassed.
   *
   * WHAT THIS DOES NOT DO: write the ledger. The `stock_ledger` rows §21.4
   * requires belong to the compliance module, and crossing that boundary inside
   * this transaction would reach into another module's tables. The workflow in
   * `src/workflows/reserve-stock.ts` composes the two, with a compensation that
   * **appends a compensating entry** rather than deleting anything.
   * ───────────────────────────────────────────────────────────────────────────
   */
  @InjectTransactionManager()
  async reserveAtomically(
    input: ReserveInput,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<ReserveResult> {
    const manager = sharedContext.transactionManager as unknown as SqlManager | undefined

    if (manager === undefined) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        'reserveAtomically ran without a transaction manager. Every guarantee this method makes ' +
          'is a property of the transaction; running outside one would silently downgrade it to a ' +
          'read-then-write race.',
      )
    }

    if (input.demands.length === 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        'An order with no lines reserves nothing.',
      )
    }

    const variantIds = input.demands.map((demand) => demand.variant_id)

    // Point 2 above. Refused rather than sorted here, because sorting silently
    // would hide a caller that also has other reasons to be wrong.
    for (let index = 1; index < variantIds.length; index += 1) {
      if (variantIds[index - 1]! >= variantIds[index]!) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          'Demands must be unique and sorted by variant_id — the lock order depends on it. ' +
            'Build them with planReservation() from @tmm/catalogue, which guarantees both.',
        )
      }
    }

    /* ── Replay (§27.2) ────────────────────────────────────────────────────── */

    const existing = await this.listStockReservations(
      { order_id: input.order_id },
      {},
      sharedContext,
    )
    if (existing.length > 0) {
      return { ok: true, replayed: true }
    }

    /* ── 1 & 2: serialise on each variant, in ascending order ──────────────── */

    for (const variantId of variantIds) {
      await manager.execute('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
        ADVISORY_LOCK_CLASS,
        variantId,
      ])
    }

    /* ── 3: the availability check, inside the lock ────────────────────────── */

    const placeholders = variantIds.map(() => '?').join(', ')
    const heldRows = await manager.execute<{ variant_id: string; held: string }[]>(
      `SELECT "variant_id", COALESCE(SUM("quantity"), 0) AS held
         FROM "stock_reservation"
        WHERE "state" = 'held'
          AND "deleted_at" IS NULL
          AND "variant_id" IN (${placeholders})
        GROUP BY "variant_id"`,
      variantIds,
    )

    // SUM() returns numeric, which the driver hands back as a string. Number()
    // on a numeric string is exact for any integer this business will ever see;
    // parseInt would silently truncate a value that somehow arrived fractional,
    // which is a bug worth failing on rather than rounding away.
    const held = new Map(heldRows.map((row) => [row.variant_id, Number(row.held)]))

    const shortfalls: Shortfall[] = []

    for (const demand of input.demands) {
      const stocked = input.stocked.get(demand.variant_id)

      if (stocked === undefined) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `No stock level supplied for variant \`${demand.variant_id}\`. Every variant has its own ` +
            'count (§21.4); treating a missing one as zero would hide a variant created outside the ' +
            'catalogue path.',
        )
      }

      const available = stocked - (held.get(demand.variant_id) ?? 0)
      if (available < demand.quantity) {
        shortfalls.push({
          variant_id: demand.variant_id,
          requested: demand.quantity,
          available: Math.max(0, available),
        })
      }
    }

    if (shortfalls.length > 0) {
      // Returned, not thrown. A sold-out variant is an expected outcome with a
      // customer-facing remedy ("only 2 left — reduce the quantity"), and the
      // caller needs the numbers to say it. Exceptions are for broken data.
      return { ok: false, shortfalls }
    }

    /* ── The claim ─────────────────────────────────────────────────────────── */

    await this.createStockReservations(
      input.demands.map((demand) => ({
        order_id: input.order_id,
        variant_id: demand.variant_id,
        quantity: demand.quantity,
        state: 'held' as const,
        expires_at: input.expires_at,
      })),
      sharedContext,
    )

    return { ok: true, replayed: false }
  }

  /**
   * §27.2's "release on payment failure, cancellation, or timeout".
   *
   * Transitions the order's held claims to `released` and reports which variants
   * moved, so the caller can append the compensating `reservation_release`
   * entries to the ledger for exactly those.
   *
   * Idempotent by construction: it acts only on rows still in `held`, so a second
   * call finds none and returns an empty list rather than releasing twice. A
   * cancellation webhook that arrives twice is a normal Tuesday (§27.2).
   *
   * No advisory lock is taken. Releasing only ever *increases* availability, so
   * it cannot oversell — and taking the lock here would make every cancellation
   * queue behind every checkout for the same variant.
   */
  @InjectTransactionManager()
  async releaseReservations(
    order_id: string,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<readonly VariantDemand[]> {
    const held = await this.listStockReservations(
      { order_id, state: 'held' },
      {},
      sharedContext,
    )

    if (held.length === 0) return []

    await this.updateStockReservations(
      held.map((reservation) => ({ id: reservation.id, state: 'released' as const })),
      sharedContext,
    )

    return held.map((reservation) => ({
      variant_id: reservation.variant_id,
      quantity: reservation.quantity,
    }))
  }

  /**
   * Move a set of holds from a checkout id onto the order id they became.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * WHY THIS EXISTS AT ALL
   *
   * §11.1 reserves stock **before** the order is created, and the ordering is
   * deliberate: the reverse creates an order for a cart whose stock has already
   * gone, which then has to be cancelled and refunded if the customer pays in the
   * meantime. Reserving first turns an oversell into a clean 409 with nothing
   * written.
   *
   * The cost is that the hold needs an owner id before the order has one, so
   * `POST /store/checkout` mints a `chk_…` id and reserves against that. This
   * method is the second half: once `createOrderWorkflow` has returned a real
   * order id, the holds are re-pointed onto it, so every later reader — the TTL
   * sweeper, the cancellation path, §18's nightly reconciliation — finds them by
   * the only id it has.
   *
   * The alternative would be for all of those readers to know about checkout ids
   * and join through order metadata. One update here is cheaper than that
   * knowledge spread across four call sites.
   * ───────────────────────────────────────────────────────────────────────────
   *
   * Only `held` rows move. A row already `released` (the TTL fired mid-checkout)
   * or `consumed` (impossible this early, but the filter costs nothing) belongs to
   * a history that has closed, and rewriting its owner would make that history say
   * something that did not happen.
   *
   * **The ledger rows are deliberately NOT rewritten.** `stock_ledger` is
   * append-only at the database level, and its `reference_id` for these movements
   * is the checkout id — which is correct: that *is* what the movement referred to
   * when it happened. Reconciliation joins through this table, and the pair of ids
   * is recoverable from the order's own metadata.
   */
  @InjectTransactionManager()
  async reassignReservations(
    input: { readonly from: string; readonly to: string },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<number> {
    if (input.from === input.to) return 0

    const held = await this.listStockReservations(
      { order_id: input.from, state: 'held' },
      {},
      sharedContext,
    )

    if (held.length === 0) return 0

    await this.updateStockReservations(
      held.map((reservation) => ({ id: reservation.id, order_id: input.to })),
      sharedContext,
    )

    return held.length
  }

  /**
   * The claims become permanent when the goods ship.
   *
   * `consumed` rows leave the availability sum exactly as `released` ones do —
   * the difference is only legibility, and legibility is the point: "this stock
   * went out of the door" and "this stock came back into the pool" must not look
   * the same in the admin or in §18's reconciliation.
   *
   * No compensating ledger entry accompanies this. The negative movement was
   * already written at reservation time (see the long note in
   * `@tmm/catalogue`'s `reservation.ts` on why a hold is ledgered as `sale`);
   * writing another here would double-count the sale.
   */
  @InjectTransactionManager()
  async consumeReservations(
    order_id: string,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<number> {
    const held = await this.listStockReservations(
      { order_id, state: 'held' },
      {},
      sharedContext,
    )

    if (held.length === 0) return 0

    await this.updateStockReservations(
      held.map((reservation) => ({ id: reservation.id, state: 'consumed' as const })),
      sharedContext,
    )

    return held.length
  }

  /**
   * How much of each variant is currently spoken for.
   *
   * The read-only counterpart of the sum taken inside `reserveAtomically`, for
   * the PDP's "only 2 left" and the admin's stock screen. **Advisory**, like
   * `checkReservationFeasible` — it takes no lock, so it is a snapshot rather
   * than a promise. The promise is made in one place only.
   */
  @InjectTransactionManager()
  async heldQuantities(
    variant_ids: readonly string[],
    @MedusaContext() sharedContext: Context = {},
  ): Promise<Map<string, number>> {
    if (variant_ids.length === 0) return new Map()

    const manager = sharedContext.transactionManager as unknown as SqlManager
    const placeholders = variant_ids.map(() => '?').join(', ')

    const rows = await manager.execute<{ variant_id: string; held: string }[]>(
      `SELECT "variant_id", COALESCE(SUM("quantity"), 0) AS held
         FROM "stock_reservation"
        WHERE "state" = 'held'
          AND "deleted_at" IS NULL
          AND "variant_id" IN (${placeholders})
        GROUP BY "variant_id"`,
      [...variant_ids],
    )

    return new Map(rows.map((row) => [row.variant_id, Number(row.held)]))
  }
}

export default CatalogueModuleService
