import { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  ACTOR_ROLES,
  ALL_ORDER_EVENTS,
  EFFECTS,
  ORDER_EVENTS,
  transition,
  type ActorRole,
  type OrderEvent,
  type OrderLifecycleState,
  type TransitionOutcome,
} from '@tmm/order-lifecycle'

import { COMPLIANCE_MODULE } from '../../../../../modules/compliance'
import { ORDER_LIFECYCLE_MODULE } from '../../../../../modules/order-lifecycle'
import type ComplianceModuleService from '../../../../../modules/compliance/service'
import type OrderLifecycleModuleService from '../../../../../modules/order-lifecycle/service'

/**
 * `POST /admin/orders/:id/transition`
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONLY LEGAL WRITER OF `lifecycle_state` — `DECISIONS.md` D4
 *
 * No other route, screen, script or migration writes that column. Everything
 * that wants to move an order calls this, and this calls the pure machine in
 * `@tmm/order-lifecycle`.
 *
 * **The body carries an EVENT, never a target state.** §43.3's closing bullet:
 *
 *   "No administrative override that skips a state. If an exception is genuinely
 *    needed, it is a transition with a reason code, so it appears in the data. A
 *    button that silently jumps an order to shipped destroys the reliability of
 *    every operational metric in §34."
 *
 * A `state` field is therefore absent from the schema rather than validated —
 * a body that cannot express a target state cannot be used to force one, and the
 * contract parity test in `packages/contracts` asserts it stays that way.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Everything decided here is decided by the machine: what is legal, who may
 * cause it, what it triggers. This route reads a row, asks, and writes what it
 * is told — including on a refusal, which is audited too (§43.3).
 *
 * @see packages/order-lifecycle — the machine, exhaustively tested
 * @see packages/contracts/openapi.yaml — the published contract
 */

/** The events a human may request. `checkout_submitted` creates an order; it is not a transition. */
const REQUESTABLE_EVENTS: readonly OrderEvent[] = ALL_ORDER_EVENTS.filter(
  (event) => event !== ORDER_EVENTS.CHECKOUT_SUBMITTED,
)

type TransitionBody = {
  event?: unknown
  reason?: unknown
}

/**
 * Map the authenticated admin user onto one of §30.1's roles.
 *
 * **Defaults to `staff`, the least privileged role**, when the user carries no
 * role claim. D6 puts role claims on the identity provider; until E8 wires them,
 * an unclaimed user should be able to do the least, not the most — the failure
 * mode of the opposite default is a junior account starting production runs.
 *
 * Tracked as OQ12 in `docs/archive/OPEN_QUESTIONS.md`.
 */
function actorRoleOf(req: AuthenticatedMedusaRequest): ActorRole {
  const claimed = (req.auth_context.app_metadata as Record<string, unknown> | undefined)?.[
    'role'
  ]
  const known = Object.values(ACTOR_ROLES) as string[]
  return typeof claimed === 'string' && known.includes(claimed)
    ? (claimed as ActorRole)
    : ACTOR_ROLES.STAFF
}

/** HTTP status for a refusal. Authorisation is 403; a guard that said no is 409. */
function statusForRefusal(code: string): number {
  return code === 'not_authorised' ? 403 : 409
}

/**
 * The one effect this route performs itself rather than queueing.
 *
 * `increment_proof_round` is a write to a column three lines away, in the same
 * module, that a guard in the very next request will read. Sending it round the
 * outbox would buy nothing and cost correctness: the counter would lag the state
 * by up to a dispatcher tick, and §37.3's three-round bound would be enforceable
 * only approximately. Everything else — anything that touches money, a file, a
 * queue, a customer's phone — goes to the outbox.
 */
const PERFORMED_INLINE: readonly string[] = [EFFECTS.INCREMENT_PROOF_ROUND]

/** §43.4's key namespace for this endpoint. See `models/idempotency-key.ts`. */
const IDEMPOTENCY_SCOPE = 'order_transition'

/**
 * How long a claimed-but-unfinished key blocks its own retry.
 *
 * Set well above this endpoint's worst realistic duration — it reads one row,
 * calls a pure function and writes three rows — so a claim still held after two
 * minutes means the process died rather than that it is being slow.
 */
const IDEMPOTENCY_RECLAIM_SECONDS = 120

export async function POST(
  req: AuthenticatedMedusaRequest<TransitionBody>,
  res: MedusaResponse,
): Promise<void> {
  const orderId = req.params['id']
  if (orderId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Order id is required.')
  }

  /* ── Validate the request ───────────────────────────────────────────────── */

  const { event, reason } = req.body ?? {}

  if (typeof event !== 'string' || !REQUESTABLE_EVENTS.includes(event as OrderEvent)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`event\` must be one of: ${REQUESTABLE_EVENTS.join(', ')}.`,
    )
  }
  if (reason !== undefined && typeof reason !== 'string') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`reason` must be a string.')
  }

  const lifecycleService: OrderLifecycleModuleService = req.scope.resolve(
    ORDER_LIFECYCLE_MODULE,
  )
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  /* ── Idempotency (§43.4, OQ14) ──────────────────────────────────────────── *
   *
   * REQUIRED, because `packages/contracts/openapi.yaml` has always said so:
   * `IdempotencyKey` is declared `required: true`, 16–128 characters, described
   * as "mandatory on anything that moves money or stock". The contract was right
   * and the implementation was the part out of step — this route accepted
   * anything and deduplicated nothing.
   *
   * Rejecting the request when the header is absent is the only honest reading.
   * Accepting it silently would leave callers believing they had replay
   * protection the contract promised them and the server never provided.        */

  const rawKey = req.headers['idempotency-key']
  const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : ''

  if (idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`Idempotency-Key` is required and must be 16–128 characters (§43.4). ' +
        'Generate one per intent — a UUID is fine — and reuse it when retrying that same intent.',
    )
  }

  const claim = await compliance.beginIdempotent({
    scope: IDEMPOTENCY_SCOPE,
    key: idempotencyKey,
    now: new Date(),
    reclaimAfterSeconds: IDEMPOTENCY_RECLAIM_SECONDS,
  })

  if (claim.outcome === 'replay') {
    // Indistinguishable from the original, including its status — a replayed
    // refusal must not come back as a success.
    res.status(claim.response.status).json(claim.response.body)
    return
  }

  if (claim.outcome === 'in_flight') {
    res.status(409).json({
      code: 'request_in_progress',
      message:
        'An identical request carrying this Idempotency-Key is still running. ' +
        'Wait for it rather than retrying — retrying is what this header exists to make safe.',
      request_id: req.requestId,
    })
    return
  }

  /**
   * Send, and remember what was sent so a retry replays it.
   *
   * Every exit path below the claim goes through here. A refusal is a completed
   * request as much as a success is: retrying it would only re-refuse it, and
   * the first "no" is the one with the evidential timestamp.
   */
  const respond = async (status: number, body: Record<string, unknown>): Promise<void> => {
    await compliance.completeIdempotent({
      scope: IDEMPOTENCY_SCOPE,
      key: idempotencyKey,
      response: { status, body },
    })
    res.status(status).json(body)
  }

  try {
    await handleTransition({
      req,
      respond,
      orderId,
      event: event as OrderEvent,
      ...(reason === undefined ? {} : { reason }),
      lifecycleService,
      compliance,
    })
  } catch (error) {
    // An unexpected failure is retryable, so the claim must not outlive it —
    // otherwise the caller waits out the reclaim window before it may try
    // again, and a 500 that cannot be retried for two minutes is worse than the
    // 500. A *refusal* is not this path; refusals complete normally above.
    await compliance.abandonIdempotent({
      scope: IDEMPOTENCY_SCOPE,
      key: idempotencyKey,
    })
    throw error
  }
}

/** The transition itself, once replay protection has let it through. */
async function handleTransition(input: {
  req: AuthenticatedMedusaRequest<TransitionBody>
  respond: (status: number, body: Record<string, unknown>) => Promise<void>
  orderId: string
  event: OrderEvent
  reason?: string
  lifecycleService: OrderLifecycleModuleService
  compliance: ComplianceModuleService
}): Promise<void> {
  const { req, respond, orderId, event, reason, lifecycleService, compliance } = input

  /* ── Read the stored state (§43.3: stored, never derived) ───────────────── */

  const [record] = await lifecycleService.listOrderLifecycles({ order_id: orderId })

  if (record === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order \`${orderId}\` has no lifecycle record. Orders acquire one at checkout; one that lacks it was not created through the checkout path.`,
    )
  }

  /* ── Ask the machine ────────────────────────────────────────────────────── */

  const occurredAt = new Date()
  const actor = { role: actorRoleOf(req), id: req.auth_context?.actor_id ?? 'unknown' }

  const outcome: TransitionOutcome = transition({
    state: record.lifecycle_state as OrderLifecycleState,
    event: event as OrderEvent,
    context: {
      orderId,
      hasPersonalisedLine: record.has_personalised_line,
      proofRoundsUsed: record.proof_rounds_used,
      chaseAttemptsMade: record.chase_attempts_made,
      // A transition requested through the admin is not a payment webhook, so
      // it carries no signature. The guard on `payment_confirmed` therefore
      // refuses it here — which is correct: money confirmations arrive from
      // Razorpay (§43.4), never from a person clicking a button.
      paymentSignatureVerified: false,
    },
    actor,
    occurredAt: occurredAt.toISOString(),
    ...(reason === undefined ? {} : { reason }),
  })

  const ip = req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? null

  /* ── A refusal: audit it, owe nothing, stop ─────────────────────────────── */

  if (!outcome.ok) {
    await compliance.recordTransition({
      audit: {
        actor_id: actor.id,
        actor_role: actor.role,
        action: 'order_transition_refused',
        entity_type: 'order',
        entity_id: orderId,
        before: { lifecycle_state: outcome.from },
        // Nothing moved, so there is no "after" state — but the attempt is the
        // evidence §43.3 asks for, and the refusal code is the part that matters
        // three weeks later when a customer asks why they could not cancel.
        after: {
          lifecycle_state: outcome.from,
          event,
          refusal_code: outcome.code,
          refused: true,
        },
        ip: typeof ip === 'string' ? ip : null,
        occurred_at: occurredAt,
        ...(reason === undefined ? {} : { reason }),
      },
      // A transition that did not happen owes nothing. This empty array is the
      // reason a refusal cannot leak an effect.
      effects: [],
    })

    await respond(statusForRefusal(outcome.code), {
      code: outcome.code,
      message: outcome.message,
      request_id: req.requestId,
    })
    return
  }

  /* ── Persist the new state and the counters the guards read ─────────────── *
   *
   * WRITE ORDER IS LOAD-BEARING — see OQ11.
   *
   * Three rows change here: `order_lifecycle` (this module), `audit_log` and
   * `outbox` (compliance). The last two commit atomically with each other;
   * the first cannot join them, because a transaction does not cross the module
   * boundary §4.2 draws and D2 accepts as the price of a modular monolith.
   *
   * So one ordering has to be chosen, and this is the safe one. If the process
   * dies between the two writes, the order has moved with no audit row and no
   * queued effects — recoverable, and detectable as a lifecycle row whose
   * `updated_at` has no matching `audit_log` entry.
   *
   * The opposite order fails the other way: effects queued and dispatched for a
   * transition that never happened, i.e. a refund paid on an order still sitting
   * in `paid`. Money moving without a state change is the one outcome worth
   * ordering the entire write path around.                                     */

  const applied = await lifecycleService.applyTransition({
    id: record.id,
    // The state the machine's answer is an answer *about*. If the row has moved
    // since it was read, this write must not land — see OQ14 and the method's
    // own comment.
    expectedState: outcome.from,
    nextState: outcome.to,
    incrementProofRound: outcome.effects.includes(EFFECTS.INCREMENT_PROOF_ROUND),
    // A new proof starts a new response window, so the chase counter belongs to
    // the proof rather than to the order. See OQ4 — §43.3 does not say this, and
    // the alternative reading penalises the customer who engaged twice.
    resetChaseAttempts: event === ORDER_EVENTS.PROOF_SENT,
  })

  if (applied === null) {
    /* Lost the race. Something moved this order between the read and the write,
     * so the machine's answer describes a state the order is no longer in, and
     * applying it would silently overwrite whatever happened in between.
     *
     * Nothing was written: no state change, no audit row, no queued effect. The
     * caller is told to look again rather than to retry blindly — and if it is
     * carrying an Idempotency-Key, this refusal is what that key now replays,
     * because a retry under the same key must not produce a different answer.
     * A caller that genuinely wants a fresh attempt issues a fresh key. */
    await respond(409, {
      code: 'state_changed_concurrently',
      message:
        `This order was no longer in \`${outcome.from}\` when the change was applied — ` +
        'another request moved it first. Nothing was written. Re-read the order and decide again.',
      request_id: req.requestId,
    })
    return
  }

  /* ── Audit the move and queue what it owes, in one transaction (I4) ─────── */

  const queued = outcome.effects.filter((effect) => !PERFORMED_INLINE.includes(effect))

  await compliance.recordTransition({
    audit: {
      actor_id: actor.id,
      actor_role: actor.role,
      action: 'order_transitioned',
      entity_type: 'order',
      entity_id: orderId,
      before: { lifecycle_state: outcome.from },
      after: {
        lifecycle_state: outcome.to,
        event,
        effects: outcome.effects,
        queued_effects: queued,
      },
      ip: typeof ip === 'string' ? ip : null,
      occurred_at: occurredAt,
      ...(reason === undefined ? {} : { reason }),
    },
    effects: queued.map((topic) => ({
      topic,
      // A payload, never a reference — the handler must see the transition as it
      // was, not as the order looks whenever the dispatcher gets to it. Nothing
      // here is §19-redactable: ids, states, roles and timestamps only.
      payload: {
        order_id: orderId,
        from: outcome.from,
        to: outcome.to,
        event,
        actor_role: actor.role,
        actor_id: actor.id,
        occurred_at: occurredAt.toISOString(),
        ...(reason === undefined ? {} : { reason }),
      },
      // Due immediately. §43.3's delayed effects — the 24h and 72h chases —
      // will set this forward instead of booking a separate scheduler entry
      // that can disagree with the database.
      available_at: occurredAt,
    })),
  })

  /* The effects are now OWED, durably, rather than merely reported. The
   * dispatcher in src/jobs/outbox-dispatcher.ts performs the ones that have a
   * handler and leaves the rest pending and visible. `queued_effects` is
   * returned separately from `effects` so a caller can tell "the machine said
   * this" from "a row exists that guarantees it happens". */
  await respond(200, {
    from: outcome.from,
    to: outcome.to,
    effects: outcome.effects,
    queued_effects: queued,
    proof_rounds_used: applied.proof_rounds_used,
  })
}
