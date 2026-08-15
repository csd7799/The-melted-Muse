import { budgetBand, STEPS, type Answers, type Candidate } from '@tmm/gift-finder'

/**
 * The candidate query behind §13.2's finder.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE OCCASION IS FILTERED IN SQL AND EVERYTHING ELSE IS NOT
 *
 * `buildShortlist` filters and scores in memory, which is correct for a rule
 * engine and wrong for a catalogue that will not fit in one. The split is drawn at
 * the one condition the finder never relaxes:
 *
 *   - **Occasion is a hard filter and stays one**, so it belongs in the `WHERE`
 *     clause and bounds the result set to products that could plausibly be
 *     shortlisted.
 *   - **Recipient, mood and budget are relaxable**, so they must *not* be filtered
 *     here. Filtering them in SQL would hide exactly the rows the relaxation ladder
 *     needs to reach when the brief is too narrow, and the finder would return an
 *     empty shortlist rather than a widened one — with no way to tell the customer
 *     which part of their brief could not be met.
 *
 * The budget ceiling is applied loosely — one band above what was asked — for the
 * same reason: the ladder may widen by exactly one band, and the rows to widen into
 * have to be in the set.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Parameterised throughout (§16). The only interpolated text is a `$n` placeholder
 * built from this function's own bindings array.
 */

/** The knex-ish interface Medusa's `PG_CONNECTION` satisfies. */
export type PgConnection = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<{ rows: CandidateRow[] }>
}

type CandidateRow = {
  id: string
  handle: string
  title: string
  price_minor: string | number | null
  in_stock: boolean
  personalisable: boolean
  is_hero: boolean
  occasion: string[] | null
  recipient: string[] | null
  mood: string[] | null
  rating_average: string | number | null
  rating_count: string | number | null
}

/** How many products the scorer is given. Well above a shortlist of six, and bounded. */
export const CANDIDATE_LIMIT = 200

export async function giftFinderCandidates(
  pg: PgConnection,
  answers: Answers,
): Promise<readonly Candidate[]> {
  const occasion = answers[STEPS.OCCASION]
  const band = budgetBand(answers[STEPS.BUDGET] ?? 'open')

  // One band of headroom, because the ladder may widen by exactly one. `null`
  // (the open band) means no ceiling at all.
  const ceiling = band.max_minor === null ? null : band.max_minor * 2

  const bindings: unknown[] = []
  const push = (value: unknown): string => {
    bindings.push(value)
    return `$${String(bindings.length)}`
  }

  const conditions = [`p."status" = 'published'`, `p."deleted_at" IS NULL`]

  if (occasion !== undefined) {
    conditions.push(`EXISTS (
      SELECT 1 FROM "product_tag_assignment" t
      WHERE t."product_id" = p."id" AND t."deleted_at" IS NULL
        AND t."dimension" = 'occasion' AND t."value" = ${push(occasion)}
    )`)
  }

  if (ceiling !== null) {
    conditions.push(`coalesce((p."metadata" ->> 'price_minor')::bigint, 0) < ${push(ceiling)}`)
  }

  const limit = push(CANDIDATE_LIMIT)

  const sql = `
    SELECT p."id", p."handle", p."title",
           coalesce((p."metadata" ->> 'price_minor')::bigint, 0)          AS "price_minor",
           coalesce((p."metadata" ->> 'in_stock')::boolean, true)         AS "in_stock",
           coalesce((p."metadata" ->> 'personalisable')::boolean, false)  AS "personalisable",
           coalesce((p."metadata" ->> 'is_hero')::boolean, false)         AS "is_hero",
           coalesce(tags."occasion", '{}')                                AS "occasion",
           coalesce(tags."recipient", '{}')                               AS "recipient",
           coalesce(tags."mood", '{}')                                    AS "mood",
           reviews."rating_average",
           coalesce(reviews."rating_count", 0)                            AS "rating_count"
    FROM "product" p
    LEFT JOIN (
      SELECT t."product_id",
             array_agg(t."value") FILTER (WHERE t."dimension" = 'occasion')  AS "occasion",
             array_agg(t."value") FILTER (WHERE t."dimension" = 'recipient') AS "recipient",
             array_agg(t."value") FILTER (WHERE t."dimension" = 'mood')      AS "mood"
      FROM "product_tag_assignment" t
      WHERE t."deleted_at" IS NULL
      GROUP BY t."product_id"
    ) tags ON tags."product_id" = p."id"
    LEFT JOIN (
      -- Published reviews only. A pending review contributing to a rating the
      -- finder cites is a moderation queue with a public side effect.
      SELECT r."product_id",
             round(avg(r."rating")::numeric, 2) AS "rating_average",
             count(*)                           AS "rating_count"
      FROM "review" r
      WHERE r."moderation_state" = 'published' AND r."deleted_at" IS NULL
      GROUP BY r."product_id"
    ) reviews ON reviews."product_id" = p."id"
    WHERE ${conditions.join(' AND ')}
    -- Deterministic, so a shared shortlist code resolves to the same six products
    -- for the recipient as it did for the sender.
    ORDER BY p."handle" ASC
    LIMIT ${limit};
  `

  const result = await pg.raw(sql, bindings)

  return result.rows.map((row) => ({
    id: row.id,
    handle: row.handle,
    title: row.title,
    price_minor: Number(row.price_minor ?? 0),
    in_stock: row.in_stock,
    personalisable: row.personalisable,
    is_hero: row.is_hero,
    occasion: row.occasion ?? [],
    recipient: row.recipient ?? [],
    mood: row.mood ?? [],
    rating_average: row.rating_average === null ? null : Number(row.rating_average),
    rating_count: Number(row.rating_count ?? 0),
  }))
}
