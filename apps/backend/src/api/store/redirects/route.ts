import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'

import { CATALOGUE_MODULE } from '../../../modules/catalogue'
import type CatalogueModuleService from '../../../modules/catalogue/service'

/**
 * `GET /store/redirects` — §9.3's stored 301s, as the storefront reads them.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WHOLE TABLE, NOT A LOOKUP BY PATH
 *
 * The obvious design is `GET /store/redirects/resolve?path=/old` — one row per
 * request. It is the wrong shape here, and the reason is where the caller runs.
 *
 * The consumer is Next's **middleware**, which executes before every request
 * that is not a static asset. A per-request lookup would put a network round
 * trip to Postgres in front of every page view on the site, to answer "no" for
 * essentially all of them — a redirect table's hit rate is close to zero by
 * construction, because it only matches URLs that no longer exist.
 *
 * Serving the whole table lets the middleware hold it in memory and answer from
 * a `Map`. At this catalogue's size the table is tens of rows; `MAX_ROWS` bounds
 * it and the response says when it was hit, so the day it stops being tens of
 * rows is a day somebody finds out rather than a day the tail silently stops
 * redirecting.
 *
 * WHY IT IS A STORE ROUTE AND NOT ADMIN
 *
 * Nothing here is confidential — every row is a URL that used to be public and a
 * URL that is public now. Putting it behind admin authentication would mean the
 * storefront held an admin credential, which §3's tier table forbids outright:
 * the storefront "holds no secrets, makes no privileged unauthenticated calls".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.3  URL structure — slug immutability
 * @see §25.1 Technical SEO — 301 for permanent moves, no chains
 * @see apps/storefront/middleware.ts — the consumer
 */

/**
 * How many rows one response carries.
 *
 * Two thousand is far above any plausible rename history for this catalogue and
 * small enough to hold in a middleware's memory without thought. Hitting it
 * means the table has grown into something that needs a per-path lookup and a
 * cache in front of it, which is a design change rather than a bigger number.
 */
const MAX_ROWS = 2000

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  const rows = await catalogue.listRedirects(
    {},
    {
      select: ['from_path', 'to_path', 'status_code'],
      take: MAX_ROWS,
      // Stable order, so two consecutive responses that differ do so because the
      // table changed rather than because Postgres felt like it. The storefront
      // takes the first row on a duplicated `from_path`; that tie-break is only
      // deterministic if the order is.
      order: { from_path: 'ASC' },
    },
  )

  /*
   * `Cache-Control` rather than a Next revalidation tag, because the caller is
   * middleware and middleware does not participate in Next's data cache. Five
   * minutes is the window in which a newly-created redirect starts working — long
   * enough that this is not a per-request cost, short enough that an owner who
   * renames a product and tests the old URL sees it work before they give up.
   *
   * `stale-while-revalidate` means a slow backend never blocks a page load: the
   * middleware keeps serving the previous table while a refresh is in flight.
   */
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600')

  res.status(200).json({
    redirects: rows.map((row: { from_path: string; to_path: string; status_code: number }) => ({
      from: row.from_path,
      to: row.to_path,
      status: row.status_code,
    })),
    /*
     * Reported rather than left to be inferred. A truncated table silently stops
     * redirecting its tail, which surfaces as 404s on URLs nobody is watching.
     */
    truncated: rows.length >= MAX_ROWS,
  })
}
