import type { Context } from '@medusajs/framework/types'
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from '@medusajs/framework/utils'

import OrderLifecycle from './models/order-lifecycle'

/** The row as it stands after a won transition. */
export type AppliedTransition = {
  proof_rounds_used: number
  chase_attempts_made: number
}

/**
 * Persistence for the order lifecycle. **It holds no rules.**
 *
 * Every decision — what is legal, who may cause it, what it triggers — lives in
 * `@tmm/order-lifecycle`, which is pure and exhaustively tested. This service
 * reads rows, writes rows, and does as it is told.
 *
 * The separation is the point. §43.3's guard is called "the single most valuable
 * line of code in the system"; it is worth rather more when it cannot be
 * bypassed by a second code path that also knows how to write the column.
 *
 * **Audit rows are NOT written here.** They go to the compliance module's
 * `audit_log`, which is append-only at the database level via a trigger. One
 * audit table for the whole system is what makes "who changed this order" a
 * single query rather than a union across modules — and a second, module-local
 * audit table would be a second place for history to disagree with itself.
 */
class OrderLifecycleModuleService extends MedusaService({
  OrderLifecycle,
}) {
  /**
   * Move the order, but only if it is still where the machine was told it was.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * WHY THIS IS A COMPARE-AND-SWAP AND NOT AN UPDATE — open question **OQ14**
   *
   * The transition endpoint reads the row, asks the pure machine what is legal
   * *from the state it read*, and then writes. Between the read and the write,
   * another request can move the same order. The machine's answer is then an
   * answer to a question about the past, and applying it silently overwrites
   * whatever happened in between.
   *
   * `proof_rounds_used` made that concrete: it was written as
   * `value_read_earlier + 1`, so two requests that both read `1` both wrote `2`,
   * and two proof rounds were recorded as one. §37.3 bounds that loop at three
   * rounds, and a counter that undercounts is a bound that does not hold.
   *
   * So the `WHERE` clause carries the state the decision was made under. If the
   * order has moved, zero rows update, this returns `null`, and the caller
   * refuses instead of writing. The increment is done **by the database, to the
   * value the database currently holds** (`+ 1`, not `read + 1`), so it stays
   * correct even under a retry that reads a stale row.
   *
   * This is the half that an idempotency key cannot cover: the key deduplicates
   * *the same* request, and this deduplicates *different* requests racing on the
   * same order. Both are needed.
   * ───────────────────────────────────────────────────────────────────────────
   *
   * @returns the updated counters, or `null` if the order was no longer in
   *          `expectedState` — meaning this request lost a race and must not be
   *          applied.
   */
  @InjectTransactionManager()
  async applyTransition(
    input: {
      id: string
      expectedState: string
      nextState: string
      incrementProofRound: boolean
      resetChaseAttempts: boolean
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<AppliedTransition | null> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const [row] = await manager.execute(
      `
      UPDATE "order_lifecycle" SET
        "lifecycle_state"     = ?,
        "proof_rounds_used"   = "proof_rounds_used" + ?,
        "chase_attempts_made" = CASE WHEN ? THEN 0 ELSE "chase_attempts_made" END,
        "updated_at"          = now()
      WHERE "id" = ?
        AND "lifecycle_state" = ?
        AND "deleted_at" IS NULL
      RETURNING "proof_rounds_used", "chase_attempts_made";
      `,
      [
        input.nextState,
        input.incrementProofRound ? 1 : 0,
        input.resetChaseAttempts,
        input.id,
        input.expectedState,
      ],
    )

    if (row === undefined) {
      return null
    }

    return {
      proof_rounds_used: Number(row['proof_rounds_used']),
      chase_attempts_made: Number(row['chase_attempts_made']),
    }
  }
}

export default OrderLifecycleModuleService
