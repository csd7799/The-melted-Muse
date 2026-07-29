/**
 * An in-memory implementation of `QueuePort`.
 *
 * Not a mock. It applies the real policy table: real attempt counts, real
 * exponential backoff arithmetic, a real dead-letter list, real dedupe. What it
 * does not have is Redis and wall-clock time — the clock is injected and jobs
 * run when `drain()` is called, so a test that exercises "fails twice, succeeds
 * on the third attempt, then a fourth job dead-letters" finishes in under a
 * millisecond and never flakes.
 *
 * It is also the local-development driver. `docker compose` already runs Redis,
 * but a developer changing a processor should not need it, and a driver that is
 * exercised by the whole test suite is one that stays honest.
 *
 * What it deliberately is NOT: durable. Restarting loses the queue. That is why
 * `describe()` reports `durable: false` and why the boot log says so out loud —
 * the failure mode of an in-memory queue in production is silent data loss, and
 * the defence is that nobody can start one without being told.
 */

import { policyFor } from '../jobs/policies.ts'
import type { JobName } from '../jobs/names.ts'
import type { PayloadOf } from '../jobs/payloads.ts'
import type {
  EnqueueOptions,
  JobContext,
  JobProcessor,
  QueueDriverInfo,
  QueuePort,
} from './port.ts'

type Entry = {
  readonly id: string
  readonly name: JobName
  readonly payload: unknown
  readonly dedupeKey: string | undefined
  runnableAt: number
  attempt: number
}

export type DeadLetter = {
  readonly id: string
  readonly name: JobName
  readonly payload: unknown
  readonly attempts: number
  readonly lastError: string
}

export type MemoryQueueOptions = {
  /** Injected so tests own time. Defaults to the real clock for local development. */
  readonly now?: () => number
}

export class MemoryQueue implements QueuePort {
  readonly #processors = new Map<JobName, JobProcessor<never>>()
  readonly #pending: Entry[] = []
  readonly #deadLetters: DeadLetter[] = []
  /** dedupeKey → job id, for the lifetime of the job. Cleared on completion so a later, genuinely new job may reuse the key. */
  readonly #inFlightKeys = new Map<string, string>()
  readonly #now: () => number

  #started = false
  #nextId = 1

  constructor(options: MemoryQueueOptions = {}) {
    this.#now = options.now ?? (() => Date.now())
  }

  describe(): QueueDriverInfo {
    return { driver: 'memory', durable: false }
  }

  enqueue<TName extends JobName>(
    name: TName,
    payload: PayloadOf<TName>,
    options: EnqueueOptions = {},
  ): Promise<string> {
    const dedupeKey = options.dedupeKey
    if (dedupeKey !== undefined) {
      const existing = this.#inFlightKeys.get(dedupeKey)
      if (existing !== undefined) {
        // Not an error. Two enqueues sharing a dedupe key are one job by
        // definition, and the caller gets the id of the job that already exists.
        return Promise.resolve(existing)
      }
    }

    const id = `job_${this.#nextId}`
    this.#nextId += 1

    if (dedupeKey !== undefined) {
      this.#inFlightKeys.set(dedupeKey, id)
    }

    this.#pending.push({
      id,
      name,
      payload,
      dedupeKey,
      runnableAt: this.#now() + (options.delayMs ?? 0),
      attempt: 1,
    })

    return Promise.resolve(id)
  }

  register<TName extends JobName>(name: TName, processor: JobProcessor<TName>): void {
    if (this.#processors.has(name)) {
      throw new Error(
        `A processor for \`${name}\` is already registered. One handler per job name — two handlers means the one that runs depends on import order.`,
      )
    }
    this.#processors.set(name, processor as JobProcessor<never>)
  }

  start(): Promise<void> {
    this.#started = true
    return Promise.resolve()
  }

  shutdown(_graceMs: number): Promise<void> {
    this.#started = false
    return Promise.resolve()
  }

  /* ── Test and local-development surface ─────────────────────────────────── */

  /** Jobs waiting, whether or not their delay has elapsed. */
  get depth(): number {
    return this.#pending.length
  }

  /** Jobs that exhausted their policy. §31.3 pages on any of these in production. */
  get deadLetters(): readonly DeadLetter[] {
    return this.#deadLetters
  }

  /**
   * Run every job whose delay has elapsed, to completion or exhaustion.
   *
   * Backoff is honoured as arithmetic against the injected clock rather than as
   * a wait: a job that fails is rescheduled at `now + backoffMs * 2^(attempt-1)`
   * and will not run again until the clock is advanced past it. That keeps the
   * retry schedule genuinely under test instead of merely configured.
   *
   * Returns the number of jobs that ran (each attempt counts once).
   */
  async drain(): Promise<number> {
    if (!this.#started) {
      throw new Error('drain() before start() — the queue is not consuming.')
    }

    let ran = 0

    // Re-scan rather than iterate: a processor may enqueue, and a fan-out job
    // whose children never run in the same drain would make the tests lie about
    // what a real worker does.
    for (;;) {
      const index = this.#pending.findIndex((entry) => entry.runnableAt <= this.#now())
      if (index === -1) break

      const entry = this.#pending[index]
      if (entry === undefined) break
      this.#pending.splice(index, 1)
      ran += 1

      const processor = this.#processors.get(entry.name)
      if (processor === undefined) {
        this.#deadLetter(entry, `No processor registered for \`${entry.name}\`.`)
        continue
      }

      const policy = policyFor(entry.name)

      try {
        await (processor as JobProcessor)({
          id: entry.id,
          name: entry.name,
          payload: entry.payload,
          attempt: entry.attempt,
        } as JobContext)
        this.#release(entry)
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error)

        if (entry.attempt >= policy.attempts) {
          this.#deadLetter(entry, message)
          continue
        }

        entry.runnableAt = this.#now() + policy.backoffMs * 2 ** (entry.attempt - 1)
        entry.attempt += 1
        this.#pending.push(entry)
      }
    }

    return ran
  }

  #release(entry: Entry): void {
    if (entry.dedupeKey !== undefined) {
      this.#inFlightKeys.delete(entry.dedupeKey)
    }
  }

  #deadLetter(entry: Entry, lastError: string): void {
    this.#release(entry)
    this.#deadLetters.push({
      id: entry.id,
      name: entry.name,
      payload: entry.payload,
      attempts: entry.attempt,
      lastError,
    })
  }
}
