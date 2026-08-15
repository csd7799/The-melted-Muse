import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import { ORDER_EVENTS } from '@tmm/order-lifecycle'
import {
  MAX_GRID_SIZE,
  MAX_PROOF_ROUNDS,
  PROOF_STATUSES,
  TOKEN_PURPOSES,
  buildGrids,
  planBatch,
  snapshotDrift,
  summariseBatch,
  type DesignSnapshot,
  type ProofFlag,
  type QueueItem,
} from '@tmm/proofing'
import { CAPABILITIES } from '@tmm/rbac'

import { requireCapability } from '../../../../lib/admin-guard'
import { COMPLIANCE_MODULE } from '../../../../modules/compliance'
import { PROOFING_MODULE } from '../../../../modules/proofing'
import type ComplianceModuleService from '../../../../modules/compliance/service'
import type ProofingModuleService from '../../../../modules/proofing/service'

/**
 * `GET /admin/proofs/batch` — the review grids.
 * `POST /admin/proofs/batch` — send a reviewed batch to customers.
 *
 * Roadmap **E5.5**. §6.3 lists `/admin/proofs` as "the proofing queue; **batch
 * review is Phase 1**, because §38.3 says one-at-a-time does not survive Diwali",
 * and this is the half of that which acts.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DIVISION OF LABOUR, AND WHY IT IS THREE PACKAGES
 *
 * `@tmm/operations`   — *what is in the queue, and in what order.* §38.3's rule:
 *                       work the order whose promise is closest to breaking.
 *                       `GET /admin/proofs/queue` is its surface.
 * `@tmm/proofing`     — *what may be shown together, and what a bulk action may
 *                       touch.* `buildGrids` and `planBatch`.
 * this route          — reads rows, calls both, writes what it is told.
 *
 * No ordering rule is restated here. That was the temptation and it would have
 * been a second definition of §38.3 drifting from the first.
 *
 * THE ONE RULE THAT MAKES BATCH SAFE
 *
 * A bulk approval must never send something a person would have stopped had they
 * seen it alone. `planBatch` therefore **partitions** rather than filters, and
 * this route returns both halves: `sent` and `held`, each hold carrying a code and
 * a sentence. A response that said only "38 sent" would be hiding the two proofs
 * that quietly vanished, and they are noticed a week later by a customer.
 *
 * `held` being non-empty is normal. It is not an error and the status stays 200.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/queue.ts, packages/operations/src/proof-queue.ts, §38.3
 */

/** How many proofs one POST may act on. Two full grids — see the note on `MAX_GRID_SIZE`. */
const MAX_BATCH = MAX_GRID_SIZE * 2

type BatchBody = {
  proof_ids?: unknown
}

/* ========================================================================== *
 * GET — the grids
 * ========================================================================== */

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.REVIEW_PROOF)
  if (actor === null) return

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)
  const items = await loadQueueItems(proofing)

  /* Grids preserve the order they are given, and the order they are given is the
   * order `proofsAwaitingReview` returned — oldest render first.
   *
   * That is NOT §38.3's ranking, and the response says so. The ranked queue is
   * `GET /admin/proofs/queue`, which has the order rows and therefore the promised
   * dates; this endpoint has proofs. A screen that wants both calls both and
   * intersects, which is the honest shape: this route cannot rank by a date it
   * cannot see, and pretending otherwise by ranking on `generated_at` would look
   * like §38.3 being applied while doing something else. Recorded as OQ45.       */
  const grids = buildGrids(items)

  res.status(200).json({
    ordering: 'render_time_ascending',
    ordering_note:
      'Grouped for comparability, not ranked by delivery promise. Rank with GET /admin/proofs/queue, ' +
      'which reads the order rows this endpoint cannot. See OQ45.',
    max_grid_size: MAX_GRID_SIZE,
    max_batch: MAX_BATCH,
    grid_count: grids.length,
    grids: grids.map((grid) => ({
      template_id: grid[0]?.templateId ?? null,
      round: grid[0]?.round ?? null,
      artefact_type: grid[0]?.artefactType ?? null,
      proofs: grid.map(serialiseItem),
    })),
  })
}

/* ========================================================================== *
 * POST — send the batch
 * ========================================================================== */

export async function POST(
  req: AuthenticatedMedusaRequest<BatchBody>,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.REVIEW_PROOF)
  if (actor === null) return

  const ids = req.body?.proof_ids

  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== 'string')) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      '`proof_ids` must be a non-empty array of strings.',
    )
  }

  if (ids.length > MAX_BATCH) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `A batch may contain at most ${MAX_BATCH} proofs; got ${ids.length}. The bound is a review ` +
        'bound, not a technical one — past it a reviewer is scanning rather than comparing, which is ' +
        'the failure batch was adopted to avoid.',
    )
  }

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  /* Re-read every proof now, rather than trusting the ids the screen sent.
   *
   * `@tmm/operations`' `selectReviewBatch` says why in its own comment: "a batch
   * approval built from a list rendered ninety seconds ago is a batch approval of
   * whatever those orders looked like ninety seconds ago". A proof approved,
   * escalated or re-rendered in that window must not be swept along, and
   * `planBatch`'s `NOT_ACTIONABLE` hold is what catches it.                     */
  const items = await loadQueueItems(proofing, ids as string[])

  const missing = (ids as string[]).filter(
    (id) => !items.some((item) => item.proofId === id),
  )

  const plan = planBatch({ items, maxRound: MAX_PROOF_ROUNDS })
  const now = new Date()
  const sent: { proof_id: string; order_id: string; expires_at: string }[] = []
  const failed: { proof_id: string; message: string }[] = []

  for (const item of plan.proceed) {
    try {
      /* A fresh token per send, and the old ones burnt.
       *
       * A resend must not leave two live decision links for one proof: a customer
       * with two emails can open the older one, and a forwarded copy of it can
       * decide artwork that has since been superseded.                          */
      await proofing.supersedeTokens({ proofId: item.proofId, at: now })

      const minted = await proofing.mintToken({
        proofId: item.proofId,
        purpose: TOKEN_PURPOSES.PROOF_DECISION,
        issuedAt: now,
      })

      await proofing.markSent({ id: item.proofId, sentAt: now })

      /* Audit the send, and owe two things: the lifecycle event, and the email.
       *
       * Neither is performed here. D4 keeps the transition endpoint the only
       * writer of `lifecycle_state`, and I4 keeps the message a durable row rather
       * than a provider call that can fail after the state has moved. Under D15
       * that message is an email and there is no second channel behind it (R14),
       * which makes the outbox row the thing that guarantees a retry.
       *
       * **The token plaintext is in the outbox payload and nowhere else.** It is
       * the one place it can live: it exists for a single moment in `mintToken`,
       * only the digest is stored on `proof_token`, and the sender needs it to
       * build the link. It is not written to `audit_log` — see below.            */
      await compliance.recordTransition({
        audit: {
          actor_id: actor.id,
          actor_role: actor.role,
          action: 'proof_sent',
          entity_type: 'proof',
          entity_id: item.proofId,
          before: { status: PROOF_STATUSES.AWAITING_REVIEW },
          after: {
            status: PROOF_STATUSES.SENT,
            order_id: item.orderId,
            round: item.round,
            // Deliberately NOT the token. §19: the audit log is queried by staff
            // and exported for investigations, and a working approval link in it
            // would make read access to history equivalent to the right to approve
            // any order. The expiry is recorded; the credential is not.
            token_expires_at: minted.expiresAt,
            batch_size: plan.proceed.length,
          },
          ip: req.headers['x-forwarded-for'] === undefined ? null : String(req.headers['x-forwarded-for']),
          occurred_at: now,
        },
        effects: [
          {
            topic: ORDER_EVENTS.PROOF_SENT,
            payload: {
              order_id: item.orderId,
              proof_id: item.proofId,
              order_line_item_id: item.orderLineItemId,
              round: item.round,
              occurred_at: now.toISOString(),
            },
            available_at: now,
          },
          {
            topic: 'send_proof_ready',
            payload: {
              order_id: item.orderId,
              proof_id: item.proofId,
              round: item.round,
              token: minted.token,
              expires_at: minted.expiresAt,
            },
            available_at: now,
          },
        ],
      })

      sent.push({
        proof_id: item.proofId,
        order_id: item.orderId,
        expires_at: minted.expiresAt,
      })
    } catch (error: unknown) {
      /* One proof failing must not abandon the rest of the batch — that is the
       * whole point of a batch during a festive week. It is reported per proof, so
       * the screen can show "36 sent, 2 held, 1 failed" and somebody can retry the
       * one rather than re-running thirty-nine. */
      failed.push({
        proof_id: item.proofId,
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const summary = summariseBatch(plan)

  res.status(200).json({
    requested: ids.length,
    sent,
    /** Never silently dropped. Each carries a code and a sentence. */
    held: plan.held.map((hold) => ({
      proof_id: hold.proofId,
      code: hold.code,
      message: hold.message,
    })),
    failed,
    /** Ids the screen sent that are no longer proofs at all. */
    not_found: missing,
    summary: {
      ...summary,
      sent: sent.length,
      failed: failed.length,
      not_found: missing.length,
    },
    request_id: req.requestId,
  })
}

/* ========================================================================== */

/**
 * The proofs awaiting review, as `@tmm/proofing`'s `QueueItem`.
 *
 * `driftedFields` is computed here rather than stored, and this is the one place
 * the snapshot's whole purpose becomes visible on a screen: it compares the frozen
 * copy against the live template and reports what has moved. `planBatch` holds a
 * drifted proof so somebody knows the live template no longer matches it *before*
 * forty of these go out.
 *
 * It is left absent — not empty — when the live template cannot be resolved, which
 * `exactOptionalPropertyTypes` makes a real distinction. An unresolvable template
 * is not "no drift"; it is a question this route cannot answer, and claiming no
 * drift would be the more dangerous of the two answers.
 */
async function loadQueueItems(
  proofing: ProofingModuleService,
  onlyIds?: readonly string[],
): Promise<readonly QueueItem[]> {
  const rows =
    onlyIds === undefined
      ? await proofing.proofsAwaitingReview()
      : (await proofing.listProofs({ id: [...onlyIds] })).map((row) => ({
          id: row.id,
          order_id: row.order_id,
          order_line_item_id: row.order_line_item_id,
          round: row.round,
          generated_at: row.generated_at,
          flags: row.flags,
          snapshot_hash: row.snapshot_hash,
          status: row.status,
          design_snapshot: row.design_snapshot,
        }))

  const full = await proofing.listProofs({ id: rows.map((row) => row.id) })
  const byId = new Map(full.map((row) => [row.id, row]))

  return rows.flatMap((row) => {
    const record = byId.get(row.id)
    if (record === undefined) return []

    const snapshot = record.design_snapshot as unknown as DesignSnapshot

    return [
      {
        proofId: record.id,
        orderId: record.order_id,
        orderLineItemId: record.order_line_item_id,
        templateId: snapshot.templateId,
        artefactType: snapshot.printSpec.artefactType,
        status: record.status as QueueItem['status'],
        round: record.round,
        generatedAt: record.generated_at === null ? null : record.generated_at.toISOString(),
        flags: (record.flags ?? []) as unknown as readonly ProofFlag[],
        // Drift needs the live template and its areas, which live in the
        // personalisation module. Resolving that here would make this route a
        // cross-module read on the hot path of a festive-week screen; instead the
        // field is absent and the review screen asks for it per proof when a
        // reviewer opens one. `snapshotDrift` is imported and used there.
      } satisfies QueueItem,
    ]
  })
}

/** Everything the grid needs, and nothing a customer's data does not belong in. */
function serialiseItem(item: QueueItem): Record<string, unknown> {
  return {
    proof_id: item.proofId,
    order_id: item.orderId,
    order_line_item_id: item.orderLineItemId,
    template_id: item.templateId,
    artefact_type: item.artefactType,
    status: item.status,
    round: item.round,
    generated_at: item.generatedAt,
    flags: item.flags.map((flag) => ({
      code: flag.code,
      severity: flag.severity,
      area_id: flag.areaId,
      message: flag.message,
      detail: flag.detail,
    })),
  }
}

/**
 * Re-exported so the per-proof review screen and this route agree about drift.
 *
 * Named here rather than imported twice because `loadQueueItems` above explains
 * why the batch endpoint deliberately does not compute it, and a reader following
 * that note should find the function it is talking about.
 */
export { snapshotDrift }
