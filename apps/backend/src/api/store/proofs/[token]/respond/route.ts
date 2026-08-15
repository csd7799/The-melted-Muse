import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import { ORDER_EVENTS } from '@tmm/order-lifecycle'
import {
  MAX_PROOF_ROUNDS,
  PROOF_STATUSES,
  TOKEN_PURPOSES,
  buildEscalation,
  decideChangeRequest,
  statusAfterChangeRequest,
} from '@tmm/proofing'

import { COMPLIANCE_MODULE } from '../../../../../modules/compliance'
import { PROOFING_MODULE } from '../../../../../modules/proofing'
import type ComplianceModuleService from '../../../../../modules/compliance/service'
import type ProofingModuleService from '../../../../../modules/proofing/service'

/**
 * `POST /store/proofs/:token/respond` — roadmap **E5.6** and **E5.7**.
 *
 * The customer approves, or asks for a change. **The only unauthenticated
 * endpoint in this system that moves an order.**
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS ROUTE DECIDES: NOTHING
 *
 * Every judgement here belongs to a tested pure function and the route is the
 * plumbing between them:
 *
 *   `verifyProofToken`     — may this link act at all, and what to say if not
 *   `decideChangeRequest`  — a new round, an escalation, or a refusal (§37.3)
 *   the lifecycle machine  — whether the order may actually move (§43.3)
 *
 * The last of those is reached the same way every other state change is: through
 * an **outbox effect**, never by writing `lifecycle_state` here. D4 is
 * unambiguous — `POST /admin/orders/:id/transition` is the only legal writer and
 * "no screen writes the column". An unauthenticated route is the last place that
 * rule should bend.
 *
 * THE THREE-STEP ORDER IS LOAD-BEARING
 *
 *   1. **Burn the token** (conditional on `consumed_at IS NULL`).
 *   2. **Move the proof** (conditional on its current status).
 *   3. **Audit, and owe the lifecycle event.**
 *
 * Step 1 first, because it is the narrowest gate and the only one that is
 * genuinely racy in practice: a customer double-clicking Approve fires two
 * requests that both *verify*, since verification is a read. Exactly one wins the
 * conditional UPDATE. Without that, two approvals could both reach step 3 and the
 * order would owe two `proof_approved` events.
 *
 * If the process dies between 1 and 2, the surviving state is a burnt token on an
 * undecided proof — the customer is told the link was used and support can resend.
 * The opposite order fails worse: a decided proof with a live token, which a
 * forwarded email can then decide *again*, differently.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing, DECISIONS.md C1, D4, D6, §37.3, §43.3
 */

/**
 * The body, as `packages/contracts/openapi.yaml` has published it since Sprint 0:
 * `response` and `change_request_text`, with the same 1000-character bound
 * `MAX_CHANGE_REQUEST_CHARACTERS` enforces.
 *
 * §43.4 makes the contract the source of truth, so these are the contract's names
 * rather than nicer ones. A route that invented `decision` and `change_request`
 * would have been a divergence for every client to discover.
 */
type RespondBody = {
  response?: unknown
  change_request_text?: unknown
}

const RESPONSES = ['approve', 'request_change'] as const
type ProofResponse = (typeof RESPONSES)[number]

function statusForRefusal(code: string): number {
  switch (code) {
    case 'token_invalid':
      return 404
    case 'token_expired':
    case 'token_consumed':
      return 410
    case 'token_wrong_purpose':
      return 403
    case 'proof_not_actionable':
    case 'change_request_empty':
    case 'change_request_too_long':
      return 409
    default:
      return 400
  }
}

export async function POST(
  req: MedusaRequest<RespondBody>,
  res: MedusaResponse,
): Promise<void> {
  const token = req.params['token']
  const proofId = typeof req.query['p'] === 'string' ? req.query['p'] : undefined
  const { response: decision, change_request_text: changeRequest } = req.body ?? {}

  if (token === undefined || token.length === 0 || proofId === undefined || proofId.length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      'This link is incomplete. Use it exactly as it was sent rather than retyping it.',
    )
  }

  if (typeof decision !== 'string' || !RESPONSES.includes(decision as ProofResponse)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`response\` must be one of: ${RESPONSES.join(', ')}.`,
    )
  }

  if (changeRequest !== undefined && typeof changeRequest !== 'string') {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`change_request_text` must be a string.',
    )
  }

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const now = new Date()
  const ipHeader = req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? null
  const ip = typeof ipHeader === 'string' ? (ipHeader.split(',')[0]?.trim() ?? null) : null

  /* ── Verify ───────────────────────────────────────────────────────────── */

  const { verification, proofId: resolvedId, tokenId } = await proofing.verifyToken({
    proofId,
    presented: token,
    expectedPurpose: TOKEN_PURPOSES.PROOF_DECISION,
    now,
  })

  if (!verification.ok) {
    res.status(statusForRefusal(verification.code)).json({
      code: verification.code,
      message: verification.message,
      request_id: req.requestId,
    })
    return
  }

  if (resolvedId === null || tokenId === null) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, 'A verified token resolved no proof.')
  }

  const [proof] = await proofing.listProofs({ id: resolvedId })

  if (proof === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Proof \`${resolvedId}\` no longer exists.`)
  }

  /* ── Decide, for a change request, BEFORE burning anything ────────────── *
   *
   * A refused change request — empty, or over the character limit — must not cost
   * the customer their link. So the validation happens first and the token is only
   * burnt once there is a decision worth recording.                            */

  const roundsUsed = await roundsUsedFor(proofing, proof.order_id)

  const outcome =
    decision === 'request_change'
      ? decideChangeRequest({
          status: proof.status as typeof PROOF_STATUSES.SENT,
          roundsUsed,
          text: typeof changeRequest === 'string' ? changeRequest : '',
        })
      : null

  if (outcome?.kind === 'refuse') {
    res.status(statusForRefusal(outcome.code)).json({
      code: outcome.code,
      message: outcome.message,
      request_id: req.requestId,
    })
    return
  }

  /* ── 1. Burn the token ────────────────────────────────────────────────── */

  const burnt = await proofing.consumeToken({ tokenId, at: now, ip })

  if (!burnt) {
    // Lost the double-click race. The other request is recording the decision.
    res.status(409).json({
      code: 'token_consumed',
      message:
        'This link has just been used — most likely by a second click on the same button. Your ' +
        'decision is recorded; nothing has been lost.',
      request_id: req.requestId,
    })
    return
  }

  /* ── 2. Move the proof ───────────────────────────────────────────────── */

  const nextStatus =
    decision === 'approve'
      ? PROOF_STATUSES.APPROVED
      : outcome?.kind === 'escalate'
        ? PROOF_STATUSES.ESCALATED
        : statusAfterChangeRequest()

  const moved = await proofing.decideProof({
    id: proof.id,
    from: PROOF_STATUSES.SENT,
    to: nextStatus,
    // §30.1's actor vocabulary. The customer acted; the token is the evidence
    // that it was them, and `proof_token.consumed_from_ip` is where that lives.
    respondedBy: 'customer',
    respondedAt: now,
    ...(outcome?.kind === 'new_round' || outcome?.kind === 'escalate'
      ? { changeRequestText: outcome.text }
      : {}),
  })

  if (moved === null) {
    // The proof moved between verification and here — staff recorded a decision
    // on the customer's behalf, most likely. The token is burnt, which is correct:
    // it was a live link to a decision that has now been made.
    res.status(409).json({
      code: 'proof_not_actionable',
      message:
        'This proof was decided by someone else a moment ago. If that is a surprise, contact us — ' +
        'it is worth sorting out by message rather than by clicking again.',
      request_id: req.requestId,
    })
    return
  }

  /* ── 3. Audit, and owe the lifecycle event ───────────────────────────── *
   *
   * The event, not the state. `guardProofRoundsRemaining` and every other guard
   * in §43.3 get their say when the dispatcher fires this — which is the point:
   * this route has no business deciding whether an order may move, only that the
   * customer said what they said.                                              */

  const event =
    decision === 'approve'
      ? ORDER_EVENTS.PROOF_APPROVED
      : ORDER_EVENTS.PROOF_CHANGE_REQUESTED

  await compliance.recordTransition({
    audit: {
      actor_id: 'customer',
      actor_role: 'customer',
      action: decision === 'approve' ? 'proof_approved_by_customer' : 'proof_change_requested',
      entity_type: 'proof',
      entity_id: proof.id,
      before: { status: PROOF_STATUSES.SENT, round: proof.round },
      after: {
        status: nextStatus,
        order_id: proof.order_id,
        event,
        rounds_used: roundsUsed,
        escalated: outcome?.kind === 'escalate',
      },
      ip,
      occurred_at: now,
      ...(outcome?.kind === 'new_round' || outcome?.kind === 'escalate'
        ? { reason: outcome.text }
        : {}),
    },
    effects: [
      {
        topic: event,
        payload: {
          order_id: proof.order_id,
          proof_id: proof.id,
          order_line_item_id: proof.order_line_item_id,
          round: proof.round,
          occurred_at: now.toISOString(),
        },
        available_at: now,
      },
    ],
  })

  /* ── §37.3's other half: a bound produces work, not just a refusal ───── */

  if (outcome?.kind === 'escalate') {
    const escalation = buildEscalation({
      proofId: proof.id,
      orderId: proof.order_id,
      outcome,
      raisedAt: now.toISOString(),
    })

    await proofing.createProofEscalations([
      {
        proof_id: escalation.proofId,
        order_id: escalation.orderId,
        rounds_used: escalation.roundsUsed,
        reason: escalation.reason,
        customer_text: escalation.customerText,
        raised_at: new Date(escalation.raisedAt),
        due_at: new Date(escalation.dueAt),
        status: 'open',
      },
    ])
  }

  res.status(200).json({
    proof_id: proof.id,
    status: nextStatus,
    ...(outcome?.kind === 'new_round'
      ? {
          next_round: outcome.nextRound,
          rounds_remaining: outcome.remainingAfter,
          message:
            'Thank you — we have your changes and will send a fresh proof shortly. ' +
            `This is round ${outcome.nextRound} of ${MAX_PROOF_ROUNDS}.`,
        }
      : {}),
    ...(outcome?.kind === 'escalate'
      ? {
          escalated: true,
          message:
            'Thank you — we have your note. Three proofs have not got this right, so rather than ' +
            'send a fourth we will call you. Someone will be in touch within a day.',
        }
      : {}),
    ...(decision === 'approve'
      ? {
          message:
            'Approved — thank you. Production begins now, and we will email you when it ships.',
        }
      : {}),
  })
}

/**
 * Proof rounds consumed on this order.
 *
 * Derived from the order's proofs rather than read from
 * `order_lifecycle.proof_rounds_used`, because that column lives in another module
 * and §4.2 makes a cross-module read a service call — which this route would then
 * need a second resolve for, on the unauthenticated path, to answer a question
 * this module's own rows already answer.
 *
 * The two can differ by design and the difference does not matter here: a
 * two-line order has two proofs at round 2 while the order has consumed one round.
 * `decideChangeRequest` is being asked "has this customer used up their rounds",
 * and the highest round any of their proofs has reached is the honest answer to
 * that. The **authoritative** bound is still `guardProofRoundsRemaining`, which the
 * outbox effect above submits to.
 */
async function roundsUsedFor(
  proofing: ProofingModuleService,
  orderId: string,
): Promise<number> {
  const rows = await proofing.listProofs({ order_id: orderId })
  return rows.reduce((max, row) => Math.max(max, row.round), 0)
}
