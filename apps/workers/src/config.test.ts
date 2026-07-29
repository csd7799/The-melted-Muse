import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ConfigError, loadConfig } from './config.ts'
import { QUEUE_DRIVERS, createQueue } from './queue/driver.ts'
import { ALL_JOB_NAMES } from './jobs/names.ts'
import { JobNotImplementedError, PROCESSORS, unimplementedJobs } from './processors/registry.ts'

describe('loadConfig', () => {
  it('defaults to the in-memory driver in development', () => {
    const config = loadConfig({})
    assert.equal(config.queueDriver, QUEUE_DRIVERS.MEMORY)
    assert.equal(config.nodeEnv, 'development')
  })

  it('refuses the in-memory queue in production', () => {
    // The failure this prevents is silent: the process starts, reports healthy,
    // and loses every pending outbox row on the next deploy.
    assert.throws(
      () => loadConfig({ NODE_ENV: 'production', QUEUE_DRIVER: 'memory' }),
      (error: unknown) =>
        error instanceof ConfigError && /not durable/u.test(error.message),
    )
  })

  it('rejects an unknown driver rather than falling back', () => {
    assert.throws(
      () => loadConfig({ QUEUE_DRIVER: 'sqs' }),
      (error: unknown) => error instanceof ConfigError && /QUEUE_DRIVER/u.test(error.message),
    )
  })

  it('rejects a non-integer shutdown grace', () => {
    assert.throws(() => loadConfig({ SHUTDOWN_GRACE_MS: 'soon' }), ConfigError)
    assert.throws(() => loadConfig({ SHUTDOWN_GRACE_MS: '0' }), ConfigError)
    assert.throws(() => loadConfig({ SHUTDOWN_GRACE_MS: '-1' }), ConfigError)
  })

  it('keeps the default grace under Render’s 30s SIGTERM window', () => {
    assert.ok(loadConfig({}).shutdownGraceMs < 30_000)
  })
})

describe('createQueue', () => {
  it('reports the in-memory driver as not durable', () => {
    const { info } = createQueue(QUEUE_DRIVERS.MEMORY)
    assert.deepEqual(info, { driver: 'memory', durable: false })
  })

  it('refuses BullMQ without a REDIS_URL rather than falling back', () => {
    // The failure this prevents is silent degradation: a driver name that
    // quietly became the in-memory queue is how the outbox ends up in a
    // process's heap in production.
    assert.throws(() => createQueue(QUEUE_DRIVERS.BULLMQ), /needs REDIS_URL/u)
    assert.throws(() => createQueue(QUEUE_DRIVERS.BULLMQ, ''), /needs REDIS_URL/u)
  })

  it('reports the BullMQ driver as durable', () => {
    // Constructed, not connected — BullMQ opens its connections lazily, so this
    // asserts the wiring without needing a Redis on the test runner.
    const { info } = createQueue(QUEUE_DRIVERS.BULLMQ, 'redis://localhost:6379')
    assert.deepEqual(info, { driver: 'bullmq', durable: true })
  })
})

describe('the processor registry', () => {
  it('has an entry for every job name', () => {
    for (const name of ALL_JOB_NAMES) {
      assert.equal(typeof PROCESSORS[name], 'function', `\`${name}\` has no processor.`)
    }
  })

  it('reports its stubs honestly', async () => {
    const pending = unimplementedJobs()
    assert.deepEqual(
      [...pending].sort(),
      [...ALL_JOB_NAMES].sort(),
      'Every processor is a stub as of Sprint 0. When one is implemented, remove it from the pending table and this assertion changes with it — deliberately, so the change is visible in a diff.',
    )

    await assert.rejects(
      () => PROCESSORS[ALL_JOB_NAMES[0] ?? 'upload.scan']({} as never),
      (error: unknown) => error instanceof JobNotImplementedError && error.roadmapItem.length > 0,
    )
  })
})
