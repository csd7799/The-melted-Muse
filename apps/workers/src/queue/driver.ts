/**
 * Which `QueuePort` implementation this process runs with.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO DRIVERS, AND THE CHOICE IS NOT A PREFERENCE
 *
 * `bullmq` — TECHNICAL_ARCHITECTURE.md §3's specified driver. Durable. The only
 * one that may run in a deployed environment.
 *
 * `memory` — development and tests. Applies the real policy table with an
 * injected clock, so the whole job layer is testable in milliseconds without
 * Redis. **Not durable**: a restart drops every pending job, including
 * undispatched outbox rows.
 *
 * The one rule this file exists to enforce is that a misconfiguration **fails**
 * rather than degrades. `bullmq` without a `REDIS_URL` throws; `memory` under
 * `NODE_ENV=production` is refused in `config.ts`. A driver name that quietly
 * fell back to the in-memory queue is how a production deployment ends up
 * holding the outbox in a process's heap and nobody finds out until a restart.
 *
 * OQ16 tracked the BullMQ driver's absence. Resolved 2026-07-29 — `bullmq` and
 * `ioredis` approved, `queue/bullmq.ts` implements the same five-method port,
 * and nothing outside this directory changed to gain durability.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { BullMqQueue } from './bullmq.ts'
import { MemoryQueue } from './memory.ts'
import type { QueueDriverInfo, QueuePort } from './port.ts'

export const QUEUE_DRIVERS = {
  MEMORY: 'memory',
  BULLMQ: 'bullmq',
} as const

export type QueueDriverName = (typeof QUEUE_DRIVERS)[keyof typeof QUEUE_DRIVERS]

export type ResolvedQueue = {
  readonly queue: QueuePort
  readonly info: QueueDriverInfo
}

export function isQueueDriverName(value: unknown): value is QueueDriverName {
  return value === QUEUE_DRIVERS.MEMORY || value === QUEUE_DRIVERS.BULLMQ
}

/**
 * @throws when `bullmq` is requested without a `REDIS_URL` to reach.
 */
export function createQueue(driver: QueueDriverName, redisUrl?: string): ResolvedQueue {
  if (driver === QUEUE_DRIVERS.MEMORY) {
    const queue = new MemoryQueue()
    return { queue, info: queue.describe() }
  }

  if (redisUrl === undefined || redisUrl.length === 0) {
    throw new Error(
      'QUEUE_DRIVER=bullmq needs REDIS_URL. Refusing rather than falling back to the in-memory queue: a deployed worker holding the outbox in a process heap loses every pending job on restart, and would do so silently.',
    )
  }

  const queue = new BullMqQueue({ redisUrl })
  return { queue, info: queue.describe() }
}
