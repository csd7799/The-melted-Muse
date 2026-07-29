/**
 * The worker process.
 *
 * Boot order matters and is the whole content of this file: validate config,
 * build the driver, register every processor, install signal handlers, *then*
 * start consuming. Starting before the handlers are installed leaves a window
 * in which SIGTERM kills a process holding a job — small, but it is exactly the
 * window a rolling deploy lands in.
 *
 * @see TECHNICAL_ARCHITECTURE.md §2 — why workers are a separate deployable (A2)
 */

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.ts'
import { createQueue } from './queue/driver.ts'
import { PROCESSORS, unimplementedJobs } from './processors/registry.ts'
import { ALL_JOB_NAMES } from './jobs/names.ts'
import type { JobProcessor } from './queue/port.ts'

export async function main(): Promise<void> {
  const config = loadConfig(process.env)
  const { queue, info } = createQueue(config.queueDriver, config.redisUrl)

  for (const name of ALL_JOB_NAMES) {
    queue.register(name, PROCESSORS[name] as JobProcessor<typeof name>)
  }

  const pendingJobs = unimplementedJobs()

  let shuttingDown = false

  const stop = (signal: string): void => {
    // A second signal during shutdown is an operator saying "I meant it".
    // Honour it rather than ignoring it, but say what is being abandoned.
    if (shuttingDown) {
      console.warn(`[workers] ${signal} again during shutdown — exiting immediately.`)
      process.exit(1)
    }
    shuttingDown = true
    console.info(`[workers] ${signal} — draining, up to ${config.shutdownGraceMs}ms.`)

    queue.shutdown(config.shutdownGraceMs).then(
      () => {
        console.info('[workers] drained cleanly.')
        process.exit(0)
      },
      (error: unknown) => {
        console.error('[workers] shutdown failed', error)
        process.exit(1)
      },
    )
  }

  process.on('SIGTERM', () => {
    stop('SIGTERM')
  })
  process.on('SIGINT', () => {
    stop('SIGINT')
  })

  await queue.start()

  console.info(
    `[workers] up — driver=${info.driver} durable=${String(info.durable)} env=${config.nodeEnv} ` +
      `jobs=${String(ALL_JOB_NAMES.length)} unimplemented=${String(pendingJobs.length)}`,
  )
  if (!info.durable) {
    console.warn(
      '[workers] this queue is NOT durable — every pending job is lost on restart. Development only.',
    )
  }
  if (pendingJobs.length > 0) {
    console.warn(`[workers] stubs awaiting their sprint: ${pendingJobs.join(', ')}`)
  }
}

/**
 * `main` is exported for tests; this guard is what makes the file runnable too.
 *
 * It compares resolved paths rather than using
 * `import.meta.url.endsWith('main.ts')`, which is true when the module is
 * merely *imported* as well — so a test importing `main` would boot a real
 * worker, install signal handlers and never return.
 */
const isEntryPoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isEntryPoint) {
  main().catch((error: unknown) => {
    console.error('[workers] failed to start', error)
    process.exit(1)
  })
}
