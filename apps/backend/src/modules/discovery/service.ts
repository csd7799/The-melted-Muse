import { randomUUID } from 'node:crypto'

import type { Context } from '@medusajs/framework/types'
import { InjectTransactionManager, MedusaContext, MedusaService } from '@medusajs/framework/utils'

import { GiftFinderShortlist } from './models/gift-finder-shortlist'
import { SearchQueryLog } from './models/search-query-log'

/**
 * The discovery module's service — roadmap **E9**.
 *
 * Holds no rules. `@tmm/search` decides what a query means and `@tmm/gift-finder`
 * decides what a brief returns; this reads and writes rows, which is the same
 * division the catalogue and order-lifecycle modules already use.
 *
 * Two methods are raw SQL rather than generated calls, and both for the same
 * reason: they are **upserts under concurrency**. An instant-search field on a
 * festive evening produces many writes for the same normalised query, and a
 * read-then-write would either lose counts or deadlock.
 */
class DiscoveryModuleService extends MedusaService({
  SearchQueryLog,
  GiftFinderShortlist,
}) {
  /**
   * Record one search.
   *
   * Fire-and-forget from the route's point of view: a failed log write must never
   * fail a search. The route calls this without awaiting the result and logs its
   * rejection, because §27.2's graceful-degradation rule applies to our own
   * analytics before it applies to anyone else's.
   */
  async logSearch(entry: {
    index: string
    raw: string
    normalised: string
    synonym_classes: readonly string[]
    facets: Record<string, readonly string[]>
    result_count: number
    served_by: 'index' | 'database_fallback'
    session_hash: string | null
    occurred_at: Date
  }): Promise<void> {
    /**
     * One cast, at one boundary.
     *
     * `model.json()` is typed as `Record<string, unknown>` by the generated
     * service, but a JSON **array** is an equally legal value for a `jsonb`
     * column — and `synonym_classes` is a list by nature. Casting the payload
     * once here is the narrow fix; widening the model to accept `unknown` would
     * remove the type check from every other field on the row.
     */
    const create = this.createSearchQueryLogs as unknown as (
      data: Record<string, unknown>,
    ) => Promise<unknown>

    await create({
      index: entry.index,
      raw: entry.raw,
      normalised: entry.normalised,
      synonym_classes: [...entry.synonym_classes],
      facets: entry.facets,
      result_count: entry.result_count,
      served_by: entry.served_by,
      clicked_position: null,
      session_hash: entry.session_hash,
      occurred_at: entry.occurred_at,
    })
  }

  /**
   * §13.1's popular searches and §28.4's zero-result report, in one query each.
   *
   * Grouped in SQL rather than in TypeScript because the report reads a window of
   * every query the shop has received, and pulling that into memory to reduce it
   * is a report that gets slower every week until somebody removes it.
   */
  @InjectTransactionManager()
  async searchInsights(
    input: { since: Date; limit: number },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{
    popular: { normalised: string; search_count: number; zero_result_count: number }[]
    zero_result: { normalised: string; searches: number; sessions: number }[]
  }> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const popularRows = await manager.execute(
      `SELECT "normalised",
              count(*)                                        AS "search_count",
              count(*) FILTER (WHERE "result_count" = 0)       AS "zero_result_count"
       FROM "search_query_log"
       WHERE "occurred_at" >= ?::timestamptz AND "deleted_at" IS NULL
       GROUP BY "normalised"
       ORDER BY "search_count" DESC
       LIMIT ?;`,
      [input.since, input.limit * 4],
    )

    // Distinct sessions first: one frustrated visitor retrying eight times is one
    // unmet need, and ordering by raw count puts them at the top of the report.
    const zeroRows = await manager.execute(
      `SELECT "normalised",
              count(*)                          AS "searches",
              count(DISTINCT coalesce("session_hash", "id")) AS "sessions"
       FROM "search_query_log"
       WHERE "occurred_at" >= ?::timestamptz
         AND "result_count" = 0
         AND "served_by" = 'index'
         AND "deleted_at" IS NULL
       GROUP BY "normalised"
       ORDER BY "sessions" DESC, "searches" DESC
       LIMIT ?;`,
      [input.since, input.limit],
    )

    return {
      popular: popularRows.map((row) => ({
        normalised: String(row['normalised']),
        search_count: Number(row['search_count']),
        zero_result_count: Number(row['zero_result_count']),
      })),
      zero_result: zeroRows.map((row) => ({
        normalised: String(row['normalised']),
        searches: Number(row['searches']),
        sessions: Number(row['sessions']),
      })),
    }
  }

  /**
   * Record a shortlist, or bump the one that already exists for this brief.
   *
   * `ON CONFLICT … DO UPDATE` in one statement. Two customers answering the same
   * three questions at the same moment must not produce two rows for one code —
   * the code is unique, so the second insert would fail rather than count.
   *
   * The product list is **overwritten** on a repeat build rather than appended to:
   * the catalogue moves, and the question the row answers is "what does this brief
   * return", not "what did it once return".
   */
  @InjectTransactionManager()
  async recordShortlist(
    input: {
      code: string
      answers: Record<string, string>
      product_ids: readonly string[]
      relaxations: readonly { dropped: string; explanation: string }[]
      occurred_at: Date
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    await manager.execute(
      `INSERT INTO "gift_finder_shortlist"
         ("id", "code", "answers", "product_ids", "relaxations", "result_count",
          "run_count", "share_count", "first_built_at", "last_built_at", "created_at", "updated_at")
       VALUES (?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, 1, 0, ?::timestamptz, ?::timestamptz, now(), now())
       ON CONFLICT ("code") DO UPDATE SET
         "product_ids"   = excluded."product_ids",
         "relaxations"   = excluded."relaxations",
         "result_count"  = excluded."result_count",
         "run_count"     = "gift_finder_shortlist"."run_count" + 1,
         "last_built_at" = excluded."last_built_at",
         "updated_at"    = now();`,
      [
        `gfs_${randomUUID()}`,
        input.code,
        JSON.stringify(input.answers),
        JSON.stringify([...input.product_ids]),
        JSON.stringify([...input.relaxations]),
        input.product_ids.length,
        input.occurred_at,
        input.occurred_at,
      ],
    )
  }

  /** §13.2's shareability, counted. No identity attached — see the model. */
  @InjectTransactionManager()
  async countShare(
    input: { code: string },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    await manager.execute(
      `UPDATE "gift_finder_shortlist"
       SET "share_count" = "share_count" + 1, "updated_at" = now()
       WHERE "code" = ?;`,
      [input.code],
    )
  }
}

export default DiscoveryModuleService
