import { requiresReindex, toProductDocument, type IndexableProduct } from '@tmm/search'

import {
  applyIndexSettings,
  deleteDocuments,
  searchConfig,
  upsertDocuments,
  type SearchConfig,
} from './meilisearch'

/**
 * The indexer — gap **G8**'s operational half.
 *
 * §14 states the strategy: *"domain events → outbox → indexer worker. Product
 * publish, price change, stock transition to/from zero, and tag edits all enqueue.
 * A nightly full reconcile catches drift."*
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS RUNS IN THE BACKEND AND NOT IN THE WORKER TIER, YET
 *
 * §2 puts index sync in the worker tier and `apps/workers` has the job names
 * registered as stubs. Moving it there needs the worker process to hold database
 * credentials and a Meilisearch key, which is the same step **OQ15** deferred for
 * outbox dispatch — and for the same reason: it is worth making when the effect
 * handlers exist and their throughput justifies a second process, not before.
 *
 * So this lives beside `jobs/outbox-dispatcher.ts`, which is the precedent. The
 * two jobs that call it are thin; the day the worker tier takes over, they are what
 * moves, and this file does not change.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NO WATERMARK TABLE, AND THAT IS A DELIBERATE TRADE
 *
 * The incremental pass selects products whose `updated_at` falls inside a lookback
 * window rather than tracking a cursor. Three reasons:
 *
 *   1. **Upserts are idempotent**, so re-indexing a product that has not changed
 *      costs one request and produces the identical document. Overlap is free.
 *   2. **It self-heals.** A watermark that fails to advance silently stops
 *      indexing; a window that is wider than the schedule interval catches up on
 *      its own after a deploy, a crash, or a Meilisearch outage shorter than the
 *      window.
 *   3. **There is no second source of truth to get out of step.** §14 is explicit
 *      that the index is derived data, *"rebuildable from Postgres in minutes, and
 *      therefore never backed up"* — a cursor row would be the one piece of
 *      index state that was not.
 *
 * The cost, stated: an outage longer than {@link INCREMENTAL_LOOKBACK_MINUTES}
 * leaves changes unindexed until the nightly reconcile. That is the reconcile's job
 * and §14 asks for it anyway.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Wider than the schedule interval on purpose — see the header. */
export const INCREMENTAL_LOOKBACK_MINUTES = 30

/** Documents per Meilisearch request. */
export const INDEX_BATCH_SIZE = 100

/** The knex-ish interface Medusa's `PG_CONNECTION` satisfies. */
export type PgConnection = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<{ rows: ProductRow[] }>
}

type ProductRow = {
  id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  status: string
  price_minor: string | number | null
  in_stock: boolean
  personalisable: boolean
  is_bundle: boolean
  is_hero: boolean
  fragrance_family: string | null
  scent_notes: string[] | null
  categories: string[] | null
  tag_dimensions: string[] | null
  tag_values: string[] | null
  option_names: string[] | null
  option_values: string[] | null
  rating_average: string | number | null
  rating_count: string | number | null
  published_at: Date | string | null
}

/**
 * The projection query.
 *
 * One statement with aggregate sub-selects rather than a query per product: the
 * nightly reconcile reads the whole catalogue, and N+1 over a few hundred products
 * is a reconcile that gets slower every month until somebody switches it off.
 *
 * `status` and `published_at` are both selected because the indexer needs to tell
 * three cases apart — published (index it), unpublished (delete it), never
 * published (do nothing). `requiresReindex` makes that distinction and this query
 * is what feeds it.
 */
const PROJECTION = `
  SELECT p."id", p."handle", p."title", p."subtitle", p."description", p."status",
         coalesce((p."metadata" ->> 'price_minor')::bigint, 0)             AS "price_minor",
         coalesce((p."metadata" ->> 'in_stock')::boolean, true)            AS "in_stock",
         coalesce((p."metadata" ->> 'personalisable')::boolean, false)     AS "personalisable",
         coalesce((p."metadata" ->> 'is_bundle')::boolean, false)          AS "is_bundle",
         coalesce((p."metadata" ->> 'is_hero')::boolean, false)            AS "is_hero",
         p."metadata" ->> 'fragrance_family'                               AS "fragrance_family",
         notes."scent_notes",
         cats."categories",
         tags."tag_dimensions",
         tags."tag_values",
         opts."option_names",
         opts."option_values",
         reviews."rating_average",
         coalesce(reviews."rating_count", 0)                               AS "rating_count",
         -- §14 indexes only published products, and published_at is what says so.
         CASE WHEN p."status" = 'published' THEN coalesce(p."updated_at", p."created_at") END
                                                                          AS "published_at"
  FROM "product" p
  LEFT JOIN LATERAL (
    SELECT array_agg(value) AS "scent_notes"
    FROM jsonb_array_elements_text(coalesce(p."metadata" -> 'scent_notes', '[]'::jsonb))
  ) notes ON true
  LEFT JOIN (
    SELECT pc."product_id", array_agg(c."handle") AS "categories"
    FROM "product_category_product" pc
    JOIN "product_category" c ON c."id" = pc."product_category_id"
    GROUP BY pc."product_id"
  ) cats ON cats."product_id" = p."id"
  LEFT JOIN (
    SELECT t."product_id",
           array_agg(t."dimension") AS "tag_dimensions",
           array_agg(t."value")     AS "tag_values"
    FROM "product_tag_assignment" t
    WHERE t."deleted_at" IS NULL
    GROUP BY t."product_id"
  ) tags ON tags."product_id" = p."id"
  LEFT JOIN (
    SELECT o."product_id",
           array_agg(o."title") AS "option_names",
           array_agg(v."value") AS "option_values"
    FROM "product_option" o
    JOIN "product_option_value" v ON v."option_id" = o."id"
    WHERE o."deleted_at" IS NULL AND v."deleted_at" IS NULL
    GROUP BY o."product_id"
  ) opts ON opts."product_id" = p."id"
  LEFT JOIN (
    -- Published reviews only. A pending review moving a rating in the index is a
    -- moderation queue with a public side effect.
    SELECT r."product_id",
           round(avg(r."rating")::numeric, 2) AS "rating_average",
           count(*)                           AS "rating_count"
    FROM "review" r
    WHERE r."moderation_state" = 'published' AND r."deleted_at" IS NULL
    GROUP BY r."product_id"
  ) reviews ON reviews."product_id" = p."id"
  WHERE p."deleted_at" IS NULL
`

function toIndexable(row: ProductRow): IndexableProduct {
  const dimensions = row.tag_dimensions ?? []
  const values = row.tag_values ?? []
  const optionNames = row.option_names ?? []
  const optionValues = row.option_values ?? []

  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    scent_notes: row.scent_notes ?? [],
    fragrance_family: row.fragrance_family,
    categories: row.categories ?? [],
    // `array_agg` returns two parallel arrays rather than a composite, which is
    // cheaper in SQL and has to be zipped here. Bounded by the shorter of the two
    // so a malformed row cannot read past the end of one of them.
    tags: dimensions
      .slice(0, Math.min(dimensions.length, values.length))
      .map((dimension, index) => ({ dimension, value: values[index] as string })),
    option_values: optionNames
      .slice(0, Math.min(optionNames.length, optionValues.length))
      .map((option, index) => ({ option, value: optionValues[index] as string })),
    price_minor: Number(row.price_minor ?? 0),
    in_stock: row.in_stock,
    personalisable: row.personalisable,
    is_bundle: row.is_bundle,
    is_hero: row.is_hero,
    rating_average: row.rating_average === null ? null : Number(row.rating_average),
    rating_count: Number(row.rating_count ?? 0),
    published_at:
      row.published_at === null || row.published_at === undefined
        ? null
        : new Date(row.published_at).toISOString(),
  }
}

export type ReindexResult = {
  readonly scanned: number
  readonly upserted: number
  readonly deleted: number
  readonly skipped: 'not_configured' | null
}

/**
 * Reindex a slice of the catalogue.
 *
 * `since === null` means the whole thing — the nightly reconcile. Otherwise only
 * products touched inside the window.
 *
 * **Deletes only run on a full pass.** An incremental pass sees a product that was
 * unpublished inside the window and deletes it correctly, but it cannot see one
 * unpublished before the window and missed at the time; only a full scan can, and
 * only a full scan is safe to derive deletions from. An incremental pass that
 * deleted everything it did not see would empty the index on every run.
 */
export async function reindexProducts(
  pg: PgConnection,
  options: { readonly since: Date | null },
): Promise<ReindexResult> {
  let config: SearchConfig | null
  try {
    config = searchConfig()
  } catch (error) {
    // A configured host with no key. The route degrades to the fallback; the
    // indexer must not, because writing to an unauthenticated index is the
    // failure the check exists to prevent.
    throw error instanceof Error ? error : new Error(String(error))
  }

  if (config === null) {
    return { scanned: 0, upserted: 0, deleted: 0, skipped: 'not_configured' }
  }

  // Idempotent, and cheap. Running it before every pass is what guarantees a
  // freshly created index has the ranking §14 specifies — an index built by a
  // first upsert with default settings ranks a description match level with a
  // title match, and the symptom is "search feels wrong" rather than an error.
  await applyIndexSettings(config)

  const full = options.since === null
  const sql = full
    ? `${PROJECTION} ORDER BY p."id"`
    : `${PROJECTION} AND coalesce(p."updated_at", p."created_at") >= $1::timestamptz ORDER BY p."id"`

  const result = await pg.raw(sql, full ? [] : [options.since])

  const upserts: Record<string, unknown>[] = []
  const deletions: string[] = []

  for (const row of result.rows) {
    const indexable = toIndexable(row)

    // `requiresReindex(null, after)` is the right call here: this is a projection
    // of current state, not a diff, so "would this product have a document" is the
    // question — and the function already answers it, including the case where an
    // unpublished product must be removed rather than updated.
    const action = requiresReindex(null, indexable)

    if (action === 'upsert') {
      upserts.push(toProductDocument(indexable) as unknown as Record<string, unknown>)
    } else if (full) {
      // Only on a full pass. See the note above.
      deletions.push(indexable.id)
    }
  }

  for (let start = 0; start < upserts.length; start += INDEX_BATCH_SIZE) {
    await upsertDocuments(config, 'products', upserts.slice(start, start + INDEX_BATCH_SIZE))
  }

  for (let start = 0; start < deletions.length; start += INDEX_BATCH_SIZE) {
    await deleteDocuments(config, 'products', deletions.slice(start, start + INDEX_BATCH_SIZE))
  }

  return {
    scanned: result.rows.length,
    upserted: upserts.length,
    deleted: deletions.length,
    skipped: null,
  }
}
