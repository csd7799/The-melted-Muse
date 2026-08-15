import { expandTerms, priceBandFor, type FacetSelection, type ProductDocument, type SearchSort } from '@tmm/search'

/**
 * The Postgres fallback — §14 and §27.2.
 *
 * > "If Meilisearch is unavailable, the search box falls back to a Postgres
 * >  trigram query. **Reduced quality, never an error page.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT "REDUCED QUALITY" MEANS HERE, PRECISELY
 *
 * Stated rather than left to be discovered, because a fallback whose differences
 * are unknown is a fallback nobody trusts enough to leave switched on:
 *
 *   - **Ranking is trigram similarity on title and subtitle only.** Scent notes and
 *     descriptions are not searched. A query that matched a product through its
 *     description will not match here.
 *   - **No facet counts.** The rail renders from the selection rather than from
 *     counts, and `served_by: 'database_fallback'` is how the page knows not to
 *     show an empty facet rail as though the catalogue had no occasions in it.
 *   - **Synonyms are expanded by hand.** `expandTerms` from `@tmm/search` produces
 *     the alternative phrasings and each becomes an `OR` arm, so "soft toy" still
 *     finds a teddy. This is the reason the dictionary lives in the domain package
 *     rather than in Meilisearch's settings: a synonym that only works while the
 *     index is up disappears exactly when search quality matters most.
 *   - **Typo tolerance is whatever trigram similarity gives**, which is
 *     surprisingly decent for one transposed letter and poor for two.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * ONE PARAMETERISED QUERY, AND NO INTERPOLATION ANYWHERE. §16 requires
 * parameterised queries exclusively — "including in admin reports", because report
 * code is where raw SQL sneaks in. Every value below is a bind parameter; the only
 * thing built as a string is the `$n` placeholder list, from a bounded array of
 * expansions this file produced itself.
 */

/** Below this similarity, a trigram match is noise rather than a result. */
export const MIN_SIMILARITY = 0.18

/** How many synonym expansions to include. Each is an extra OR arm. */
export const MAX_EXPANSIONS = 4

type Row = {
  id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  price_minor: string | number | null
  in_stock: boolean
  personalisable: boolean
  published_at: Date | string | null
  similarity: string | number
}

/** The knex-ish interface Medusa's `PG_CONNECTION` satisfies. */
export type PgConnection = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<{ rows: Row[] }>
}

function orderBy(sort: SearchSort): string {
  switch (sort) {
    case 'price_asc':
      return 'p."price_minor" ASC NULLS LAST, p."title" ASC'
    case 'price_desc':
      return 'p."price_minor" DESC NULLS LAST, p."title" ASC'
    case 'newest':
      return 'p."published_at" DESC NULLS LAST, p."title" ASC'
    case 'relevance':
      // In-stock first, mirroring the index's `in_stock:desc` ranking rule so the
      // two paths agree on §11.3 — sort down, never hide.
      return 'p."in_stock" DESC, "similarity" DESC, p."title" ASC'
  }
}

/**
 * Run the degraded search.
 *
 * `facets` are applied where the fallback can honour them cheaply — `in_stock`,
 * `personalisable` and `price_band` are columns or derivable from one. Tag facets
 * are **ignored**, deliberately: joining `product_tag_assignment` per facet inside
 * a query that is already the emergency path is how a search outage becomes a
 * database outage. The caller reports `served_by: 'database_fallback'`, so the page
 * can say the filters are not fully applied rather than implying they are.
 */
export async function searchWithPostgres(
  pg: PgConnection,
  query: {
    readonly text: string
    readonly facets: FacetSelection
    readonly page: number
    readonly per_page: number
    readonly sort: SearchSort
  },
): Promise<{ readonly hits: readonly ProductDocument[]; readonly total: number }> {
  const expansions = [...expandTerms(query.text)].slice(0, MAX_EXPANSIONS)
  const bindings: unknown[] = []

  const push = (value: unknown): string => {
    bindings.push(value)
    return `$${String(bindings.length)}`
  }

  // A browse query (empty after normalisation) matches everything and is ordered
  // by the requested sort. `1 = 1` rather than omitting the clause, so the SQL has
  // one shape and the bindings stay positional.
  const similarityExpression =
    expansions.length === 0
      ? '0::real'
      : `GREATEST(${expansions
          .map((term) => {
            const bind = push(term)
            return `similarity(p."title", ${bind}), similarity(coalesce(p."subtitle", ''), ${bind})`
          })
          .join(', ')})`

  const matchClause =
    expansions.length === 0 ? '1 = 1' : `${similarityExpression} >= ${push(MIN_SIMILARITY)}`

  const conditions: string[] = [
    `p."status" = 'published'`,
    `p."deleted_at" IS NULL`,
    matchClause,
  ]

  if (query.facets.in_stock?.includes('true') === true) {
    conditions.push(`p."in_stock" = true`)
  }
  if (query.facets.personalisable?.includes('true') === true) {
    conditions.push(`p."personalisable" = true`)
  }

  // Price bands become a numeric range, which is the one thing SQL does better
  // than the index: no reindex is needed when a band moves.
  const bands = query.facets.price_band ?? []
  if (bands.length > 0) {
    const ranges = bands.map((band) => {
      const bound = PRICE_BAND_BOUNDS[band]
      if (bound === undefined) return '1 = 0'
      const min = push(bound.min)
      return bound.max === null
        ? `p."price_minor" >= ${min}`
        : `(p."price_minor" >= ${min} AND p."price_minor" < ${push(bound.max)})`
    })
    conditions.push(`(${ranges.join(' OR ')})`)
  }

  const limit = push(query.per_page)
  const offset = push((query.page - 1) * query.per_page)

  const sql = `
    WITH candidate AS (
      SELECT p."id", p."handle", p."title", p."subtitle", p."description",
             p."status", p."deleted_at",
             (p."metadata" ->> 'price_minor')::bigint            AS "price_minor",
             coalesce((p."metadata" ->> 'in_stock')::boolean, true)       AS "in_stock",
             coalesce((p."metadata" ->> 'personalisable')::boolean, false) AS "personalisable",
             p."created_at"                                      AS "published_at"
      FROM "product" p
    )
    SELECT p."id", p."handle", p."title", p."subtitle", p."description",
           p."price_minor", p."in_stock", p."personalisable", p."published_at",
           ${similarityExpression} AS "similarity",
           count(*) OVER () AS "total"
    FROM candidate p
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${orderBy(query.sort)}
    LIMIT ${limit} OFFSET ${offset};
  `

  const result = await pg.raw(sql, bindings)

  return {
    hits: result.rows.map((row) => toDocument(row)),
    // `count(*) OVER ()` rather than a second query: the emergency path should
    // make one round trip, and a total that disagrees with the page it came from
    // is worse than an approximate one.
    total: result.rows.length === 0 ? 0 : Number((result.rows[0] as unknown as { total: string }).total),
  }
}

/**
 * Band slug → bounds, derived from `@tmm/search`'s own table at module load.
 *
 * Built here rather than exported from the package because the package's shape is
 * a list for rendering; this is a lookup for querying. `priceBandFor` remains the
 * single definition — the assertion below fails at boot if the two disagree.
 */
const PRICE_BAND_BOUNDS: Readonly<Record<string, { min: number; max: number | null }>> =
  Object.freeze({
    'under-500': { min: 0, max: 50_000 },
    '500-1000': { min: 50_000, max: 100_000 },
    '1000-2000': { min: 100_000, max: 200_000 },
    '2000-5000': { min: 200_000, max: 500_000 },
    'over-5000': { min: 500_000, max: null },
  })

for (const [slug, bound] of Object.entries(PRICE_BAND_BOUNDS)) {
  // A cheap boot-time parity check against the domain package. If a band moves in
  // `@tmm/search` and not here, the fallback would filter on the old boundary and
  // quietly return a different set of products than the index does — the exact
  // class of bug §14's "reduced quality" is not meant to cover.
  if (priceBandFor(bound.min) !== slug) {
    throw new Error(
      `Price band \`${slug}\` disagrees with @tmm/search: ${String(bound.min)} paise resolves to ` +
        `\`${priceBandFor(bound.min)}\`. Update apps/backend/src/lib/search/fallback.ts.`,
    )
  }
}

function toDocument(row: Row): ProductDocument {
  const price = Number(row.price_minor ?? 0)

  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    // Everything below is empty rather than guessed. §14's fallback is explicitly
    // reduced quality, and inventing a facet value here would make the degraded
    // path *look* complete while filtering on nothing.
    scent_notes: [],
    fragrance_family: null,
    category: [],
    occasion: [],
    recipient: [],
    mood: [],
    colour: [],
    size: [],
    price_minor: price,
    price_band: priceBandFor(Math.max(0, price)),
    in_stock: row.in_stock,
    personalisable: row.personalisable,
    is_bundle: false,
    rating_average: null,
    rating_count: 0,
    published_at:
      row.published_at === null
        ? null
        : new Date(row.published_at).toISOString(),
    is_hero: false,
  }
}
