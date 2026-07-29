/**
 * The durable `QueuePort` — BullMQ on Redis.
 *
 * TECHNICAL_ARCHITECTURE.md §3 specifies this; OQ16 recorded its absence as the
 * one thing standing between the worker tier and being deployable at all. It
 * implements exactly the five methods in `port.ts`, so nothing outside this
 * directory changed to gain durability — which is what the port was for.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE QUEUE PER JOB NAME, NOT ONE QUEUE WITH NAMED JOBS
 *
 * BullMQ allows both. Per-name queues are chosen because **`policies.ts` differs
 * per job** and BullMQ applies concurrency, rate limiting and worker lifecycle
 * per *queue*, not per job name. Sharing one queue would mean a burst of preview
 * renders — cheap, frequent, allowed to fail — occupying every worker slot while
 * an `outbox.dispatch` carrying a refund waits behind them. Separating them is
 * what makes the priorities in the policy table real rather than declarative.
 *
 * The cost is eleven Redis key-spaces instead of one. That is not a meaningful
 * cost at this scale, and it makes `bull:artefact.generate:failed` directly
 * readable during an incident.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq'
import { Redis } from 'ioredis'

import { ALL_JOB_NAMES, type JobName } from '../jobs/names.ts'
import { ON_EXHAUSTION, policyFor } from '../jobs/policies.ts'
import type { PayloadOf } from '../jobs/payloads.ts'
import type {
  EnqueueOptions,
  JobContext,
  JobProcessor,
  QueueDriverInfo,
  QueuePort,
} from './port.ts'

/**
 * BullMQ requires `maxRetriesPerRequest: null`.
 *
 * ioredis defaults to retrying a command 20 times and then failing it. BullMQ's
 * workers hold *blocking* commands open for minutes at a time, so that default
 * turns an ordinary Redis failover into a stream of errors on connections that
 * would have recovered on their own. BullMQ refuses to start without this, and
 * the refusal is correct.
 */
function connectionFor(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  })
}

export type BullMqQueueOptions = {
  readonly redisUrl: string
  /**
   * Jobs processed simultaneously per job name. Deliberately low by default:
   * A2's whole argument for a separate worker tier is that rendering is
   * CPU-bound, and running eight renders on a two-core Render instance makes
   * every one of them slower without finishing any sooner.
   */
  readonly concurrency?: number
}

export class BullMqQueue implements QueuePort {
  readonly #redisUrl: string
  readonly #concurrency: number

  readonly #queues = new Map<JobName, Queue>()
  readonly #processors = new Map<JobName, JobProcessor<never>>()
  readonly #workers: Worker[] = []
  /** Held so shutdown can close them; BullMQ does not own connections it was given. */
  readonly #connections: Redis[] = []

  #started = false

  constructor(options: BullMqQueueOptions) {
    this.#redisUrl = options.redisUrl
    this.#concurrency = options.concurrency ?? 2
  }

  describe(): QueueDriverInfo {
    return { driver: 'bullmq', durable: true }
  }

  #queueFor(name: JobName): Queue {
    const existing = this.#queues.get(name)
    if (existing !== undefined) return existing

    const connection = connectionFor(this.#redisUrl)
    this.#connections.push(connection)

    const queue = new Queue(name, {
      connection: connection as unknown as ConnectionOptions,
      defaultJobOptions: {
        // Completed jobs are removed; failed ones are KEPT. The failed set is
        // the dead-letter queue §31.3 alerts on ("any message in the DLQ"), and
        // a DLQ that evicts its contents is a DLQ that loses the evidence.
        removeOnComplete: { count: 100 },
        removeOnFail: false,
      },
    })

    this.#queues.set(name, queue)
    return queue
  }

  async enqueue<TName extends JobName>(
    name: TName,
    payload: PayloadOf<TName>,
    options: EnqueueOptions = {},
  ): Promise<string> {
    const policy = policyFor(name)

    const job = await this.#queueFor(name).add(name, payload, {
      attempts: policy.attempts,
      backoff: { type: 'exponential', delay: policy.backoffMs },
      // `jobId` is BullMQ's deduplication: adding a job whose id already exists
      // is a no-op that returns the existing job. Exactly the `dedupeKey`
      // contract in `port.ts`, and the reason the port could name it without
      // knowing which driver would implement it.
      ...(options.dedupeKey === undefined ? {} : { jobId: options.dedupeKey }),
      ...(options.delayMs === undefined ? {} : { delay: options.delayMs }),
    })

    // BullMQ types `job.id` as optional because a job added to a paused flow may
    // not have one yet. In this path it always does.
    return job.id ?? options.dedupeKey ?? `${name}:unknown`
  }

  register<TName extends JobName>(name: TName, processor: JobProcessor<TName>): void {
    if (this.#started) {
      throw new Error(
        `Cannot register \`${name}\` after start() — its Worker is already consuming, so the handler would never be used.`,
      )
    }
    if (this.#processors.has(name)) {
      throw new Error(
        `A processor for \`${name}\` is already registered. One handler per job name — two handlers means the one that runs depends on import order.`,
      )
    }
    this.#processors.set(name, processor as JobProcessor<never>)
  }

  start(): Promise<void> {
    if (this.#started) return Promise.resolve()

    for (const name of ALL_JOB_NAMES) {
      const processor = this.#processors.get(name)
      if (processor === undefined) continue

      const policy = policyFor(name)
      const connection = connectionFor(this.#redisUrl)
      this.#connections.push(connection)

      const worker = new Worker(
        name,
        async (job: Job) => {
          const context: JobContext = {
            id: job.id ?? 'unknown',
            name,
            payload: job.data as PayloadOf<JobName>,
            // BullMQ counts attempts *made*; the port counts the attempt being
            // made now. Off by one, and the port's meaning is the useful one —
            // "am I a retry?" is `attempt > 1`.
            attempt: job.attemptsMade + 1,
          }

          await withTimeout(
            (processor as JobProcessor)(context),
            policy.timeoutMs,
            `\`${name}\` exceeded its ${String(policy.timeoutMs)}ms timeout.`,
          )
        },
        {
          connection: connection as unknown as ConnectionOptions,
          concurrency: this.#concurrency,
          // The stall guard must outlast a legitimately slow job. Reclaiming one
          // that is still running is how two renders write the same object key.
          lockDuration: policy.timeoutMs + 30_000,
        },
      )

      worker.on('failed', (job: Job | undefined, error: Error) => {
        const exhausted = job !== undefined && job.attemptsMade >= policy.attempts

        if (!exhausted) {
          console.warn(
            `[workers] ${name} attempt ${String(job?.attemptsMade ?? 0)} failed, will retry — ${error.message}`,
          )
          return
        }

        // Exhausted: the job is now in the failed set, which is the DLQ.
        const line = `[workers] DEAD-LETTER ${name} job=${job?.id ?? 'unknown'} after ${String(policy.attempts)} attempts — ${error.message}`
        if (policy.onExhaustion === ON_EXHAUSTION.ALERT) {
          // §31.3 pages on this. Sentry picks up console.error; when E8 wires an
          // alerting client, this is the single line that changes.
          console.error(line)
        } else {
          console.warn(line)
        }
      })

      worker.on('error', (error: Error) => {
        // Connection-level trouble, not job failure. Logged separately because
        // the remedy is different: a job failure is a bug, this is Redis.
        console.error(`[workers] queue \`${name}\` error — ${error.message}`)
      })

      this.#workers.push(worker)
    }

    this.#started = true
    return Promise.resolve()
  }

  /**
   * Stop consuming, let in-flight jobs finish, then close every connection.
   *
   * `worker.close()` without an argument is the graceful form: it stops taking
   * new jobs and waits for the current ones. The race below bounds that wait, so
   * a job that ignores its timeout cannot hold the process past Render's SIGTERM
   * window and turn a graceful shutdown into a SIGKILL.
   */
  async shutdown(graceMs: number): Promise<void> {
    this.#started = false

    await Promise.race([
      Promise.all(this.#workers.map((worker) => worker.close())),
      delay(graceMs),
    ])

    // Force-close anything still holding on, then release Redis. Jobs abandoned
    // here return to the queue when their lock expires — at-least-once is the
    // guarantee, which is why every processor must be idempotent (§27.2).
    await Promise.all(this.#workers.map((worker) => worker.close(true).catch(() => undefined)))
    await Promise.all(
      [...this.#queues.values()].map((queue) => queue.close().catch(() => undefined)),
    )
    await Promise.all(this.#connections.map((connection) => connection.quit().catch(() => undefined)))
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    // Do not hold the event loop open just to time a shutdown.
    if (typeof timer.unref === 'function') timer.unref()
  })
}

/**
 * BullMQ v5 removed per-job timeouts, so the port's `timeoutMs` is enforced here.
 *
 * A rejected race does not stop the processor — nothing in Node can — but it
 * does fail the job, which releases the worker slot and lets the policy's retry
 * and dead-letter behaviour apply. Without it a hung render occupies a slot
 * until its lock expires, and `artefact.generate` has a three-minute lock.
 */
function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message))
    }, ms)

    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}
