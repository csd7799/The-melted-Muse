/**
 * The storefront's discovery client — §13.1 and §13.2.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE ENVIRONMENT IS READ AT CALL TIME AND NOT AT MODULE SCOPE
 *
 * Next inlines a module-scope `process.env` read into the build, which would bake
 * a build-machine URL into the artefact and make one build undeployable to two
 * environments (§17.1, gap G12). Every other client in `lib/` does the same and
 * for the same reason.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NEITHER FUNCTION THROWS ON A BACKEND FAILURE. §14 commits to degrading search
 * rather than failing it, and §13.2's finder is a discovery surface. Both return a
 * shape the page can render as "we could not search just now", which is a page
 * with a search box on it rather than an error screen.
 */

function backend(): { url: string; headers: Record<string, string> } {
  const url = process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000'
  const key = process.env['MEDUSA_PUBLISHABLE_KEY']

  return {
    url: url.replace(/\/+$/u, ''),
    headers: key === undefined ? {} : { 'x-publishable-api-key': key },
  }
}

/** One search hit, as the grid renders it. */
export type SearchHit = {
  readonly id: string
  readonly handle: string
  readonly title: string
  readonly subtitle: string | null
  readonly price_minor: number
  readonly in_stock: boolean
  readonly personalisable: boolean
  readonly rating_average: number | null
  readonly rating_count: number
}

export type FacetGroup = {
  readonly facet: string
  readonly values: readonly { readonly value: string; readonly count: number }[]
}

export type RecoveryRung = {
  readonly strategy: string
  readonly text: string
  readonly explanation: string
}

export type SearchAnswer = {
  readonly hits: readonly SearchHit[]
  readonly total: number
  readonly facets: readonly FacetGroup[]
  /**
   * `database_fallback` means the facet counts are **absent, not zero** (§14).
   * The page reads this rather than inferring it from an empty array, because an
   * empty rail rendered as a real answer says the shop has no occasions in it.
   */
  readonly served_by: 'index' | 'database_fallback' | 'unavailable'
  readonly recovery: readonly RecoveryRung[]
  readonly popular_searches: readonly string[]
}

const EMPTY: SearchAnswer = {
  hits: [],
  total: 0,
  facets: [],
  served_by: 'unavailable',
  recovery: [],
  popular_searches: [],
}

export async function search(params: {
  readonly q: string
  readonly page?: number
  readonly sort?: string
  readonly facets?: Readonly<Record<string, readonly string[]>>
}): Promise<SearchAnswer> {
  const { url, headers } = backend()

  const query = new URLSearchParams({ q: params.q })
  if (params.page !== undefined && params.page > 1) query.set('page', String(params.page))
  if (params.sort !== undefined && params.sort !== 'relevance') query.set('sort', params.sort)
  for (const [facet, values] of Object.entries(params.facets ?? {})) {
    if (values.length > 0) query.set(`facet[${facet}]`, values.join(','))
  }

  try {
    const response = await fetch(`${url}/store/search?${query.toString()}`, {
      headers,
      // §27.4 — search results are not edge-cached. A cached result set can show a
      // price or a stock state that is not true, which is the one thing that rule
      // exists to prevent.
      cache: 'no-store',
    })

    if (!response.ok) return EMPTY
    return (await response.json()) as SearchAnswer
  } catch {
    return EMPTY
  }
}

/* ── §13.2 — the gift finder ──────────────────────────────────────────────── */

export type FinderStep = {
  readonly step: string
  readonly question: string
  readonly skippable: boolean
  readonly options: readonly { readonly value: string; readonly label: string }[]
}

export type ShortlistEntry = {
  readonly product_id: string
  readonly handle: string
  readonly title: string
  readonly price_minor: number
  readonly reasons: readonly string[]
}

export type FinderAnswer = {
  readonly complete: boolean
  readonly next_step: string | null
  readonly progress: { readonly answered: number; readonly required: number }
  readonly shortlist:
    | {
        readonly code: string
        readonly entries: readonly ShortlistEntry[]
        /** Printed above the results. The finder never widens a brief silently. */
        readonly relaxations: readonly { readonly dropped: string; readonly explanation: string }[]
      }
    | null
}

export async function finderSteps(): Promise<readonly FinderStep[]> {
  const { url, headers } = backend()

  try {
    const response = await fetch(`${url}/store/gift-finder`, {
      headers,
      // The questions are §21.2 tag values and change only with a deploy, so an
      // hour of caching costs nothing and removes a round trip from the first
      // question — which is the one a customer waits on.
      next: { revalidate: 3_600 },
    })
    if (!response.ok) return []
    return ((await response.json()) as { steps: readonly FinderStep[] }).steps
  } catch {
    return []
  }
}

export async function buildShortlist(
  answers: Readonly<Record<string, string>>,
): Promise<FinderAnswer | null> {
  const { url, headers } = backend()

  try {
    const response = await fetch(`${url}/store/gift-finder`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ answers }),
      cache: 'no-store',
    })
    if (!response.ok) return null
    return (await response.json()) as FinderAnswer
  } catch {
    return null
  }
}
