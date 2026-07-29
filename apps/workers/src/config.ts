/**
 * Process configuration, read once at boot and validated immediately.
 *
 * Validated at boot rather than at use: a worker that starts happily and fails
 * forty minutes later on the first retention purge because `REDIS_URL` was
 * misspelled has already told the deployment it was healthy. Everything this
 * process needs is checked before it reports ready.
 */

import { QUEUE_DRIVERS, isQueueDriverName, type QueueDriverName } from './queue/driver.ts'

export type WorkerConfig = {
  readonly nodeEnv: string
  readonly queueDriver: QueueDriverName
  /** Absent while the driver is `memory`; required by the BullMQ driver when it lands. */
  readonly redisUrl: string | undefined
  /**
   * How long in-flight jobs get after SIGTERM. Render's default grace is 30s, so
   * this must stay under it — a shutdown that outlasts the platform's patience
   * is a SIGKILL, which is the thing graceful shutdown existed to avoid.
   */
  readonly shutdownGraceMs: number
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const nodeEnv = env['NODE_ENV'] ?? 'development'

  const rawDriver = env['QUEUE_DRIVER'] ?? QUEUE_DRIVERS.MEMORY
  if (!isQueueDriverName(rawDriver)) {
    throw new ConfigError(
      `QUEUE_DRIVER must be one of: ${Object.values(QUEUE_DRIVERS).join(', ')}. Received \`${rawDriver}\`.`,
    )
  }

  // The in-memory queue loses everything on restart. In development that is a
  // feature; in a deployed environment it is silent data loss, and the outbox
  // (I4) is the table it would lose. Refusing here is cheaper than discovering
  // it from a customer who never received an order confirmation.
  if (rawDriver === QUEUE_DRIVERS.MEMORY && nodeEnv === 'production') {
    throw new ConfigError(
      'QUEUE_DRIVER=memory is refused when NODE_ENV=production. The in-memory queue is not durable — a restart drops every pending job, including undispatched outbox rows.',
    )
  }

  const rawGrace = env['SHUTDOWN_GRACE_MS']
  const shutdownGraceMs = rawGrace === undefined ? 25_000 : Number(rawGrace)
  if (!Number.isInteger(shutdownGraceMs) || shutdownGraceMs <= 0) {
    throw new ConfigError(
      `SHUTDOWN_GRACE_MS must be a positive integer of milliseconds. Received \`${rawGrace}\`.`,
    )
  }

  return {
    nodeEnv,
    queueDriver: rawDriver,
    redisUrl: env['REDIS_URL'],
    shutdownGraceMs,
  }
}
