/**
 * §29's budgets, in one place, because two gates measure them.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE EXISTS
 *
 * §29.2's table is now read by two different tools that fail in two different
 * ways:
 *
 *   check-bundle-budgets.mjs   first-load JavaScript, from a build manifest
 *   Lighthouse CI              total transfer and Core Web Vitals, from a load
 *
 * Written out twice, they drift — and the drift is silent in the direction that
 * matters. Raising a number in one file to make a red build green leaves the
 * other gate quietly measuring the old figure, and whichever runs second becomes
 * the one nobody believes.
 *
 * This repository already treats that class of duplication as a bug worth a CI
 * job: the OpenAPI spec generates its types and the check fails on divergence,
 * and the design tokens generate `globals.css` with a staleness test. Same shape
 * here — `lighthouse-budgets.json` is generated from this file, and
 * `generate-lighthouse-budgets.mjs --check` fails if the committed copy is
 * stale.
 *
 * THE NUMBERS ARE THE PLANNING DOCUMENT'S, NOT TUNED ONES
 *
 * If a budget is wrong, §29 is what changes. Editing a figure here to make a
 * build pass is the single most common way a performance budget stops meaning
 * anything, and it leaves no trace that it happened.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * §29.2 "Page-weight budgets", the JavaScript (gzipped) column, in kilobytes.
 *
 * The studio's larger allowance carries a condition §29.2 states directly: *"Its
 * editor code must be code-split and loaded only when the customer opens the
 * studio — never bundled into the product page."* That is risk R8, and it is
 * checkable only once a studio route exists (E4.9).
 */
export const JS_BUDGET_KB = {
  homepage: 170,
  category: 150,
  product: 190,
  studio: 300,
  checkout: 160,
}

/**
 * §29.2's "total initial load" column, in kilobytes.
 *
 * Not checkable from a build manifest — it depends on what a browser actually
 * requests for a viewport and a product's imagery — which is exactly why
 * Lighthouse CI exists alongside the bundle gate rather than instead of it.
 */
export const TOTAL_BUDGET_KB = {
  homepage: 800,
  category: 700,
  product: 900,
  studio: 1200,
  checkout: 600,
}

/**
 * §29.1's Core Web Vitals, as Lighthouse assertion thresholds.
 *
 * Milliseconds for the timing metrics, unitless for CLS. INP is absent on
 * purpose: Lighthouse's lab run has no interactions to measure, so its stand-in
 * is Total Blocking Time. INP itself is a field metric and belongs to the RUM
 * half of E12, not to a CI gate — asserting a lab INP would be asserting a
 * number that does not exist.
 */
export const WEB_VITALS = {
  /** §29.1: LCP < 2.5s */
  largestContentfulPaint: 2500,
  /** §29.1: CLS < 0.1 */
  cumulativeLayoutShift: 0.1,
  /** The lab proxy for §29.1's INP < 200ms. */
  totalBlockingTime: 200,
}

/**
 * §29.2's five page types, and whether one exists to measure yet.
 *
 * `url` is `null` where the route has not been built. That is the honest state
 * as of Sprint 1 — the storefront has two routes — and it is recorded as data
 * rather than as an omission so the gap is visible in the gate's own output
 * instead of being inferred from a short URL list.
 *
 * **Set the `url` in the same pull request that adds the route.** A page type
 * that ships without one is a page type with no performance gate, and nothing
 * else in CI will notice.
 */
export const PAGE_TYPES = [
  {
    type: 'homepage',
    url: '/',
    /*
     * The `$` anchor is load-bearing. Lighthouse budget paths are robots.txt
     * patterns, so a bare `/` is a prefix that matches every URL on the site —
     * the homepage's 170 KB budget would silently become the budget for the
     * product page too, and the product page's own entry would never apply.
     */
    budgetPath: '/$',
    requiresBackend: false,
    epic: 'E3',
  },
  {
    type: 'product',
    url: '/products/amber-oud-soy-candle',
    budgetPath: '/products/*',
    /* `TMM_PDP_FIXTURE=1` serves this route without Postgres, Redis or Medusa. */
    requiresBackend: false,
    epic: 'E3',
  },
  {
    type: 'category',
    url: '/candles',
    budgetPath: '/candles$',
    /*
     * The route exists as of Sprint 2, and it reads the store listing API — so
     * unlike the PDP it has no fixture escape hatch and cannot render on a CI
     * runner with no database.
     *
     * Recorded as measurable-but-not-measured rather than dropped, because the
     * two are different states and only one of them is a gap. This flips to
     * `false` when the Lighthouse job gains a seeded service container, and the
     * generated config's header says so until then.
     */
    requiresBackend: true,
    epic: 'E3',
  },
  {
    type: 'studio',
    url: null,
    budgetPath: null,
    requiresBackend: true,
    epic: 'E4.9 — the personalisation studio, Sprint 2',
  },
  {
    type: 'checkout',
    url: null,
    budgetPath: null,
    requiresBackend: true,
    /*
     * `(commerce)/cart` exists; `/checkout` does not. §29.2 budgets checkout,
     * not cart — and §33's purchase path lists both, so cart needs a budget
     * decision of its own when E7 lands rather than being quietly folded in
     * here under checkout's 160 KB.
     */
    epic: 'E7 — checkout, Sprint 4 (cart landed in Sprint 3)',
  },
]

/** The page types with a route today. */
export const BUILT_PAGE_TYPES = PAGE_TYPES.filter((page) => page.url !== null)

/**
 * What CI can actually measure: a route exists *and* it renders without a
 * database. Anything else would be a gate that fails for the wrong reason, which
 * ci.yml's own comments call worse than an absent one.
 */
export const MEASURABLE_PAGE_TYPES = BUILT_PAGE_TYPES.filter((page) => !page.requiresBackend)

/** Built, but not measurable on a runner with no seeded backend. */
export const BLOCKED_PAGE_TYPES = BUILT_PAGE_TYPES.filter((page) => page.requiresBackend)

/** The page types §29.2 budgets for that nothing serves yet. */
export const UNBUILT_PAGE_TYPES = PAGE_TYPES.filter((page) => page.url === null)
