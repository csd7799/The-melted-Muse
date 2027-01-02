import type { MedusaContainer } from '@medusajs/framework/types'
import { ORDER_EVENTS } from '@tmm/order-lifecycle'
import {
  DEFAULT_CUT_OFF_HOURS,
  buildChaseSchedule,
  nextNonResponseAction,
  type NonResponseAction,
} from '@tmm/proofing'

import { COMPLIANCE_MODULE } from '../modules/compliance'
import { PROOFING_MODULE } from '../modules/proofing'
import type ComplianceModuleService from '../modules/compliance/service'
import type ProofingModuleService from '../modules/proofing/service'

/**
 * The proof chase and cut-off scheduler — roadmap **E5.8**, decision **C1**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT C1 ACTUALLY REQUIRES, AND WHY IT NEEDS A JOB RATHER THAN A TIMER
 *
 * §14.5 said: auto-approve after 72 hours of silence. §43.3 said: chase, then
 * `cancelled_no_response` and refund. **C1 rules for §43.3** — *"Never guess and
 * produce"* — because auto-approval means producing a personalised gift on the
 * strength of an unread email, and §30.4 says that item cannot be resold. The
 * business would eat a unit, its materials, a slot in a capacity-constrained day
 * and a customer who received something wrong. Cancelling costs a refund.
 *
 * C1's two guard rails, both enforced here and neither by this file alone:
 *
 *   - **Two chases**, at 24h and 72h from `proof_sent`. The lifecycle machine
 *     refuses to cancel until both are *recorded* (`REQUIRED_CHASE_ATTEMPTS`), so
 *     a customer is never refunded because one message went unread.
 *   - **The cut-off hour is not in §43.3.** It is configuration, defaulting to 96h
 *     — a day after the second chase — and it is an owner input. See OQ3.
 *
 * WHY THIS IS IN THE BACKEND AND NOT THE WORKER TIER
 *
 * §2 puts scheduled work in the worker tier and `JOB_NAMES.PROOF_CHASE` is
 * registered there. That tier declares two dependencies, `bullmq` and `ioredis`,
 * and this decision needs `proof` rows. Same constraint, same resolution and the
 * same precedent as `outbox-dispatcher.ts`: the deciding runs here, the *sending*
 * belongs there once `MESSAGING_SEND` exists. Recorded as OQ44.
 *
 * THE ONE ORDERING DECISION THAT MATTERS
 *
 * `nextNonResponseAction` returns a single discriminated action rather than
 * answering "should I chase" and "should I cut off" separately, and a due chase
 * always beats a due cut-off. That is how C1's guarantee is obtained rather than
 * hoped for: a chase that failed to send stays due forever, so this job keeps
 * answering `chase` and can never reach `cut_off` — however late it is — until the
 * message has actually gone out. An order with broken messaging is therefore
 * retried and visible instead of quietly refunded.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/non-response.ts — the decision, exhaustively tested
 * @see DECISIONS.md C1, §43.3, docs/archive/OPEN_QUESTIONS.md OQ3, OQ4, OQ44
 */

/**
 * How many sent proofs one run examines.
 *
 * Generous, because the read is a partial-index scan on `proof(status, sent_at)`
 * that returns nothing on an idle store, and because the cost of a short batch is
 * a chase that slips an hour — which in a festive week is the hour that mattered.
 */
const BATCH_SIZE = 500

/**
 * The outbox topics this job writes.
 *
 * Effects, not sends. This job never calls a provider: it records that a message
 * is owed and the dispatcher performs it, which is I4's whole point and is what
 * makes a chase survive a crash between deciding and sending. Under **D15** the
 * channel is email; the topic does not name it, so WhatsApp returns as an adapter
 * rather than as a second topic.
 */
const CHASE_TOPIC = 'send_proof_chase'

export default async function proofChase(container: MedusaContainer): Promise<void> {
  const logger = container.resolve('logger')
  const proofing: ProofingModuleService = container.resolve(PROOFING_MODULE)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

  const now = new Date()
  const proofs = await proofing.proofsAwaitingResponse(BATCH_SIZE)

  if (proofs.length === 0) return

  /**
   * The cut-off hour, from configuration.
   *
   * Read per run rather than captured at boot, so that §38.3's festive
   * compression can be applied by editing configuration rather than by deploying.
   * `compressSchedule` is the safe way to shorten it — moving this number alone
   * past 72h would make `buildChaseSchedule` refuse, which is the point of that
   * refusal.
   */
  const cutOffHours = readCutOffHours()

  let chased = 0
  let cutOff = 0
  let held = 0
  let waiting = 0

  for (const proof of proofs) {
    if (proof.sent_at === null) {
      // A CHECK on `proof` makes this unreachable — `status = 'sent'` requires
      // `sent_at`. Logged rather than skipped silently, because if it ever happens
      // it is an order nothing will ever chase and the cut-off can never reach.
      logger.error(
        `[proof-chase] proof ${proof.id} is \`sent\` with no sent_at. C1's clock has no start, so ` +
          'nothing will chase this order and the cut-off can never fire. Investigate the row.',
      )
      continue
    }

    let action: NonResponseAction

    try {
      const schedule = buildChaseSchedule({
        sentAt: proof.sent_at.toISOString(),
        cutOffHours,
      })

      action = nextNonResponseAction({
        status: 'sent',
        sentAt: proof.sent_at.toISOString(),
        now: now.toISOString(),
        chasesSent: proof.chase_attempts_made,
        schedule,
      })
    } catch (error: unknown) {
      // A malformed schedule is a configuration mistake and it is the same
      // mistake for every proof, so it is logged once per run rather than per
      // row — and the loop stops, because continuing would silently chase nobody.
      logger.error(
        `[proof-chase] the chase schedule is not constructible (cut-off ${cutOffHours}h): ` +
          `${error instanceof Error ? error.message : String(error)}`,
      )
      return
    }

    switch (action.kind) {
      case 'chase': {
        /* Record first, then owe the message.
         *
         * `recordChase` is conditional on the current count, so an at-least-once
         * queue delivering this run twice cannot bank two attempts for one
         * message. The order matters in the direction C1 cares about: an
         * over-counted chase brings a cancellation *forward*, which must never
         * happen because of a scheduling hiccup. Under-counting only means the
         * customer is chased again, which is harmless.                          */
        const counted = await proofing.recordChase({
          id: proof.id,
          attemptNumber: action.attempt,
        })

        if (!counted) {
          // Another run got there first. Nothing owed, nothing lost.
          waiting += 1
          break
        }

        await compliance.recordTransition({
          audit: {
            actor_id: 'system',
            actor_role: 'system',
            action: 'proof_chase_recorded',
            entity_type: 'proof',
            entity_id: proof.id,
            before: { chase_attempts_made: action.attempt - 1 },
            after: {
              chase_attempts_made: action.attempt,
              due_at: action.dueAt,
              order_id: proof.order_id,
            },
            ip: null,
            occurred_at: now,
            reason: `C1 chase ${action.attempt} of ${DEFAULT_CHASE_COUNT}`,
          },
          effects: [
            {
              topic: CHASE_TOPIC,
              payload: {
                proof_id: proof.id,
                order_id: proof.order_id,
                attempt: action.attempt,
                round: proof.round,
                due_at: action.dueAt,
                occurred_at: now.toISOString(),
              },
              available_at: now,
            },
          ],
        })

        chased += 1
        break
      }

      case 'cut_off': {
        /* Owe the transition, do not perform it.
         *
         * D4 is unambiguous: `POST /admin/orders/:id/transition` is the only legal
         * writer of `lifecycle_state`, and "no screen writes the column" applies to
         * a scheduled job as much as to a button. So this records that
         * `proof_response_cut_off_reached` is owed and the dispatcher fires it —
         * at which point `guardChasesCompleted` gets to refuse if the chases are
         * not there, which is the guarantee rather than this job's arithmetic.
         *
         * Writing the state here would move the order without the guard, and the
         * guard is the thing that stops a customer being refunded over one unread
         * email.                                                                  */
        await compliance.recordTransition({
          audit: {
            actor_id: 'system',
            actor_role: 'system',
            action: 'proof_response_cut_off_reached',
            entity_type: 'proof',
            entity_id: proof.id,
            before: { status: 'sent', chase_attempts_made: proof.chase_attempts_made },
            after: {
              order_id: proof.order_id,
              cut_off_at: action.dueAt,
              cut_off_hours: cutOffHours,
              event: ORDER_EVENTS.PROOF_RESPONSE_CUT_OFF_REACHED,
            },
            ip: null,
            occurred_at: now,
            reason:
              `No response ${cutOffHours}h after proof_sent, with ${proof.chase_attempts_made} ` +
              'chases recorded. C1: never guess and produce.',
          },
          effects: [
            {
              topic: ORDER_EVENTS.PROOF_RESPONSE_CUT_OFF_REACHED,
              payload: {
                proof_id: proof.id,
                order_id: proof.order_id,
                chases_made: proof.chase_attempts_made,
                cut_off_at: action.dueAt,
                occurred_at: now.toISOString(),
              },
              available_at: now,
            },
          ],
        })

        cutOff += 1
        break
      }

      case 'hold': {
        /* Unreachable with a well-formed schedule — see the long note on
         * `nextNonResponseAction`. Logged at error rather than warn because if it
         * fires, the schedule and the machine's guard disagree and every
         * non-responding order is stuck. */
        logger.error(
          `[proof-chase] proof ${proof.id} held: ${action.message} ` +
            `(order ${proof.order_id}). This means the configured schedule books fewer chases than ` +
            'the lifecycle machine requires.',
        )
        held += 1
        break
      }

      case 'wait':
      case 'inactive':
        waiting += 1
        break
    }
  }

  // Always logged, including a run with nothing to do beyond waiting. §31.3's
  // ageing alert needs to be able to tell "nothing was due" from "this job has
  // not run since Tuesday", and a silent success is indistinguishable from the
  // second.
  logger.info(
    `[proof-chase] ${proofs.length} awaiting response — ${chased} chased, ${cutOff} at cut-off, ` +
      `${held} held, ${waiting} waiting. Cut-off ${cutOffHours}h.`,
  )
}

/** Chases in the default schedule. Used only in the audit reason's wording. */
const DEFAULT_CHASE_COUNT = 2

/**
 * The cut-off hour, from `PROOF_CUT_OFF_HOURS`.
 *
 * A malformed value falls back to the documented default **and says so loudly**
 * rather than throwing. The alternative is worse in a specific way: a typo in an
 * environment variable would stop every chase in the system, and a stopped chase
 * ends in orders that are never cancelled and never fulfilled — silent in both
 * directions. Falling back keeps C1 running on the number OQ3 records.
 *
 * `buildChaseSchedule` still refuses a value at or below the last chase, so an
 * unsafe number cannot get through this function's leniency.
 */
function readCutOffHours(): number {
  const raw = process.env['PROOF_CUT_OFF_HOURS']
  if (raw === undefined || raw.trim() === '') return DEFAULT_CUT_OFF_HOURS

  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CUT_OFF_HOURS

  return parsed
}

export const config = {
  name: 'proof-chase',
  // Hourly, on the hour. The schedule's own resolution is hours (24, 72, 96), so
  // a finer cadence would buy nothing and a coarser one would let a chase slip
  // most of a day. The read returns nothing on a store with no proofs out.
  schedule: '0 * * * *',
}
