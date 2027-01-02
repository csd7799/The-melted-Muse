# `@tmm/search`

Discovery rules from **Website Planning Document v6.0** §13.1 and §28.4, and
[`TECHNICAL_ARCHITECTURE.md`](../../docs/architecture/TECHNICAL_ARCHITECTURE.md) §14, implemented as roadmap epic
**E9**.

Pure, zero-dependency, no clock, no network. Every search *decision* lives here; the Meilisearch
adapter and the Postgres fallback in [`apps/backend`](../../apps/backend) call it, ask their
provider, and shape the answer.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **Query normalisation, shared by search and log** | §13.1, §28.4 | `normaliseQuery`, `isBrowseQuery`, `parseBoundedInteger` |
| **The curated synonym dictionary** | §13.1 | `SYNONYM_SETS`, `meilisearchSynonyms`, `expandTerms`, `synonymClasses` |
| **Facets, price bands, filter compilation** | §13.1 | `parseFacetSelection`, `meilisearchFilter`, `priceBandFor`, `PRICE_BANDS` |
| **Index document, settings, sync triggers** | §14, G8 | `toProductDocument`, `PRODUCT_INDEX_SETTINGS`, `requiresReindex` |
| **Zero-result recovery and the empty state** | §13.1 | `planRecovery`, `popularSearches`, `SEED_POPULAR_SEARCHES` |
| **`search_query_log` and its report** | §28.4 | `toLogEntry`, `zeroResultReport` |

## The four sentences this package is built around

1. **§13.1** — *"Zero-result queries are a product roadmap."* So the log groups: `normaliseQuery`
   runs once, before both the search and the row, and the report ranks by **distinct sessions**
   rather than raw count. One frustrated visitor retrying eight times is one unmet need, not eight.
2. **§14** — *"Product publish, price change, stock transition **to/from zero**, and tag edits all
   enqueue."* `requiresReindex` is that clause. A festive week's thousands of stock movements
   produce a handful of index writes, because the index stores a boolean and only a crossing of
   zero can change it.
3. **§14** — *"If Meilisearch is unavailable, the search box falls back to a Postgres trigram query.
   Reduced quality, never an error page."* Which is why the synonym dictionary is data both sides
   read: a synonym that works only while Meilisearch is up disappears exactly when search quality
   matters most.
4. **§6.4a** — *"Invented names have no search volume."* `fragrance_family` is a searchable,
   facetable field ranked above the description. Somebody typing "vanilla candle" finds *Amber Oud*
   because the family says woody-vanilla, not because the product is called that.

## What is deliberately not here

**Ranking weights beyond attribute order.** Meilisearch's `rankingRules` are configuration, not
domain logic, and a hand-tuned boost large enough to matter is a boost that reorders genuinely
better matches. The one addition to the defaults — `in_stock:desc` last — is §11.3's rule, and it
sorts rather than hides so the "notify me" demand signal §28.4 wants is not thrown away.

**A customer identifier on any log row.** On a personalisation store the search box receives
people's names, frequently children's. `search_query_log` carries a salted session hash so that
"one visitor searching forty times" can be told apart from "forty visitors" — which is the whole
analytical value of knowing anything about the searcher — and nothing else. See the header of
[`src/query-log.ts`](src/query-log.ts).

## Running the tests

```bash
node --test --experimental-strip-types packages/search/src/*.test.ts
```

No install, no build, no services.
