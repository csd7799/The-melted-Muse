import type { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { reindexProducts, type PgConnection } from '../lib/search/reindex'

/**
 * The nightly full reconcile — §14: *"A nightly full reconcile catches drift."*
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS THE ONLY PASS THAT DELETES, AND THAT IS WHY IT EXISTS
 *
 * The incremental job sees a product unpublished inside its window and removes the
 * document correctly. It cannot see one unpublished during an outage, or before the
 * window, or by a path that did not touch `updated_at` — and it must not try, since
 * deleting everything it did not see would empty the index on every run.
 *
 * A full scan can, because absence from the result set means something on a full
 * scan and nothing on a partial one. So the two jobs are not the same job at two
 * frequencies: one keeps the index current, the other is the only thing that can
 * remove a document that should never have stayed.
 *
 * The failure this closes is specific and expensive: a festive drop prepared eight
 * weeks ahead (§11.2) is unpublished after the campaign, the delete is missed, and
 * the product stays searchable — the same catalogue leak the PDP's 404-not-403 rule
 * exists to prevent, arriving through a different door.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Cheap to run at any catalogue size this business will reach: §14 calls the index
 * "rebuildable from Postgres in minutes", and a launch catalogue is one query and a
 * few hundred documents.
 */
export default async function searchIndexReconcile(container: MedusaContainer): Promise<void> {
  const logger = container.resolve('logger') as {
    info: (message: string) => void
    warn: (message: string) => void
  }
  const pg = container.resolve<PgConnection>(ContainerRegistrationKeys.PG_CONNECTION)

  try {
    const result = await reindexProducts(pg, { since: null })

    if (result.skipped === 'not_configured') {
      logger.info('[index.reconcile] MEILISEARCH_HOST is unset — nothing to reconcile.')
      return
    }

    logger.info(
      `[index.reconcile] full pass: ${result.scanned} scanned, ${result.upserted} upserted, ` +
        `${result.deleted} removed.`,
    )
  } catch (error) {
    // Warn rather than throw, as with the incremental job — but this one always
    // logs, successful or not. A reconcile that has silently not run for a week is
    // indistinguishable from one that ran and found nothing, and only one of those
    // is fine.
    logger.warn(
      `[index.reconcile] the nightly reconcile did not complete, so an unpublished product may ` +
        `still be searchable: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

export const config = {
  name: 'search-index-reconcile',
  /**
   * 03:20, daily. Off the top of the hour on purpose — every other scheduled job
   * anybody writes lands on `0`, and a reconcile that reads the whole catalogue
   * should not contend with a backup or a retention purge for the same minute.
   *
   * The container runs in UTC (ADR 0003 puts hosting in Singapore), so this is
   * roughly 08:50 IST — after the overnight orders and before the working day,
   * which is when a drifted index would first be noticed.
   */
  schedule: '20 3 * * *',
}
