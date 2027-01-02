import type { Metadata } from 'next';

import { PRICE_BANDS } from '@tmm/search';
import { PAGE_KINDS, robotsFor } from '@tmm/seo';
import { formatMoney } from '@tmm/ui/money';

import { search } from '@/lib/discovery/client.ts';
import { productPath } from '@/lib/url/routes.ts';

/**
 * `/search` — §13.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THREE STATES, AND THE THIRD IS THE ONE THAT MATTERS
 *
 *   1. **Empty query.** §13.1's empty state: popular searches, drawn from
 *      `search_query_log` and filtered to queries that actually returned
 *      something — a suggestion the shop then fails to honour is worse than no
 *      suggestion.
 *   2. **Results.** A grid, plus the facet rail. When `served_by` is
 *      `database_fallback` the rail is **hidden rather than rendered empty**: §14's
 *      degraded path has no facet counts, and a rail showing nothing reads as "this
 *      shop has no occasions in it".
 *   3. **Nothing found.** The recovery ladder from `@tmm/search`, printed in order
 *      with the copy each rung carries. The page says which rung it used —
 *      "Showing results for teddy instead" — because a silent substitution is a
 *      customer who never learns why they are looking at something else.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * `noindex, follow` (§25.1). A search results page is a generated combination,
 * effectively infinite and thin by construction; the products it links to are the
 * point, which is why `follow` stays.
 */

export const metadata: Metadata = {
  title: 'Search',
  robots: robotsFor(PAGE_KINDS.SEARCH_RESULTS),
};

/** Never cached. §27.4 — nothing that can show an untrue price or stock state. */
export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SearchPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<React.ReactElement> {
  const params = await searchParams;
  const q = typeof params['q'] === 'string' ? params['q'] : '';
  const page = Number(params['page'] ?? 1);
  const sort = typeof params['sort'] === 'string' ? params['sort'] : 'relevance';

  const facets: Record<string, readonly string[]> = {};
  for (const [key, value] of Object.entries(params)) {
    const match = /^facet\[([a-z_]+)\]$/u.exec(key);
    if (match?.[1] !== undefined && typeof value === 'string') {
      facets[match[1]] = value.split(',');
    }
  }

  const answer = await search({ q, page: Number.isFinite(page) ? page : 1, sort, facets });
  const degraded = answer.served_by !== 'index';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">
        {q === '' ? 'Search' : `Results for “${q}”`}
      </h1>

      <form action="/search" method="get" className="mt-6 flex gap-2">
        {/*
          A real GET form, not a JavaScript-only field. §29.3 caps third-party
          scripts and §33.1 asks for the purchase path to work by keyboard; a search
          box that needs hydration before it submits is a search box that does not
          work on the slowest connections — which §19 makes the default case.
        */}
        <label htmlFor="q" className="sr-only">
          Search products
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Try “personalised candle” or “teddy with a name”"
          className="min-h-[var(--tmm-target-recommended)] flex-1 rounded-md border border-border-subtle bg-surface-card px-4 text-body-md text-text-body outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        />
        <button
          type="submit"
          className="min-h-[var(--tmm-target-recommended)] rounded-md bg-brand-amber-deep px-5 text-body-md text-surface-card"
        >
          Search
        </button>
      </form>

      {/*
        §14's degradation, stated rather than hidden. The customer is told the
        results are narrower than usual instead of concluding the catalogue shrank.
      */}
      {degraded && q !== '' ? (
        <p className="mt-4 rounded-md border border-border-subtle bg-surface-card p-4 text-body-sm text-text-muted">
          Search is running in a reduced mode just now, so these results are less
          precise than usual and the filters are not available. Everything is still
          here — try a shorter query, or browse the categories.
        </p>
      ) : null}

      {q === '' ? (
        <PopularSearches queries={answer.popular_searches} />
      ) : answer.total === 0 ? (
        <Recovery rungs={answer.recovery} query={q} />
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[16rem_1fr]">
          {/* Hidden, not empty, when the fallback served the answer. */}
          {degraded ? null : <FacetRail groups={answer.facets} />}
          <ResultGrid hits={answer.hits} total={answer.total} />
        </div>
      )}
    </div>
  );
}

function PopularSearches({ queries }: { queries: readonly string[] }): React.ReactElement {
  return (
    <section className="mt-8" aria-labelledby="popular-heading">
      <h2 id="popular-heading" className="text-body-lg text-text-heading">
        What people are looking for
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {queries.map((query) => (
          <li key={query}>
            <a
              href={`/search?q=${encodeURIComponent(query)}`}
              className="inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-full border border-border-subtle px-4 text-body-sm text-text-body hover:bg-border-subtle"
            >
              {query}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * §13.1's zero-result recovery.
 *
 * Every rung's own copy is printed — the ladder is a product decision and the
 * wording is part of it, so it comes from `@tmm/search` rather than being written
 * here where it would drift from what the server actually tried.
 */
function Recovery({
  rungs,
  query,
}: {
  rungs: readonly { strategy: string; text: string; explanation: string }[];
  query: string;
}): React.ReactElement {
  return (
    <section className="mt-8" aria-labelledby="recovery-heading">
      <h2 id="recovery-heading" className="text-body-lg text-text-heading">
        Nothing for “{query}” — yet
      </h2>

      <ul className="mt-4 space-y-3">
        {rungs.map((rung) => (
          <li key={rung.strategy} className="rounded-md border border-border-subtle bg-surface-card p-4">
            <p className="text-body-sm text-text-body">{rung.explanation}</p>
            {rung.text === '' ? null : (
              <a
                href={`/search?q=${encodeURIComponent(rung.text)}`}
                className="mt-2 inline-block text-body-sm text-brand-amber-deep underline"
              >
                Show me
              </a>
            )}
          </li>
        ))}
      </ul>

      {/*
        §13.2's finder is the right destination for somebody whose words did not
        work, because it does not ask them for words at all.
      */}
      <a
        href="/gift-finder"
        className="mt-6 inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md bg-brand-amber-deep px-5 text-body-md text-surface-card"
      >
        Answer three questions instead
      </a>
    </section>
  );
}

function FacetRail({ groups }: { groups: readonly { facet: string; values: readonly { value: string; count: number }[] }[] }): React.ReactElement {
  const label = (facet: string, value: string): string => {
    if (facet !== 'price_band') return value.replace(/-/gu, ' ');
    return PRICE_BANDS.find((band) => band.slug === value)?.label ?? value;
  };

  return (
    <aside aria-labelledby="filters-heading" className="text-body-sm">
      <h2 id="filters-heading" className="text-body-md text-text-heading">
        Filters
      </h2>

      {groups
        .filter((group) => group.values.length > 0)
        .map((group) => (
          <section key={group.facet} className="mt-4">
            <h3 className="text-text-muted">{group.facet.replace(/_/gu, ' ')}</h3>
            <ul className="mt-2 space-y-1">
              {group.values.map((entry) => (
                <li key={entry.value}>
                  <a
                    href={`?facet[${group.facet}]=${encodeURIComponent(entry.value)}`}
                    className="text-text-body hover:text-text-heading"
                  >
                    {label(group.facet, entry.value)}{' '}
                    <span className="text-text-muted">({entry.count})</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </aside>
  );
}

function ResultGrid({
  hits,
  total,
}: {
  hits: readonly {
    id: string;
    handle: string;
    title: string;
    subtitle: string | null;
    price_minor: number;
    in_stock: boolean;
    personalisable: boolean;
  }[];
  total: number;
}): React.ReactElement {
  return (
    <section aria-labelledby="results-heading">
      <h2 id="results-heading" className="sr-only">
        {total} results
      </h2>

      <p className="text-body-sm text-text-muted">
        {total} {total === 1 ? 'result' : 'results'}
      </p>

      <ul className="mt-4 grid grid-cols-2 gap-6 md:grid-cols-3">
        {hits.map((hit) => (
          <li key={hit.id}>
            <a href={productPath(hit.handle)} className="block">
              <p className="text-body-md text-text-heading">{hit.title}</p>
              {hit.subtitle === null ? null : (
                <p className="text-body-sm text-text-muted">{hit.subtitle}</p>
              )}
              <p className="mt-1 text-body-md text-text-body">
                {formatMoney(hit.price_minor)}
              </p>
              {/*
                §11.3 — sorted down, never hidden. Saying so on the card is what
                stops the customer clicking through to find out.
              */}
              {hit.in_stock ? null : (
                <p className="text-body-sm text-text-muted">Out of stock</p>
              )}
              {hit.personalisable ? (
                <p className="text-body-sm text-brand-amber-deep">Can be personalised</p>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
