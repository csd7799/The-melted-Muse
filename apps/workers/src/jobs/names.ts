/**
 * Every job this service will ever run, named once.
 *
 * TECHNICAL_ARCHITECTURE.md §2 gives the worker tier's remit verbatim:
 * "Rendering, print artefact, messaging, index sync, reports, retention purge,
 * outbox dispatch". §14.4 adds the upload scan and I5 adds pre-moderation.
 * That list is this file — a job that is not here does not exist, which is what
 * makes the policy table in `policies.ts` provably exhaustive.
 *
 * A frozen const object rather than a TypeScript `enum`: tsconfig.base.json sets
 * `erasableSyntaxOnly`, so `enum` does not compile. The derived union below is
 * what an enum would have given us, minus the runtime that Node cannot strip.
 */

export const JOB_NAMES = {
  /** §14.4 step 3, "non-negotiable" — ClamAV over a customer upload before anything else reads it. */
  UPLOAD_SCAN: 'upload.scan',
  /** Roadmap I5 — automated moderation ahead of the human queue (§30.3, §30.4). */
  UPLOAD_MODERATE: 'upload.moderate',
  /** The personalisation preview render. CPU-bound and bursty — the reason workers are a separate deployable (A2). */
  RENDER_PREVIEW: 'render.preview',
  /**
   * E5.2 — the high-resolution proof render, with §14.5's auto-flagging.
   *
   * Distinct from `RENDER_PREVIEW` and not a parameter on it. The preview is a
   * low-resolution composite for the studio, cached by design hash, and a failed
   * one degrades a screen. This one produces the artefact a customer approves and
   * a dispute is settled by: it renders at the template's DPI in its colour
   * profile, runs the flag pass, and blocks an order until it lands. Same word,
   * different job, different retry posture — see `policies.ts`.
   */
  PROOF_RENDER: 'proof.render',
  /** The production artefact: print raster, print vector or embroidery stitch file (DECISIONS.md D3). */
  ARTEFACT_GENERATE: 'artefact.generate',
  /** Roadmap I4 — drain the `outbox` table. The only thing that turns a committed domain write into an outbound message. */
  OUTBOX_DISPATCH: 'outbox.dispatch',
  /** Email and WhatsApp send, with the §23.2 frequency cap applied before the provider call. */
  MESSAGING_SEND: 'messaging.send',
  /** DECISIONS.md C1 — the proof chase at 24h and again at 72h. */
  PROOF_CHASE: 'proof.chase',
  /** Roadmap G8 — incremental search index sync from domain events. */
  INDEX_SYNC: 'index.sync',
  /** The nightly full reconcile that catches drift §5 calls out (the index is derived data). */
  INDEX_RECONCILE: 'index.reconcile',
  /** §34 operational and financial reports. */
  REPORT_GENERATE: 'report.generate',
  /** §30.3 — retention "enforced by an automated job, not by intention". */
  RETENTION_PURGE: 'retention.purge',
} as const

export type JobName = (typeof JOB_NAMES)[keyof typeof JOB_NAMES]

export const ALL_JOB_NAMES: readonly JobName[] = Object.freeze(
  Object.values(JOB_NAMES),
) as readonly JobName[]

export function isJobName(value: unknown): value is JobName {
  return typeof value === 'string' && (ALL_JOB_NAMES as readonly string[]).includes(value)
}
