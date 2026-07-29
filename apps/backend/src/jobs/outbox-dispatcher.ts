import type { MedusaContainer } from "@medusajs/framework/types"
import type { Effect } from "@tmm/order-lifecycle"

import { COMPLIANCE_MODULE } from "../modules/compliance"
import type ComplianceModuleService from "../modules/compliance/service"

/**
 * The outbox drain — improvement **I4**, open question **OQ11**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FIXES
 *
 * `POST /admin/orders/:id/transition` used to return the state machine's effects
 * to the caller and perform none of them. `refund_payment` came back in a JSON
 * body and the money stayed put. This job is the other half: the endpoint now
 * writes each effect to `outbox` in the same transaction as the audit row, and
 * this drains it.
 *
 * **The registry below is deliberately empty.** No effect has an implementation
 * yet — `refund_payment` needs E7's Razorpay integration, `lock_print_file`
 * needs E5's artefact store. That is fine and it is the point: an effect with no
 * handler is never claimed, so it sits `pending` with `attempts: 0` and is
 * reported on every run. Nothing is dropped, nothing is marked done that was not
 * done, and the day the handler lands the backlog dispatches itself.
 *
 * The rule this file exists to make true: **an effect the system owes is a row
 * in a table, not a value in a response body somebody may or may not have read.**
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** How many rows one run will claim. Small: this runs every minute. */
const BATCH_SIZE = 50

/** Attempts before a row is given up on and left for a human (§31.3 alerts). */
const MAX_ATTEMPTS = 8

/** Backoff ceiling. Beyond this, waiting longer helps nobody. */
const MAX_BACKOFF_SECONDS = 60 * 60

/**
 * Exponential, from one minute. Applied at claim time, so a dispatcher that
 * dies mid-handler still leaves the row on a sane schedule.
 */
function backoffSecondsFor(attempts: number): number {
  return Math.min(60 * 2 ** attempts, MAX_BACKOFF_SECONDS)
}

/**
 * A handler performs one effect. It must be **idempotent** (§43.4): it will be
 * called again after any failure, and after any crash between the call
 * succeeding and the row being marked `dispatched`. At-least-once is the
 * guarantee this design can give; exactly-once is not available and pretending
 * otherwise is how duplicate refunds happen.
 */
type EffectHandler = (
  payload: Record<string, unknown>,
  container: MedusaContainer
) => Promise<void>

/**
 * Effect name → implementation. Keyed by `Effect` so a typo does not compile and
 * a renamed effect breaks the build rather than silently stranding a queue.
 *
 * Empty by design — see the header. Handlers arrive with their epics:
 *
 *   reserve_stock_with_ttl, release_stock_reservation ...... E7 (§27.2)
 *   refund_payment ......................................... E7 (Razorpay)
 *   send_order_confirmation, send_tracking ................. E11 (§23.1)
 *   enqueue_proof_generation, start_proof_sla_clock ........ E5.2
 *   lock_print_file, freeze_design ......................... E5.1/E5.3
 *   consume_production_capacity ............................ E5.10
 */
const HANDLERS: Partial<Record<Effect, EffectHandler>> = {}

export default async function outboxDispatcher(
  container: MedusaContainer
): Promise<void> {
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
  const logger = container.resolve("logger") as {
    info: (message: string) => void
    warn: (message: string) => void
    error: (message: string) => void
  }

  const registered = Object.keys(HANDLERS)
  const now = new Date()

  /* ── Report what is owed but unimplemented ──────────────────────────────── *
   * Runs first and unconditionally. If this job only ever printed this line it
   * would still be earning its place: it is the difference between "we know we
   * owe three refunds" and finding out from the customer.                     */

  const pending = await compliance.countPendingOutboxByTopic()
  const unhandled = Object.entries(pending).filter(([topic]) => !registered.includes(topic))

  if (unhandled.length > 0) {
    const summary = unhandled.map(([topic, n]) => `${topic}×${n}`).join(", ")
    logger.warn(
      `[outbox] ${unhandled.reduce((total, [, n]) => total + n, 0)} effect(s) queued with ` +
        `no handler registered: ${summary}. These are recorded and will dispatch when the ` +
        `handler lands (OQ11). Nothing has been performed for them.`
    )
  }

  if (registered.length === 0) {
    return
  }

  /* ── Claim and drain ────────────────────────────────────────────────────── */

  const claimed = await compliance.claimDueOutbox({
    limit: BATCH_SIZE,
    now,
    // Claim-time backoff has to be chosen before we know the outcome, so it is
    // based on the attempt count the row is about to have.
    backoffSeconds: backoffSecondsFor(1),
    topics: registered,
  })

  if (claimed.length === 0) {
    return
  }

  let dispatched = 0
  let failed = 0
  let dead = 0

  for (const row of claimed) {
    const handler = HANDLERS[row.topic as Effect]

    // Cannot happen — the claim filtered on `registered` — but a handler
    // removed between the query and this loop should not throw past the batch.
    if (handler === undefined) {
      continue
    }

    try {
      await handler(row.payload, container)

      await compliance.updateOutboxes({
        id: row.id,
        status: "dispatched",
        dispatched_at: new Date(),
        last_error: null,
      })
      dispatched += 1
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)

      if (row.attempts >= MAX_ATTEMPTS) {
        await compliance.updateOutboxes({
          id: row.id,
          status: "dead",
          last_error: `Gave up after ${row.attempts} attempts. Last error: ${message}`,
        })
        dead += 1

        // A dead row is an unpaid refund or an unsent proof. It is louder than a
        // failure because nothing will retry it — §31.3 wires this to the owner.
        logger.error(
          `[outbox] ${row.topic} (${row.id}) is DEAD after ${row.attempts} attempts: ` +
            `${message}. This effect will NOT be retried and requires a human.`
        )
        continue
      }

      await compliance.updateOutboxes({
        id: row.id,
        // Stays pending. `available_at` was already pushed forward at claim time.
        status: "pending",
        last_error: message,
      })
      failed += 1
      logger.warn(
        `[outbox] ${row.topic} (${row.id}) failed on attempt ${row.attempts}, ` +
          `retrying in ${backoffSecondsFor(row.attempts)}s: ${message}`
      )
    }
  }

  logger.info(
    `[outbox] ${claimed.length} claimed — ${dispatched} dispatched, ${failed} retrying, ${dead} dead.`
  )
}

export const config = {
  name: "outbox-dispatcher",
  // Every minute. The latency floor for a refund is therefore ~60s, which is
  // well inside anything §23.1 or §36.1 promises a customer, and the query is a
  // partial-index lookup that returns nothing on an idle store.
  schedule: "* * * * *",
}
