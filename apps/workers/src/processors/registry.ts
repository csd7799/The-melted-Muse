/**
 * Job name → processor.
 *
 * Every processor in this file is a declared stub, and that is the honest state
 * of Sprint 0: the queue, the policies, the payload contracts and the shutdown
 * behaviour are real and tested; the work itself belongs to the sprints named
 * against each entry. A stub that throws `JobNotImplementedError` is preferable
 * to an absent registration in both directions — an unregistered job
 * dead-letters with "no processor", which reads like an infrastructure fault,
 * whereas this reads like the truth and carries the roadmap item that fixes it.
 *
 * The registry is exhaustive by type (`Record<JobName, …>`), so a job added to
 * `names.ts` does not compile until somebody has decided who runs it.
 */

import { JOB_NAMES, type JobName } from '../jobs/names.ts'
import type { JobProcessor } from '../queue/port.ts'

/**
 * Thrown by a processor that exists but has not been built.
 *
 * Distinct from an ordinary failure on purpose: retrying it is pointless, and
 * the boot-time summary counts these so the log says how much of the worker
 * tier is real rather than implying all of it is.
 */
export class JobNotImplementedError extends Error {
  readonly job: JobName
  readonly roadmapItem: string

  constructor(job: JobName, roadmapItem: string) {
    super(
      `Job \`${job}\` is registered but not implemented. It arrives with roadmap item ${roadmapItem}.`,
    )
    this.name = 'JobNotImplementedError'
    this.job = job
    this.roadmapItem = roadmapItem
  }
}

/** Populated by `pending()` as the table below is built. See `unimplementedJobs()`. */
const PENDING_JOBS = new Set<JobName>()

function pending(job: JobName, roadmapItem: string): JobProcessor {
  PENDING_JOBS.add(job)
  return () => Promise.reject(new JobNotImplementedError(job, roadmapItem))
}

export const PROCESSORS: Record<JobName, JobProcessor> = {
  [JOB_NAMES.UPLOAD_SCAN]: pending(JOB_NAMES.UPLOAD_SCAN, 'E4.4 (§14.4 malware scan)'),
  [JOB_NAMES.UPLOAD_MODERATE]: pending(JOB_NAMES.UPLOAD_MODERATE, 'I5 (pre-moderation)'),
  [JOB_NAMES.RENDER_PREVIEW]: pending(JOB_NAMES.RENDER_PREVIEW, 'E4.5 (preview render)'),
  [JOB_NAMES.ARTEFACT_GENERATE]: pending(
    JOB_NAMES.ARTEFACT_GENERATE,
    'E5.3 (production artefact, D3)',
  ),
  // NOT unimplemented elsewhere — this one already runs, in the wrong tier.
  // `apps/backend/src/jobs/outbox-dispatcher.ts` drains `outbox` every minute as
  // a Medusa scheduled job, built when OQ11 was resolved. §2 puts outbox
  // dispatch in the worker tier, so this entry is where it belongs eventually,
  // and the move is a Sprint 4 decision rather than something to do here: it is
  // only worth making when the effect handlers exist and their throughput
  // actually justifies a separate process. Until then the backend job is the
  // single owner, and registering a second drainer would mean two processes
  // claiming the same rows. Recorded as OQ15.
  [JOB_NAMES.OUTBOX_DISPATCH]: pending(
    JOB_NAMES.OUTBOX_DISPATCH,
    'E7 / I4 — currently owned by apps/backend/src/jobs/outbox-dispatcher.ts, see OQ15',
  ),
  [JOB_NAMES.MESSAGING_SEND]: pending(JOB_NAMES.MESSAGING_SEND, 'E8.2 (notification layer)'),
  [JOB_NAMES.PROOF_CHASE]: pending(JOB_NAMES.PROOF_CHASE, 'E5.6 (C1 chase schedule)'),
  [JOB_NAMES.INDEX_SYNC]: pending(JOB_NAMES.INDEX_SYNC, 'G8 (search index sync)'),
  [JOB_NAMES.INDEX_RECONCILE]: pending(JOB_NAMES.INDEX_RECONCILE, 'G8 (nightly reconcile)'),
  [JOB_NAMES.REPORT_GENERATE]: pending(JOB_NAMES.REPORT_GENERATE, 'E9 (§34 reporting)'),
  [JOB_NAMES.RETENTION_PURGE]: pending(JOB_NAMES.RETENTION_PURGE, 'E9 (§30.3 retention)'),
}

/**
 * Job names whose processor is still a stub. Empty is the goal.
 *
 * Recorded as the table is built rather than inferred from the functions
 * afterwards — inferring it would mean guessing from a function's shape, and a
 * real processor that happened to take no arguments would be miscounted as
 * missing. The boot log prints this, so `npm run dev` states plainly how much of
 * the worker tier exists.
 */
export function unimplementedJobs(): readonly JobName[] {
  return Object.freeze([...PENDING_JOBS]) as readonly JobName[]
}
