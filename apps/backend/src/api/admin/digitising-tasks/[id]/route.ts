import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  ALL_DIGITISING_STATUSES,
  ARTEFACT_FORMATS,
  ARTEFACT_TYPES,
  DIGITISING_STATUSES,
  canMoveDigitising,
  type DigitisingStatus,
} from '@tmm/proofing'
import { CAPABILITIES } from '@tmm/rbac'

import { requireCapability } from '../../../../lib/admin-guard'
import { COMPLIANCE_MODULE } from '../../../../modules/compliance'
import { PROOFING_MODULE } from '../../../../modules/proofing'
import type ComplianceModuleService from '../../../../modules/compliance/service'
import type ProofingModuleService from '../../../../modules/proofing/service'

/**
 * `POST /admin/digitising-tasks/:id` — move a digitising task along.
 *
 * Roadmap **E5.3**, decision **D3**. The manual step §14.3 assumed away.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE TEDDY LINE NEEDS AN ENDPOINT AND THE MUG DOES NOT
 *
 * D3: *no renderer can generate a stitch file.* An embroidery machine consumes
 * DST/PES/EXP emitted by licensed digitising software driven by a person who
 * decides stitch direction, density, underlay and pull compensation. A printed
 * line's artefact appears when `artefact.generate` runs; an embroidered line's
 * appears when somebody uploads one and somebody else agrees it matches the
 * approved proof.
 *
 * So this route is the whole production path for one of the three artefact types,
 * and every transition it permits is `DIGITISING_TRANSITIONS`' — asked, never
 * re-derived. A `switch` here would be a second state machine over the same rows.
 *
 * THE ONE ASYMMETRY WORTH DEFENDING
 *
 * Resubmission is **unbounded**, unlike §37.3's three customer rounds. That is
 * deliberate and stated in the model: a supplier we are paying is not in the
 * customer's position, and capping their attempts would leave the order with no
 * production path rather than with a difficult conversation. `due_at` is what
 * keeps unbounded from meaning indefinite.
 *
 * WHAT ACCEPTANCE ACTUALLY IS
 *
 * It is the only check between a digitised file and a stitched teddy nobody
 * approved — because the teddy proof is a *rendered simulation* (D3's stated
 * consequence), so there is no file-to-file comparison available. §36.2 step 8's
 * QC compares the physical stitch-out to the approved proof; this is the
 * checkpoint before that, and `acceptDigitisedArtefact` writes both halves in one
 * transaction so an accepted file and an open task cannot coexist.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/artefact.ts, DECISIONS.md D3, §14.3, risk R2
 */

type TaskBody = {
  status?: unknown
  assigned_to?: unknown
  storage_key?: unknown
  format?: unknown
  size_bytes?: unknown
  rejection_reason?: unknown
  brief?: unknown
}

const STITCH_FORMATS = ARTEFACT_FORMATS[ARTEFACT_TYPES.EMBROIDERY_STITCH]

export async function POST(
  req: AuthenticatedMedusaRequest<TaskBody>,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.UPLOAD_EMBROIDERY_FILE)
  if (actor === null) return

  const taskId = req.params['id']
  if (taskId === undefined || taskId.length === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'A digitising task id is required.')
  }

  const body = req.body ?? {}
  const nextStatus = body.status

  if (
    typeof nextStatus !== 'string' ||
    !ALL_DIGITISING_STATUSES.includes(nextStatus as DigitisingStatus)
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`status\` must be one of: ${ALL_DIGITISING_STATUSES.join(', ')}.`,
    )
  }

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const [task] = await proofing.listDigitisingTasks({ id: taskId })

  if (task === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Digitising task \`${taskId}\` does not exist.`)
  }

  const from = task.status as DigitisingStatus
  const to = nextStatus as DigitisingStatus

  /* The machine decides, not this route.
   *
   * `DIGITISING_TRANSITIONS` is a table for the reason `@tmm/order-lifecycle`
   * gives at length: a switch statement hides the rows that are *missing*, and a
   * table can be walked by a test. */
  if (!canMoveDigitising(from, to)) {
    res.status(409).json({
      code: 'digitising_transition_illegal',
      message:
        `A digitising task cannot move from \`${from}\` to \`${to}\`. ` +
        (from === DIGITISING_STATUSES.ACCEPTED || from === DIGITISING_STATUSES.ABANDONED
          ? 'That status is terminal — an accepted file is versioned into `production_artefact` and a ' +
            'new one is a new version, not a reopened task.'
          : `Legal moves from here: ${legalMovesFrom(from)}.`),
      request_id: req.requestId,
    })
    return
  }

  const now = new Date()
  const patch: Record<string, unknown> = { id: taskId, status: to }
  let artefactId: string | null = null

  switch (to) {
    case DIGITISING_STATUSES.AWAITING_SUPPLIER: {
      const assignee = body.assigned_to
      if (typeof assignee !== 'string' || assignee.trim().length === 0) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          '`assigned_to` is required to hand a task to a supplier. R2 is the risk that no supplier ' +
            'exists yet; an assignment with no assignee would hide that behind a status change.',
        )
      }
      patch['assigned_to'] = assignee.trim()
      if (typeof body.brief === 'string') patch['brief'] = body.brief.trim()
      break
    }

    case DIGITISING_STATUSES.SUBMITTED: {
      /* The upload. Creates the artefact row at the next version, unaccepted.
       *
       * `origin: 'upload'` is not a parameter — a stitch file has no other origin,
       * and `decideArtefactWrite` plus the `production_artefact_origin_matches_type`
       * CHECK both refuse a rendered one. Passing it explicitly here keeps the call
       * readable next to the constraint that enforces it.                        */
      const storageKey = body.storage_key
      const format = body.format

      if (typeof storageKey !== 'string' || storageKey.trim().length === 0) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          '`storage_key` is required on a submission — the task moves to `submitted` because a file ' +
            'arrived, and a submission with no file is a status nobody can check.',
        )
      }

      if (typeof format !== 'string' || !STITCH_FORMATS.includes(format)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `\`format\` must be one of: ${STITCH_FORMATS.join(', ')}. Which one is the machine's ` +
            'decision, not ours — Tajima reads DST, Brother reads PES, Melco reads EXP — which is ' +
            'why all three are permitted and none is a default.',
        )
      }

      if (body.size_bytes !== undefined && typeof body.size_bytes !== 'number') {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, '`size_bytes` must be a number.')
      }

      const written = await proofing.recordArtefact({
        order_id: task.order_id,
        order_line_item_id: task.order_line_item_id,
        proof_id: task.source_proof_id,
        artefactType: ARTEFACT_TYPES.EMBROIDERY_STITCH,
        storage_key: storageKey.trim(),
        format,
        // A stitch file has no DPI and no ICC profile — it has a thread palette.
        // Null rather than zero, which would read as a measured value.
        dpi: null,
        colour_profile: null,
        origin: 'upload',
        generated_by: task.assigned_to ?? actor.id,
        generated_at: now,
        ...(typeof body.size_bytes === 'number' ? { size_bytes: body.size_bytes } : {}),
        // A submission arriving after production started is refused by
        // `decideArtefactWrite`; the flag is read from the line rather than
        // assumed, and E7 owns that read. Until then a task in flight is by
        // definition pre-production — an embroidered line cannot reach
        // `in_production` without an accepted artefact, which is this endpoint.
        productionStarted: false,
      })

      if (!written.ok) {
        res.status(409).json({
          code: written.code,
          message: written.message,
          request_id: req.requestId,
        })
        return
      }

      artefactId = written.id
      break
    }

    case DIGITISING_STATUSES.ACCEPTED: {
      /* Acceptance needs a file to accept. The task's most recent unaccepted
       * artefact is it — found rather than passed, because a caller naming an
       * artefact id could accept a file belonging to a different line. */
      const candidates = await proofing.listProductionArtefacts({
        order_line_item_id: task.order_line_item_id,
      })

      const latest = candidates
        .filter((row) => !row.accepted)
        .reduce<(typeof candidates)[number] | undefined>(
          (best, row) => (best === undefined || row.version > best.version ? row : best),
          undefined,
        )

      if (latest === undefined) {
        res.status(409).json({
          code: 'digitising_nothing_to_accept',
          message:
            'This task has no unaccepted artefact. Either the file was never submitted, or it has ' +
            'already been accepted — and an accepted task with no output is a line the production ' +
            'board believes is ready and cannot make, which a CHECK refuses outright.',
          request_id: req.requestId,
        })
        return
      }

      // Both rows in one transaction: an accepted file with an open task gets
      // digitised twice, and a closed task with an unaccepted file is a line the
      // board cannot make and cannot see why.
      await proofing.acceptDigitisedArtefact({
        taskId,
        artefactId: latest.id,
        at: now,
      })

      artefactId = latest.id
      break
    }

    case DIGITISING_STATUSES.REJECTED: {
      const reason = body.rejection_reason
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          '`rejection_reason` is required. It is the instruction for attempt two — "the underlay ' +
            'shows through the satin on the descender" — and without it a supplier is being told to ' +
            'guess again.',
        )
      }
      patch['rejection_reason'] = reason.trim()
      patch['resolved_at'] = null
      break
    }

    case DIGITISING_STATUSES.UNASSIGNED:
      // Reassignment. The queue should show it as ours again, so the assignee is
      // cleared — a CHECK refuses an unassigned task that still names one.
      patch['assigned_to'] = null
      break

    case DIGITISING_STATUSES.ABANDONED:
      patch['resolved_at'] = now
      break
  }

  // `acceptDigitisedArtefact` already wrote the task; anything else patches here.
  if (to !== DIGITISING_STATUSES.ACCEPTED) {
    await proofing.updateDigitisingTasks(patch)
  }

  await compliance.recordTransition({
    audit: {
      actor_id: actor.id,
      actor_role: actor.role,
      action: 'digitising_task_moved',
      entity_type: 'digitising_task',
      entity_id: taskId,
      before: { status: from, assigned_to: task.assigned_to },
      after: {
        status: to,
        order_id: task.order_id,
        order_line_item_id: task.order_line_item_id,
        source_proof_id: task.source_proof_id,
        ...(artefactId === null ? {} : { artefact_id: artefactId }),
      },
      ip: ipOf(req),
      occurred_at: now,
      ...(typeof body.rejection_reason === 'string'
        ? { reason: body.rejection_reason.trim() }
        : {}),
    },
    // No lifecycle effect. An accepted stitch file does not move the order —
    // `production_started` is a separate, deliberate transition through the one
    // endpoint allowed to write that column (D4).
    effects: [],
  })

  res.status(200).json({
    task_id: taskId,
    from,
    to,
    ...(artefactId === null ? {} : { artefact_id: artefactId }),
    request_id: req.requestId,
  })
}

function legalMovesFrom(status: DigitisingStatus): string {
  return ALL_DIGITISING_STATUSES.filter((candidate) => canMoveDigitising(status, candidate)).join(
    ', ',
  )
}

function ipOf(req: AuthenticatedMedusaRequest): string | null {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string') return forwarded.split(',')[0]?.trim() ?? null
  return req.socket.remoteAddress ?? null
}
