/**
 * How each job behaves when it fails, when it is delivered twice, and how loudly
 * it complains.
 *
 * This is a data table rather than per-processor configuration on purpose. §27.2
 * requires that long work is "asynchronous and idempotent … with retry,
 * dead-letter, and replay safety". Written next to each processor, those
 * properties drift: the person adding the eleventh job copies the tenth and
 * inherits whatever it happened to have. Written here, the whole retry posture
 * of the system is one screen, and the exhaustiveness test in `policies.test.ts`
 * fails the build when a job is added without one.
 *
 * Pure data — no Redis, no BullMQ, no clock. The queue adapter reads this table
 * and translates it; nothing here knows a queue exists.
 */

import { JOB_NAMES, type JobName } from './names.ts'

/**
 * What a second delivery of the same job costs.
 *
 * BullMQ, like every at-least-once queue, will occasionally run a job twice —
 * a worker that dies after doing the work but before acknowledging looks
 * identical to one that died before starting. So the question is never "can this
 * be delivered twice" but "what happens when it is".
 */
export const IDEMPOTENCY = {
  /** Re-running produces the same result. Safe to replay without a guard. */
  NATURALLY_SAFE: 'naturally_safe',
  /** Re-running is only safe because the processor checks a key first. §5.5's `idempotency_key`. */
  GUARDED_BY_KEY: 'guarded_by_key',
  /** Re-running would send a second message or move money twice. Must dedupe before the side effect. */
  EXTERNALLY_VISIBLE: 'externally_visible',
} as const

export type Idempotency = (typeof IDEMPOTENCY)[keyof typeof IDEMPOTENCY]

/** What a job landing in the dead-letter queue means to whoever is on call (§31.3). */
export const ON_EXHAUSTION = {
  /** §31.3: "Any message in the DLQ" — page someone. */
  ALERT: 'alert',
  /** Failure is expected occasionally and self-corrects on the next scheduled run. */
  LOG_ONLY: 'log_only',
} as const

export type OnExhaustion = (typeof ON_EXHAUSTION)[keyof typeof ON_EXHAUSTION]

export type JobPolicy = {
  /**
   * Total attempts including the first. Never unbounded: a job that retries
   * forever is a job that hides a permanent failure behind a busy queue, and
   * the exhaustiveness test asserts every entry is between 1 and 10.
   */
  readonly attempts: number
  /** Exponential backoff base, milliseconds. Attempt n waits `backoffMs * 2^(n-1)`. */
  readonly backoffMs: number
  /**
   * Milliseconds after which a running job is presumed dead and reclaimed.
   * Must exceed the realistic worst case — reclaiming a job that is still
   * running is how you get two renders writing the same object key.
   */
  readonly timeoutMs: number
  readonly idempotency: Idempotency
  readonly onExhaustion: OnExhaustion
  /** Why this job exists, cited. Present so a policy cannot be tuned without meeting its reason. */
  readonly rationale: string
}

/**
 * The policy for every job in `JOB_NAMES`.
 *
 * `Record<JobName, JobPolicy>` is the exhaustiveness check the compiler can do:
 * adding a name without a policy is a type error before it is a test failure.
 */
export const JOB_POLICIES: Record<JobName, JobPolicy> = {
  [JOB_NAMES.UPLOAD_SCAN]: {
    attempts: 3,
    backoffMs: 2_000,
    timeoutMs: 60_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      '§14.4 step 3 calls the scan non-negotiable. A scan that never completes must block the upload, not time out into acceptance — so exhaustion alerts rather than passing the file through.',
  },
  [JOB_NAMES.UPLOAD_MODERATE]: {
    attempts: 3,
    backoffMs: 2_000,
    timeoutMs: 30_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'I5 reduces staff exposure to illegal content, given §30.3 notes uploads frequently show children. If automated moderation is down the human queue still decides (§30.4), but somebody must know it is down.',
  },
  [JOB_NAMES.RENDER_PREVIEW]: {
    attempts: 3,
    backoffMs: 1_000,
    timeoutMs: 45_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.LOG_ONLY,
    rationale:
      'The result is cached by design hash (§6), so a repeat render overwrites itself with the same bytes. A failed preview degrades the studio; it does not block an order, so it does not page.',
  },
  [JOB_NAMES.PROOF_RENDER]: {
    attempts: 4,
    backoffMs: 5_000,
    timeoutMs: 120_000,
    idempotency: IDEMPOTENCY.GUARDED_BY_KEY,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'E5.2. Worth comparing against RENDER_PREVIEW above, which is the same verb and a very different policy: a failed preview degrades the studio and only logs, whereas a proof that never renders leaves an order stuck in `awaiting_proof` with the C1 response clock not yet started — nobody is chased, nothing times out, and the first signal is a customer asking where their gift is. So this one alerts. Key-guarded rather than naturally safe because the render writes a status transition and a flag set alongside the image, and a second delivery must not re-flag a proof a reviewer has already acted on.',
  },
  [JOB_NAMES.ARTEFACT_GENERATE]: {
    attempts: 5,
    backoffMs: 5_000,
    timeoutMs: 180_000,
    idempotency: IDEMPOTENCY.GUARDED_BY_KEY,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      '§31.3: "Any failure — a failed print file blocks an order". Guarded rather than naturally safe because the artefact is locked once production starts (effect `lock_print_file`); regenerating over a locked file must be refused, not repeated.',
  },
  [JOB_NAMES.OUTBOX_DISPATCH]: {
    attempts: 5,
    backoffMs: 3_000,
    timeoutMs: 30_000,
    idempotency: IDEMPOTENCY.GUARDED_BY_KEY,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'I4. This is the job that makes §27.2\'s "webhooks are idempotent and safe to replay" true in the outbound direction. Its own delivery marker is the outbox row status, which is why it is key-guarded.',
  },
  [JOB_NAMES.MESSAGING_SEND]: {
    attempts: 4,
    backoffMs: 10_000,
    timeoutMs: 20_000,
    idempotency: IDEMPOTENCY.EXTERNALLY_VISIBLE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'A retry the customer can see. The §23.2 frequency cap and `notification_log` must both be consulted before the provider call, or a queue hiccup becomes four identical WhatsApp messages.',
  },
  [JOB_NAMES.PROOF_CHASE]: {
    attempts: 3,
    backoffMs: 30_000,
    timeoutMs: 20_000,
    idempotency: IDEMPOTENCY.EXTERNALLY_VISIBLE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'DECISIONS.md C1 — chase at 24h and 72h, then cancel and refund. A chase that silently never ran turns into a cancellation the customer was never warned about, so exhaustion is an operational alert.',
  },
  [JOB_NAMES.INDEX_SYNC]: {
    attempts: 5,
    backoffMs: 2_000,
    timeoutMs: 20_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.LOG_ONLY,
    rationale:
      'Indexing the same document twice yields the same document. §5 calls the index derived data, rebuildable from Postgres in minutes — and the nightly reconcile below is the safety net, which is why a single failure does not page.',
  },
  [JOB_NAMES.INDEX_RECONCILE]: {
    attempts: 2,
    backoffMs: 60_000,
    timeoutMs: 900_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'The net beneath INDEX_SYNC — roadmap G8: "a nightly full reconcile catches drift". If the net itself fails, nothing is catching drift, so this one alerts even though the job it backstops does not.',
  },
  [JOB_NAMES.REPORT_GENERATE]: {
    attempts: 2,
    backoffMs: 30_000,
    timeoutMs: 300_000,
    idempotency: IDEMPOTENCY.NATURALLY_SAFE,
    onExhaustion: ON_EXHAUSTION.LOG_ONLY,
    rationale:
      '§34 reporting. A report regenerated is a report overwritten. A missing report is noticed by the person who wanted it; it does not warrant waking anyone.',
  },
  [JOB_NAMES.RETENTION_PURGE]: {
    attempts: 1,
    backoffMs: 0,
    timeoutMs: 600_000,
    idempotency: IDEMPOTENCY.EXTERNALLY_VISIBLE,
    onExhaustion: ON_EXHAUSTION.ALERT,
    rationale:
      'The only job that deletes customer data, so the only one that does not retry: a purge that failed halfway must be looked at by a person, not attempted again against a half-purged state. §30.3 requires a dry-run mode, enforced by the payload default in `payloads.ts`.',
  },
}

export function policyFor(job: JobName): JobPolicy {
  return JOB_POLICIES[job]
}

/**
 * Total worst-case wall time for a job that fails every attempt: the attempts
 * themselves plus the backoff between them. Used by the queue adapter to set a
 * stall interval that outlasts a legitimately slow job.
 */
export function worstCaseDurationMs(policy: JobPolicy): number {
  let backoffTotal = 0
  for (let attempt = 1; attempt < policy.attempts; attempt += 1) {
    backoffTotal += policy.backoffMs * 2 ** (attempt - 1)
  }
  return policy.attempts * policy.timeoutMs + backoffTotal
}
