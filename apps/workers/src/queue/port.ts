/**
 * The queue, as an interface.
 *
 * TECHNICAL_ARCHITECTURE.md §3 names BullMQ on Redis and then adds, in the same
 * row, "Queue contract is an internal port". This file is that port. Nothing
 * outside `queue/` imports BullMQ; everything else imports these types. The
 * consequence worth paying for is that the whole job layer — policies,
 * payloads, processors and their tests — runs in-memory in milliseconds, and
 * swapping the driver is a file rather than a migration.
 *
 * Deliberately narrower than BullMQ's surface. A port that mirrors its adapter
 * is not a port; it is a re-export with extra steps.
 */

import type { JobName } from '../jobs/names.ts'
import type { PayloadOf } from '../jobs/payloads.ts'

export type EnqueueOptions = {
  /**
   * Deduplication key. Two enqueues sharing one are one job. This is where
   * `outbox.dispatch` stops racing itself and where a double-clicked admin
   * button stops becoming two sends (§27.2's replay safety, at the entry side).
   */
  readonly dedupeKey?: string
  /** Milliseconds to hold the job before it becomes runnable — the 24h and 72h of C1. */
  readonly delayMs?: number
}

/** A job as its processor receives it. */
export type JobContext<TName extends JobName = JobName> = {
  readonly id: string
  readonly name: TName
  readonly payload: PayloadOf<TName>
  /** 1 on first run. A processor that must behave differently on a retry reads this. */
  readonly attempt: number
}

/** A processor: given a job, do the work. Throwing means "retry me per policy". */
export type JobProcessor<TName extends JobName = JobName> = (
  job: JobContext<TName>,
) => Promise<void>

export type QueuePort = {
  enqueue<TName extends JobName>(
    name: TName,
    payload: PayloadOf<TName>,
    options?: EnqueueOptions,
  ): Promise<string>

  /** Register the handler for a job name. One handler per name; registering twice is an error. */
  register<TName extends JobName>(name: TName, processor: JobProcessor<TName>): void

  /** Begin consuming. Resolves once the driver is accepting work. */
  start(): Promise<void>

  /**
   * Stop consuming and let in-flight jobs finish, up to `graceMs`.
   *
   * Render sends SIGTERM and then waits; a worker that exits immediately
   * abandons whatever it was holding, and at-least-once delivery turns that
   * into a duplicate render — or a duplicate WhatsApp message, which the
   * customer sees.
   */
  shutdown(graceMs: number): Promise<void>
}

/** What a driver reports about itself, for the health endpoint and the boot log. */
export type QueueDriverInfo = {
  readonly driver: string
  readonly durable: boolean
}
