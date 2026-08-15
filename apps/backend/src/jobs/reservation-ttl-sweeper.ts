import type { MedusaContainer } from '@medusajs/framework/types'
import { ACTOR_ROLES, ORDER_EVENTS, transition } from '@tmm/order-lifecycle'
import type { OrderLifecycleState } from '@tmm/order-lifecycle'
import { DEFAULT_TTL_POLICY } from '@tmm/checkout'

import { CATALOGUE_MODULE } from '../modules/catalogue'
import { COMPLIANCE_MODULE } from '../modules/compliance'
import { ORDER_LIFECYCLE_MODULE } from '../modules/order-lifecycle'
import { PAYMENTS_MODULE } from '../modules/payments'
import type CatalogueModuleService from '../modules/catalogue/service'
import type ComplianceModuleService from '../modules/compliance/service'
import type OrderLifecycleModuleService from '../modules/order-lifecycle/service'
import type PaymentsModuleService from '../modules/payments/service'

/**
 * The reservation TTL, enforced — §27.2, §43.3's first row.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WITHOUT THIS JOB THE TTL IS A COLUMN NOBODY READS
 *
 * §43.3 reserves stock at checkout "with a TTL that releases itself if payment
 * never confirms", and `reservationExpiry` computes the date. Nothing was making
 * it happen. A reservation whose `expires_at` has passed still counts against
 * availability, so one abandoned checkout on the last unit of a product takes it
 * off sale **permanently** — and during a festive rush, dozens do.
 *
 * That is the failure this job exists to prevent, and it is worth naming
 * precisely because it is invisible: nothing errors, nothing alerts, the product
 * page simply says "out of stock" for an item sitting on a shelf.
 *
 * WHAT ONE SWEEP DOES, PER ORDER, IN THIS ORDER
 *
 *   1. Move the order `pending_payment → payment_failed` through the machine.
 *      Through it, never around it: the release and the recovery message are
 *      §43.3's own effects on that transition, and reaching them any other way
 *      would be inventing policy.
 *   2. Release the stock reservations.
 *   3. Mark the attempt `abandoned` — **not** `failed`. Nothing went wrong; the
 *      customer left. A wave of abandonment is a checkout problem and a wave of
 *      failures is a gateway problem, and §31.3 should be able to tell them apart.
 *
 * THE GRACE WINDOW IS NOT SLACK
 *
 * `isReleasable` waits `release_grace_seconds` past expiry, and this job inherits
 * it. A customer paying at T+29:58 produces a webhook that may land at T+30:03 —
 * after expiry. Releasing on the stroke of the TTL would release the stock of a
 * **paid** order.
 *
 * The webhook still wins on its own merits, because this job only ever touches
 * orders still in `pending_payment` and a captured payment has already moved them
 * out. The grace is a second line of defence, and the reason both exist is that
 * this particular race sells the same unit twice.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/checkout/src/ttl.ts — the policy, and `ordersDueForRelease`
 * @see apps/backend/src/api/hooks/razorpay/route.ts — the other end of the race
 */

/**
 * How many orders one run will sweep.
 *
 * Bounded, and oldest-first inside `staleAttempts`, so a backlog drains
 * deterministically. An unbounded sweep after an outage would try to process
 * every abandoned checkout in one transaction, time out, and retry the same head
 * of the queue forever — a backlog that never clears while looking busy.
 */
const BATCH_SIZE = 100

export default async function reservationTtlSweeper(
  container: MedusaContainer,
): Promise<void> {
  const logger = container.resolve('logger')

  const payments: PaymentsModuleService = container.resolve(PAYMENTS_MODULE)
  const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)
  const lifecycle: OrderLifecycleModuleService = container.resolve(ORDER_LIFECYCLE_MODULE)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

  const now = new Date()

  /**
   * The cut-off, computed from the policy rather than hard-coded here.
   *
   * `staleAttempts` filters on `created_at` rather than on a stored `expires_at`,
   * which is a deliberate simplification worth stating: the attempt row does not
   * carry an expiry, the *reservation* does, and every prepaid attempt gets the
   * same TTL. Deriving the cut-off from `DEFAULT_TTL_POLICY` keeps one source for
   * the window — change the policy and both the reservation and this sweep move
   * together.
   *
   * If per-order TTLs ever become a thing (a longer window for a high-value EMI
   * checkout, say), this is the line that has to stop being a single cut-off and
   * start reading `stock_reservation.expires_at` through `ordersDueForRelease`.
   */
  const cutoffMs =
    now.getTime() -
    DEFAULT_TTL_POLICY.prepaid_ttl_minutes * 60_000 -
    DEFAULT_TTL_POLICY.release_grace_seconds * 1_000

  const stale = await payments.staleAttempts({
    olderThan: new Date(cutoffMs),
    limit: BATCH_SIZE,
  })

  if (stale.length === 0) return

  let released = 0
  let skipped = 0

  for (const attempt of stale) {
    /* ── 1. Ask the machine ─────────────────────────────────────────────── */

    const [record] = await lifecycle.listOrderLifecycles({ order_id: attempt.order_id })

    if (record === undefined) {
      // An attempt with no lifecycle row. Left alone rather than guessed at: it
      // is a data fault, and abandoning the attempt would hide it.
      logger.warn(
        `[ttl-sweeper] order ${attempt.order_id} has a stale attempt but no lifecycle record; leaving it.`,
      )
      skipped += 1
      continue
    }

    if (record.lifecycle_state !== 'pending_payment') {
      /* Already moved — almost always because the payment landed inside the grace
       * window, which is precisely the case the grace exists for. The attempt row
       * is the thing out of step, not the order, so it is settled and left.
       *
       * `settleAttempt`'s compare-and-swap makes this safe: if the webhook has
       * already marked it captured, this returns false and changes nothing. */
      await payments.settleAttempt({
        attemptId: attempt.id,
        status: 'abandoned',
        razorpayPaymentId: null,
        failureReason: null,
        at: now,
      })
      skipped += 1
      continue
    }

    const outcome = transition({
      state: record.lifecycle_state as OrderLifecycleState,
      event: ORDER_EVENTS.PAYMENT_FAILED,
      context: {
        orderId: attempt.order_id,
        hasPersonalisedLine: record.has_personalised_line,
        proofRoundsUsed: record.proof_rounds_used,
        chaseAttemptsMade: record.chase_attempts_made,
        // No webhook, no signature. `payment_failed` needs none — only
        // `payment_confirmed` is guarded on it (§43.4), which is the asymmetry
        // that matters: a timeout may fail an order, and nothing but Razorpay
        // may pay for one.
        paymentSignatureVerified: false,
      },
      actor: { role: ACTOR_ROLES.SYSTEM, id: 'reservation-ttl-sweeper' },
      occurredAt: now.toISOString(),
    })

    if (!outcome.ok) {
      logger.warn(
        `[ttl-sweeper] machine refused payment_failed on ${attempt.order_id} ` +
          `from ${record.lifecycle_state}: ${outcome.code}. Leaving the reservation held.`,
      )
      skipped += 1
      continue
    }

    /* Same write order as every other transition site, for the reason set out in
     * the transition endpoint (OQ11): the lifecycle row cannot join compliance's
     * transaction across the §4.2 boundary. State first, so the surviving failure
     * is an order that moved with no audit row rather than a recovery email for
     * an order still sitting in `pending_payment`. */

    const applied = await lifecycle.applyTransition({
      id: record.id,
      expectedState: outcome.from,
      nextState: outcome.to,
      incrementProofRound: false,
      resetChaseAttempts: false,
    })

    if (applied === null) {
      // Lost the race with the webhook. Correct outcome: the payment won, and the
      // stock stays held for an order that is now paid.
      skipped += 1
      continue
    }

    /* ── 2. Release the stock ───────────────────────────────────────────── *
     *
     * After the state moved, not before. Releasing first would leave a window in
     * which the order says `pending_payment` and holds nothing — and a checkout
     * arriving in that window could sell the unit while the first order is still
     * nominally alive.
     *
     * `releaseReservations` is idempotent (it only ever touches `held` rows), so
     * a crash between the transition and here is recovered by the next sweep. */

    const releasedDemands = await catalogue.releaseReservations(attempt.order_id)

    /* ── 3. Abandoned, not failed ───────────────────────────────────────── */

    await payments.settleAttempt({
      attemptId: attempt.id,
      status: 'abandoned',
      razorpayPaymentId: null,
      failureReason: null,
      at: now,
    })

    await compliance.recordTransition({
      audit: {
        actor_id: 'reservation-ttl-sweeper',
        actor_role: 'system',
        action: 'order_transitioned',
        entity_type: 'order',
        entity_id: attempt.order_id,
        before: { lifecycle_state: outcome.from },
        after: {
          lifecycle_state: outcome.to,
          event: ORDER_EVENTS.PAYMENT_FAILED,
          effects: outcome.effects,
          released_variants: releasedDemands.length,
        },
        ip: null,
        occurred_at: now,
        reason:
          `Reservation TTL of ${String(DEFAULT_TTL_POLICY.prepaid_ttl_minutes)} minutes elapsed ` +
          `with no payment outcome (§27.2). Stock released; the cart and its personalisation are ` +
          `preserved for the §18.2 recovery link.`,
      },
      /* The machine's effects, queued rather than performed — including
       * `trigger_payment_recovery`, which is how §18.2's promise that the cart is
       * never lost actually reaches the customer.
       *
       * `release_stock_reservation` is queued too even though the release has
       * already happened above. That looks like double work and is not: the
       * handler is idempotent by construction, and the alternative — filtering it
       * out here — would mean this job silently disagreeing with the machine
       * about what a transition owes. An effect the machine named is an effect
       * that gets a row. */
      effects: outcome.effects.map((topic) => ({
        topic,
        payload: {
          order_id: attempt.order_id,
          from: outcome.from,
          to: outcome.to,
          event: ORDER_EVENTS.PAYMENT_FAILED,
          actor_role: ACTOR_ROLES.SYSTEM,
          actor_id: 'reservation-ttl-sweeper',
          occurred_at: now.toISOString(),
          cause: 'reservation_ttl_expired',
        },
        available_at: now,
      })),
    })

    released += 1
  }

  logger.info(
    `[ttl-sweeper] ${String(stale.length)} stale attempts — ` +
      `${String(released)} released, ${String(skipped)} left alone.`,
  )
}

export const config = {
  name: 'reservation-ttl-sweeper',
  /**
   * Every two minutes.
   *
   * Frequent enough that the effective hold is the TTL plus a couple of minutes
   * rather than the TTL plus an hour — which matters on the last unit of a
   * bestseller, the case this job exists for. Not every minute, because the
   * outbox dispatcher already runs then and there is no reason for both to wake
   * on the same tick; and because the query is a partial-index lookup that
   * returns nothing on an idle store, so the cost of the interval is close to
   * zero either way.
   */
  schedule: '*/2 * * * *',
}
