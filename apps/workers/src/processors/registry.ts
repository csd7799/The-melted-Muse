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
  // NOT unimplemented elsewhere — like `outbox.dispatch` below, these two
  // already run, in the wrong tier. E4.3 built §14.4's eight-step pipeline and
  // drives it from `apps/backend/src/jobs/asset-pipeline.ts`, because this
  // service has no database access: it is a queue, a policy table, payload
  // contracts and a shutdown path, and nothing that can read a `design_asset`
  // row. Giving it one means an ORM connection, a second migration consumer and
  // a decision about whether the worker owns Medusa modules or talks to them
  // over HTTP — a real design, not a side effect of shipping the pipeline.
  //
  // The move is cheap when it happens: `advanceAsset` takes narrow structural
  // types rather than a Medusa container, so it relocates unchanged. Recorded
  // as **OQ34**, alongside OQ15 which is the same trade for the outbox.
  //
  // Registering a second driver now would mean two processes claiming the same
  // assets, and step 6 costs money per image.
  [JOB_NAMES.UPLOAD_SCAN]: pending(
    JOB_NAMES.UPLOAD_SCAN,
    'E4.3 — implemented, currently owned by apps/backend/src/jobs/asset-pipeline.ts, see OQ34',
  ),
  [JOB_NAMES.UPLOAD_MODERATE]: pending(
    JOB_NAMES.UPLOAD_MODERATE,
    'I5 — implemented, currently owned by apps/backend/src/jobs/asset-pipeline.ts, see OQ34',
  ),
  [JOB_NAMES.RENDER_PREVIEW]: pending(JOB_NAMES.RENDER_PREVIEW, 'E4.5 (preview render)'),
  // E5 landed its rules, its schema and its HTTP surface; these three stay stubs,
  // and the reason is a real constraint rather than an omission. See the note
  // below `PROCESSORS` — OQ44.
  [JOB_NAMES.PROOF_RENDER]: pending(
    JOB_NAMES.PROOF_RENDER,
    'E5.2 (high-resolution proof render and auto-flagging) — blocked on OQ44',
  ),
  [JOB_NAMES.ARTEFACT_GENERATE]: pending(
    JOB_NAMES.ARTEFACT_GENERATE,
    'E5.3 (production artefact, D3) — blocked on OQ44',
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
  // NOT unimplemented elsewhere — like OUTBOX_DISPATCH above, this one already
  // runs, in the other tier. `apps/backend/src/jobs/proof-chase.ts` is a Medusa
  // scheduled job that decides and records each chase and each cut-off, for the
  // same reason and on the same precedent (OQ15): the decision needs the `proof`
  // rows, and this tier has no database. This entry is where the *send* belongs
  // once MESSAGING_SEND exists — the backend job will then enqueue rather than
  // mark. Recorded as OQ44.
  [JOB_NAMES.PROOF_CHASE]: pending(
    JOB_NAMES.PROOF_CHASE,
    'E5.8 — the schedule already runs in apps/backend/src/jobs/proof-chase.ts; this entry is the send, and arrives with E8.2/E11 messaging. See OQ44',
  ),
  // NOT unimplemented elsewhere — both of these already run, in the other tier,
  // exactly as OUTBOX_DISPATCH does above and for the same reason (OQ15).
  // `apps/backend/src/jobs/search-index-sync.ts` reindexes every five minutes and
  // `search-index-reconcile.ts` does the §14 nightly full pass; both call
  // `apps/backend/src/lib/search/reindex.ts`, which is where the work actually
  // lives. §2 puts index sync in this tier, and moving it here needs the worker
  // process to hold database credentials and a Meilisearch key — the same step
  // OQ15 deferred, worth making when throughput justifies a second process rather
  // than before. Registering a second indexer now would mean two processes
  // writing the same documents.
  [JOB_NAMES.INDEX_SYNC]: pending(
    JOB_NAMES.INDEX_SYNC,
    'G8 — currently owned by apps/backend/src/jobs/search-index-sync.ts, see OQ15',
  ),
  [JOB_NAMES.INDEX_RECONCILE]: pending(
    JOB_NAMES.INDEX_RECONCILE,
    'G8 — currently owned by apps/backend/src/jobs/search-index-reconcile.ts, see OQ15',
  ),
  [JOB_NAMES.REPORT_GENERATE]: pending(JOB_NAMES.REPORT_GENERATE, 'E9 (§34 reporting)'),
  [JOB_NAMES.RETENTION_PURGE]: pending(JOB_NAMES.RETENTION_PURGE, 'E9 (§30.3 retention)'),
}

/* ========================================================================== *
 * WHY E5's PROCESSORS ARE STILL STUBS — open question OQ44
 *
 * E5 shipped its rules (`@tmm/proofing`, 256 tests), its schema (seven tables and
 * the constraints that make D3, §37.3 and §27.3 true at the database) and its HTTP
 * surface. `PROOF_RENDER` and `ARTEFACT_GENERATE` are still stubs here, and the
 * blocker is stated plainly rather than left to be discovered:
 *
 *   **This tier has no database.** `apps/workers/package.json` declares exactly
 *   two dependencies, `bullmq` and `ioredis`. Both of these jobs must read a
 *   `proof` row, hash its frozen snapshot, and write back a status, a render key
 *   and a flag set. Neither can be done from Redis.
 *
 * Adding a data layer here is an explicit, approved decision (DECISIONS.md's
 * standing rule on dependencies) and it is not a small one: it is a second
 * consumer of the schema, a second migration story, and a second place the module
 * boundaries in §4.2 have to be honoured. It also needs a rasteriser and an ICC
 * engine — `sharp`, or a headless renderer — which is the same kind of decision
 * again and the one that actually gates E5.2.
 *
 * The precedent for what to do meanwhile is already in this file, three entries
 * up: `OUTBOX_DISPATCH` is registered here and *runs* in the backend, recorded as
 * OQ15. `PROOF_CHASE` now follows it. That is the honest shape of this tier today
 * — the queue, the policies, the payload contracts and the shutdown behaviour are
 * real and tested; the CPU-bound work waits on a decision nobody has made yet.
 * ========================================================================== */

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
