import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { JOB_NAMES } from '../jobs/names.ts'
import { policyFor } from '../jobs/policies.ts'
import { MemoryQueue } from './memory.ts'

/** A clock the test owns. Nothing here waits on real time. */
function fakeClock(start = 0): { now: () => number; advance: (ms: number) => void } {
  let current = start
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    },
  }
}

function payload(correlationId = 'corr_1'): { correlationId: string; outboxId: string } {
  return { correlationId, outboxId: 'ob_1' }
}

describe('a job runs once and is gone', () => {
  it('processes and empties the queue', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    const seen: string[] = []

    queue.register(JOB_NAMES.OUTBOX_DISPATCH, (job) => {
      seen.push(job.payload.outboxId)
      return Promise.resolve()
    })
    await queue.start()
    await queue.enqueue(JOB_NAMES.OUTBOX_DISPATCH, payload())

    assert.equal(await queue.drain(), 1)
    assert.deepEqual(seen, ['ob_1'])
    assert.equal(queue.depth, 0)
    assert.equal(queue.deadLetters.length, 0)
  })

  it('refuses to drain before start', async () => {
    const queue = new MemoryQueue({ now: fakeClock().now })
    await assert.rejects(() => queue.drain(), /not consuming/u)
  })
})

describe('retries follow the policy table, not the processor', () => {
  it('retries up to the configured attempts and then succeeds', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    const policy = policyFor(JOB_NAMES.OUTBOX_DISPATCH)
    let attempts = 0

    queue.register(JOB_NAMES.OUTBOX_DISPATCH, (job) => {
      attempts += 1
      assert.equal(job.attempt, attempts, 'the processor is told which attempt it is on')
      if (attempts < 3) return Promise.reject(new Error('transient'))
      return Promise.resolve()
    })
    await queue.start()
    await queue.enqueue(JOB_NAMES.OUTBOX_DISPATCH, payload())

    // First attempt fails; the retry is scheduled into the future, so draining
    // again without moving the clock must do nothing. This is the assertion
    // that proves backoff is real rather than decorative.
    await queue.drain()
    assert.equal(attempts, 1)
    assert.equal(await queue.drain(), 0, 'backoff has not elapsed')

    clock.advance(policy.backoffMs)
    await queue.drain()
    assert.equal(attempts, 2)

    clock.advance(policy.backoffMs * 2)
    await queue.drain()
    assert.equal(attempts, 3)
    assert.equal(queue.depth, 0)
    assert.equal(queue.deadLetters.length, 0)
  })

  it('dead-letters after the last attempt, keeping the payload and the reason', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    const policy = policyFor(JOB_NAMES.RENDER_PREVIEW)

    queue.register(JOB_NAMES.RENDER_PREVIEW, () => Promise.reject(new Error('render crashed')))
    await queue.start()
    await queue.enqueue(JOB_NAMES.RENDER_PREVIEW, {
      correlationId: 'corr_1',
      designId: 'des_1',
      designHash: 'h_1',
    })

    for (let attempt = 1; attempt <= policy.attempts; attempt += 1) {
      await queue.drain()
      clock.advance(policy.backoffMs * 2 ** attempt)
    }

    assert.equal(queue.depth, 0)
    assert.equal(queue.deadLetters.length, 1)

    const [dead] = queue.deadLetters
    assert.ok(dead !== undefined)
    assert.equal(dead.name, JOB_NAMES.RENDER_PREVIEW)
    assert.equal(dead.attempts, policy.attempts)
    assert.match(dead.lastError, /render crashed/u)
    // The payload survives, because §31.3's dead-letter alert is only actionable
    // if you can see what the job was trying to do.
    assert.deepEqual(dead.payload, {
      correlationId: 'corr_1',
      designId: 'des_1',
      designHash: 'h_1',
    })
  })

  it('never retries the retention purge, however it fails', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    let runs = 0

    queue.register(JOB_NAMES.RETENTION_PURGE, () => {
      runs += 1
      return Promise.reject(new Error('half purged'))
    })
    await queue.start()
    await queue.enqueue(JOB_NAMES.RETENTION_PURGE, {
      correlationId: 'corr_1',
      policyKey: 'design_expiry',
      dryRun: false,
    })

    clock.advance(3_600_000)
    await queue.drain()
    await queue.drain()

    assert.equal(runs, 1, 'a purge that failed halfway must be looked at, not repeated')
    assert.equal(queue.deadLetters.length, 1)
  })
})

describe('dedupe', () => {
  it('collapses two enqueues sharing a key into one job', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    let runs = 0

    queue.register(JOB_NAMES.MESSAGING_SEND, () => {
      runs += 1
      return Promise.resolve()
    })
    await queue.start()

    const body = {
      correlationId: 'corr_1',
      notificationId: 'n_1',
      channel: 'whatsapp',
      templateKey: 'order_confirmed',
      recipientHash: 'abc',
    } as const

    const first = await queue.enqueue(JOB_NAMES.MESSAGING_SEND, body, { dedupeKey: 'n_1' })
    const second = await queue.enqueue(JOB_NAMES.MESSAGING_SEND, body, { dedupeKey: 'n_1' })

    assert.equal(second, first, 'the second caller gets the id of the job that already exists')
    assert.equal(queue.depth, 1)

    await queue.drain()
    assert.equal(runs, 1, 'one WhatsApp message, not two')
  })

  it('frees the key once the job completes, so a genuinely new job may reuse it', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    let runs = 0

    queue.register(JOB_NAMES.INDEX_SYNC, () => {
      runs += 1
      return Promise.resolve()
    })
    await queue.start()

    const body = {
      correlationId: 'corr_1',
      entityType: 'product',
      entityId: 'prod_1',
      operation: 'upsert',
    } as const

    await queue.enqueue(JOB_NAMES.INDEX_SYNC, body, { dedupeKey: 'prod_1' })
    await queue.drain()
    // The product was edited again. That is a new job, not a duplicate of one
    // that has already finished.
    await queue.enqueue(JOB_NAMES.INDEX_SYNC, body, { dedupeKey: 'prod_1' })
    await queue.drain()

    assert.equal(runs, 2)
  })
})

describe('delay', () => {
  it('holds a job until its delay elapses — the 24h and 72h of C1', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    const chased: number[] = []

    queue.register(JOB_NAMES.PROOF_CHASE, (job) => {
      chased.push(job.payload.attemptNumber)
      return Promise.resolve()
    })
    await queue.start()

    const oneDay = 24 * 60 * 60 * 1_000
    await queue.enqueue(
      JOB_NAMES.PROOF_CHASE,
      { correlationId: 'c', orderId: 'o_1', proofId: 'p_1', attemptNumber: 1 },
      { delayMs: oneDay },
    )
    await queue.enqueue(
      JOB_NAMES.PROOF_CHASE,
      { correlationId: 'c', orderId: 'o_1', proofId: 'p_1', attemptNumber: 2 },
      { delayMs: 3 * oneDay },
    )

    assert.equal(await queue.drain(), 0, 'neither chase is due yet')

    clock.advance(oneDay)
    await queue.drain()
    assert.deepEqual(chased, [1])

    clock.advance(2 * oneDay)
    await queue.drain()
    assert.deepEqual(chased, [1, 2])
  })
})

describe('registration', () => {
  it('refuses a second processor for one job name', async () => {
    const queue = new MemoryQueue({ now: fakeClock().now })
    queue.register(JOB_NAMES.INDEX_SYNC, () => Promise.resolve())
    assert.throws(
      () => {
        queue.register(JOB_NAMES.INDEX_SYNC, () => Promise.resolve())
      },
      /already registered/u,
      'two handlers means the one that runs depends on import order',
    )
    await queue.start()
  })

  it('dead-letters a job nobody handles rather than dropping it', async () => {
    const queue = new MemoryQueue({ now: fakeClock().now })
    await queue.start()
    await queue.enqueue(JOB_NAMES.REPORT_GENERATE, {
      correlationId: 'c',
      reportKey: 'daily',
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
    })

    await queue.drain()
    assert.equal(queue.deadLetters.length, 1)
    assert.match(queue.deadLetters[0]?.lastError ?? '', /No processor registered/u)
  })
})

describe('a processor may enqueue', () => {
  it('runs work created during the same drain', async () => {
    const clock = fakeClock()
    const queue = new MemoryQueue({ now: clock.now })
    let synced = 0

    queue.register(JOB_NAMES.INDEX_RECONCILE, async () => {
      await queue.enqueue(JOB_NAMES.INDEX_SYNC, {
        correlationId: 'c',
        entityType: 'product',
        entityId: 'prod_1',
        operation: 'upsert',
      })
    })
    queue.register(JOB_NAMES.INDEX_SYNC, () => {
      synced += 1
      return Promise.resolve()
    })
    await queue.start()
    await queue.enqueue(JOB_NAMES.INDEX_RECONCILE, { correlationId: 'c' })

    assert.equal(await queue.drain(), 2, 'the fan-out child ran in the same drain')
    assert.equal(synced, 1)
  })
})
