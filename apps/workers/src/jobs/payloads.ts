/**
 * What each job is handed.
 *
 * Two rules govern every type below, and both are enforced by the compiler
 * rather than by review:
 *
 * 1. **A payload carries identifiers, never state.** `renderPreview` gets a
 *    `designId`, not a design. A queued job may sit for minutes; anything it
 *    copied in is stale by the time it runs, and a stale copy that looks
 *    authoritative is worse than a fetch. The processor reads current state.
 *
 * 2. **No payload carries a price.** This is risk R7 restated at the queue
 *    boundary — `packages/personalisation-core/src/pricing.ts` refuses to accept
 *    a price as input, and that defence is worth nothing if a job can smuggle
 *    one past it. The absence is asserted in `payloads.test.ts`, because an
 *    absence is exactly the kind of invariant that erodes without a test.
 */

import { JOB_NAMES, type JobName } from './names.ts'

/** Every payload carries the trace id of the request that caused it (§34). */
type Traced = {
  readonly correlationId: string
}

export type UploadScanPayload = Traced & {
  readonly uploadId: string
  /** Object-store key. The bytes stay in the store; the queue moves the pointer. */
  readonly objectKey: string
  readonly declaredContentType: string
  readonly sizeBytes: number
}

export type UploadModeratePayload = Traced & {
  readonly uploadId: string
  readonly objectKey: string
}

export type RenderPreviewPayload = Traced & {
  readonly designId: string
  /**
   * The hash the result is cached under (§6). Passed rather than recomputed so
   * that the cache key the storefront polled for and the one the worker writes
   * are provably the same string.
   */
  readonly designHash: string
}

export type ProofRenderPayload = Traced & {
  readonly proofId: string
  /**
   * `contentHash(snapshot)`, passed rather than recomputed — for the reason
   * `RenderPreviewPayload.designHash` gives, and one more. The processor reads the
   * snapshot from the row and hashes it: if the two disagree, the row changed
   * under the job, and rendering it would produce an image of artwork this job was
   * never asked about. The comparison is the guard, so the value has to travel.
   */
  readonly snapshotHash: string
  /** 1, 2 or 3. In the payload because the render stamps "Proof 2 of 3" onto the image. */
  readonly round: number
}

export type ArtefactGeneratePayload = Traced & {
  readonly orderId: string
  readonly orderLineId: string
  readonly designId: string
  /** DECISIONS.md D3. Embroidery is digitised manually, so that kind enqueues a task rather than a render. */
  readonly artefactKind: 'print_raster' | 'print_vector' | 'embroidery_stitch'
}

export type OutboxDispatchPayload = Traced & {
  /**
   * A single outbox row, not a batch. One row per job means one failure cannot
   * poison its neighbours, and the partial index on `outbox(status='pending')`
   * (§5.6) makes claiming them one at a time cheap.
   */
  readonly outboxId: string
}

export type MessagingSendPayload = Traced & {
  readonly notificationId: string
  readonly channel: 'email' | 'whatsapp'
  readonly templateKey: string
  /** §30.3 — the recipient is referenced by hash in logs; the processor resolves the address. */
  readonly recipientHash: string
}

export type ProofChasePayload = Traced & {
  readonly orderId: string
  readonly proofId: string
  /** DECISIONS.md C1 — the first chase at 24h, the second at 72h. There is no third. */
  readonly attemptNumber: 1 | 2
}

export type IndexSyncPayload = Traced & {
  readonly entityType: 'product' | 'variant' | 'collection' | 'tag'
  readonly entityId: string
  readonly operation: 'upsert' | 'delete'
}

export type IndexReconcilePayload = Traced & {
  /** Reconcile everything when absent. Named so a targeted reconcile is possible during an incident. */
  readonly entityType?: 'product' | 'variant' | 'collection' | 'tag'
}

export type ReportGeneratePayload = Traced & {
  readonly reportKey: string
  /** ISO dates. A report is over a period, and the period is an input — never `today` computed inside the job. */
  readonly fromDate: string
  readonly toDate: string
}

export type RetentionPurgePayload = Traced & {
  readonly policyKey: string
  /**
   * §30.3 asks for "a dry-run mode so the first purge is observed before it
   * deletes". Required rather than optional-defaulting-false: the safe value is
   * the one you get by accident, and with `exactOptionalPropertyTypes` an
   * omitted optional boolean is genuinely absent, not `false`. Making it
   * mandatory means deleting customer data is always something someone typed.
   */
  readonly dryRun: boolean
}

/** The payload each job name expects. The processor registry is typed against this map. */
export type JobPayloads = {
  [JOB_NAMES.UPLOAD_SCAN]: UploadScanPayload
  [JOB_NAMES.UPLOAD_MODERATE]: UploadModeratePayload
  [JOB_NAMES.RENDER_PREVIEW]: RenderPreviewPayload
  [JOB_NAMES.PROOF_RENDER]: ProofRenderPayload
  [JOB_NAMES.ARTEFACT_GENERATE]: ArtefactGeneratePayload
  [JOB_NAMES.OUTBOX_DISPATCH]: OutboxDispatchPayload
  [JOB_NAMES.MESSAGING_SEND]: MessagingSendPayload
  [JOB_NAMES.PROOF_CHASE]: ProofChasePayload
  [JOB_NAMES.INDEX_SYNC]: IndexSyncPayload
  [JOB_NAMES.INDEX_RECONCILE]: IndexReconcilePayload
  [JOB_NAMES.REPORT_GENERATE]: ReportGeneratePayload
  [JOB_NAMES.RETENTION_PURGE]: RetentionPurgePayload
}

export type PayloadOf<TName extends JobName> = JobPayloads[TName]
