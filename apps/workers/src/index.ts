/**
 * `@tmm/workers` — public surface.
 *
 * The backend imports the job names, payload types and the `QueuePort` type so
 * that enqueuing from an API route is type-checked against the same contract
 * the worker consumes. It does not import a processor or the driver: producing
 * and consuming are separate deployables (A2), and an import that crossed that
 * line would quietly link them back together.
 */

export { ALL_JOB_NAMES, JOB_NAMES, isJobName, type JobName } from './jobs/names.ts'

export type {
  ArtefactGeneratePayload,
  IndexReconcilePayload,
  IndexSyncPayload,
  JobPayloads,
  MessagingSendPayload,
  OutboxDispatchPayload,
  PayloadOf,
  ProofChasePayload,
  RenderPreviewPayload,
  ReportGeneratePayload,
  RetentionPurgePayload,
  UploadModeratePayload,
  UploadScanPayload,
} from './jobs/payloads.ts'

export {
  IDEMPOTENCY,
  JOB_POLICIES,
  ON_EXHAUSTION,
  policyFor,
  worstCaseDurationMs,
  type Idempotency,
  type JobPolicy,
  type OnExhaustion,
} from './jobs/policies.ts'

export type {
  EnqueueOptions,
  JobContext,
  JobProcessor,
  QueueDriverInfo,
  QueuePort,
} from './queue/port.ts'

export { MemoryQueue, type DeadLetter, type MemoryQueueOptions } from './queue/memory.ts'

export {
  QUEUE_DRIVERS,
  createQueue,
  isQueueDriverName,
  type QueueDriverName,
  type ResolvedQueue,
} from './queue/driver.ts'

export { ConfigError, loadConfig, type WorkerConfig } from './config.ts'

export { JobNotImplementedError, PROCESSORS, unimplementedJobs } from './processors/registry.ts'
