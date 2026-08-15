import type { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import {
  INCREMENTAL_LOOKBACK_MINUTES,
  reindexProducts,
  type PgConnection,
} from '../lib/search/reindex'

/**
 * The incremental index sync — gap **G8**.
 *
 * Reindexes products touched inside the lookback window. `reindex.ts` explains why
 * the window is wider than this schedule and why there is no watermark row.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A FAILURE HERE IS A WARNING, NOT AN ERROR
 *
 * §14 makes the index derived data with a Postgres fallback behind it, so a run
 * that cannot reach Meilisearch has not broken anything a customer can see — the
 * search box degrades and says so. Throwing would fill the log with stack traces
 * during an outage the system is designed to survive, which is how a real error
 * later gets scrolled past.
 *
 * What it does log, on every failed run, is the fact that the index is drifting.
 * That is the thing somebody needs to know: search still works, and it is working
 * on data that is getting older.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export default async function searchIndexSync(container: MedusaContainer): Promise<void> {
  const logger = container.resolve('logger') as {
    info: (message: string) => void
    warn: (message: string) => void
  }
  const pg = container.resolve<PgConnection>(ContainerRegistrationKeys.PG_CONNECTION)

  const since = new Date(Date.now() - INCREMENTAL_LOOKBACK_MINUTES * 60_000)

  try {
    const result = await reindexProducts(pg, { since })

    if (result.skipped === 'not_configured') {
      // Once per run, and deliberately not silent: a store whose search has
      // quietly been on the fallback for a month is a store whose facets have
      // never worked, and nobody noticed because nothing errored.
      logger.info(
        '[index.sync] MEILISEARCH_HOST is unset — search is serving the Postgres fallback ' +
          '(§14). Nothing was indexed.',
      )
      return
    }

    if (result.upserted > 0 || result.deleted > 0) {
      logger.info(
        `[index.sync] ${result.scanned} scanned, ${result.upserted} upserted, ` +
          `${result.deleted} deleted.`,
      )
    }
  } catch (error) {
    logger.warn(
      `[index.sync] the index is drifting — search still answers from the Postgres fallback, ` +
        `on data that is getting older: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

export const config = {
  name: 'search-index-sync',
  /**
   * Every five minutes, against a thirty-minute lookback.
   *
   * The overlap is the recovery mechanism: a run that fails, a deploy that skips
   * one, or a Meilisearch restart inside half an hour all catch up on their own,
   * with no state to repair. §14's freshness expectation is a publish appearing in
   * search "within minutes", not within seconds — the PDP is served from the
   * database and is correct immediately either way.
   */
  schedule: '*/5 * * * *',
}
