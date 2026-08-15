/**
 * §13.1's facets, and the filter expression they compile to.
 *
 * > "Facets: category, scent family, occasion, recipient, price band, colour,
 * >  size, personalisable, in stock."
 *
 * Two rules govern every function here.
 *
 * **AND across facets, OR within one.** Selecting *birthday* and *anniversary*
 * widens the result set; selecting *birthday* and *under ₹500* narrows it. That
 * is what every faceted store does and what customers expect without being
 * told, and getting it backwards produces a filter rail that empties the page
 * on the second click.
 *
 * **Price band is a stored field, not a range query.** §13.1 asks for price
 * bands as a *facet*, and a facet needs a count. A numeric range filter cannot
 * produce "Under ₹500 (23)" without a separate aggregation per band, so the band
 * is computed once at index time by {@link priceBandFor} and filtered as a plain
 * string. The cost is that changing the bands is a reindex; the benefit is that
 * the rail is one query.
 */

import { FACETS, SearchInputError, type Facet, type FacetSelection, type MinorUnits } from './types.ts'

/** Every facet name, for validation and for the index settings. */
export const ALL_FACETS: readonly Facet[] = Object.freeze(Object.values(FACETS)) as readonly Facet[]

export function isKnownFacet(name: string): name is Facet {
  return (ALL_FACETS as readonly string[]).includes(name)
}

/* ── Price bands ──────────────────────────────────────────────────────────── */

/**
 * §11.2's price bands, in rupees, as integer paise (§43.4).
 *
 * `max_minor` is **exclusive** and the last band has none. Inclusive upper
 * bounds are how a product priced at exactly ₹500 ends up in two bands and the
 * counts stop adding up to the total.
 */
export type PriceBand = {
  readonly slug: string
  readonly label: string
  readonly min_minor: MinorUnits
  readonly max_minor: MinorUnits | null
}

export const PRICE_BANDS: readonly PriceBand[] = Object.freeze([
  { slug: 'under-500', label: 'Under ₹500', min_minor: 0, max_minor: 50_000 },
  { slug: '500-1000', label: '₹500 – ₹1,000', min_minor: 50_000, max_minor: 100_000 },
  { slug: '1000-2000', label: '₹1,000 – ₹2,000', min_minor: 100_000, max_minor: 200_000 },
  { slug: '2000-5000', label: '₹2,000 – ₹5,000', min_minor: 200_000, max_minor: 500_000 },
  { slug: 'over-5000', label: 'Over ₹5,000', min_minor: 500_000, max_minor: null },
])

/**
 * Which band a price falls in.
 *
 * Throws on a negative price rather than returning the first band. A negative
 * price is a data bug — the same distinction `@tmm/catalogue` draws between "the
 * answer is no" and "the input is wrong" — and quietly filing it under
 * "Under ₹500" hides it behind a plausible facet count.
 */
export function priceBandFor(priceMinor: MinorUnits): string {
  if (!Number.isInteger(priceMinor) || priceMinor < 0) {
    throw new SearchInputError(
      `Price must be a non-negative integer in paise (§43.4); received ${String(priceMinor)}. ` +
        'A decimal here usually means a major-unit amount reached the indexer unconverted, ' +
        'which is the same 100× error that shipped on the PDP in Sprint 1.',
    )
  }

  for (const band of PRICE_BANDS) {
    if (priceMinor >= band.min_minor && (band.max_minor === null || priceMinor < band.max_minor)) {
      return band.slug
    }
  }

  // Unreachable while the last band is open-ended, and an explicit throw rather
  // than a `!` so it stays unreachable if somebody closes it.
  throw new SearchInputError(`No price band covers ${String(priceMinor)} paise.`)
}

/* ── Parsing a selection off the wire ─────────────────────────────────────── */

/**
 * Facet values we will accept from a public caller.
 *
 * Lower-case alphanumerics, hyphens and spaces. Wide enough for a tag slug, a
 * price band and a variant option value ("50 ml", "extra large"); narrow enough
 * that nothing in it can terminate a quoted string in the filter DSL below.
 *
 * That second property is the load-bearing one, and it is why filter building
 * validates rather than escapes: escaping is a promise about a syntax somebody
 * else owns and may extend, while a charset with no quote, no backslash and no
 * parenthesis in it cannot become syntax whatever the engine does next.
 */
const FACET_VALUE_PATTERN = /^[a-z0-9][a-z0-9 -]{0,63}$/

/**
 * Turn the query string's `facet[...]` parameters into a validated selection.
 *
 * Unknown facet names are **refused, not ignored**. An ignored filter is a page
 * that silently shows the customer more than they asked for — and if the ignored
 * facet was `in_stock`, it shows them things they cannot buy.
 */
export function parseFacetSelection(
  raw: Readonly<Record<string, string | readonly string[] | undefined>>,
): FacetSelection {
  const selection: Record<string, readonly string[]> = {}

  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue

    if (!isKnownFacet(name)) {
      throw new SearchInputError(
        `\`${name}\` is not a facet. §13.1 defines: ${ALL_FACETS.join(', ')}.`,
      )
    }

    const values = (typeof value === 'string' ? value.split(',') : [...value])
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry !== '')

    for (const entry of values) {
      if (!FACET_VALUE_PATTERN.test(entry)) {
        throw new SearchInputError(
          `\`${entry}\` is not a usable value for the \`${name}\` facet. ` +
            'Values are lower-case alphanumerics, hyphens and spaces.',
        )
      }
    }

    if (values.length > 0) selection[name] = values
  }

  return selection as FacetSelection
}

/**
 * Compile a selection into Meilisearch's filter expression.
 *
 * Facets are emitted in {@link ALL_FACETS} order and values in the order given,
 * so the same selection always produces the same string — which is what makes
 * the expression usable as part of a cache key, and what makes this testable
 * without asserting on set iteration order.
 *
 * Booleans are emitted unquoted (`personalisable = true`) because Meilisearch
 * treats a quoted `"true"` as a string and matches nothing.
 */
export function meilisearchFilter(selection: FacetSelection): string {
  const clauses: string[] = []

  for (const facet of ALL_FACETS) {
    const values = selection[facet]
    if (values === undefined || values.length === 0) continue

    const isBoolean = facet === FACETS.PERSONALISABLE || facet === FACETS.IN_STOCK

    const parts = values.map((value) => {
      if (!FACET_VALUE_PATTERN.test(value)) {
        throw new SearchInputError(
          `\`${value}\` reached filter building unvalidated. Call parseFacetSelection first — ` +
            'the charset check is the whole defence against filter injection.',
        )
      }
      if (isBoolean) {
        if (value !== 'true' && value !== 'false') {
          throw new SearchInputError(`\`${facet}\` is a boolean facet; received "${value}".`)
        }
        return `${facet} = ${value}`
      }
      return `${facet} = "${value}"`
    })

    clauses.push(parts.length === 1 ? (parts[0] as string) : `(${parts.join(' OR ')})`)
  }

  return clauses.join(' AND ')
}

/**
 * The subset of a selection that is genuinely narrowing.
 *
 * Used by the zero-result recovery: before showing "nothing found", the page
 * retries with the facets dropped, and this is what tells it whether dropping
 * them would change anything (§13.1's "closest matches").
 */
export function hasNarrowingFacets(selection: FacetSelection): boolean {
  return ALL_FACETS.some((facet) => (selection[facet]?.length ?? 0) > 0)
}
