/**
 * §29.2's page-weight budgets, enforced against a real build.
 *
 * §29.4: *"Bundle-size checks fail the build when a budget is exceeded, with the
 * diff reported in the pull request."* Roadmap E0.8 puts that gate in from the
 * first commit, and risk **R8** is precisely the failure of adding it later:
 * a budget introduced in Sprint 6 is a budget already broken, and the work to
 * get back under it is a refactor nobody scheduled.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS MEASURES, AND WHAT IT DOES NOT
 *
 * §29.2 sets three columns per page type: JavaScript (gzipped), images above the
 * fold, and total initial load. **Only the first is checkable from a build.**
 * The other two depend on what a browser actually requests for a given viewport
 * and a given product's imagery — they need a real page load, which is
 * Lighthouse CI's job (§29.4), not this script's.
 *
 * So this gate is deliberately partial and says so rather than implying the
 * whole of §29.2 is covered. The JavaScript column is also the one that regresses
 * silently: an image that doubles in weight is visible to whoever added it, and
 * a client component added three layers down is not.
 *
 * Sizes are gzipped because §29.2's column says gzipped. Brotli would report
 * smaller numbers against the same budget, which is a way of passing a gate by
 * changing the question.
 *
 * WHY THESE NUMBERS ARE HIGHER THAN `next build`'s TABLE
 *
 * Next's printed "First Load JS" is computed from each page's own manifest entry
 * and does not add the root layout's client chunks — as of this build, ~13 KB
 * that appear in no page entry at all. This script counts them, because the
 * layout wraps every route and a budget should measure what a visitor's browser
 * is asked to fetch rather than what a summary table chooses to attribute.
 *
 * The gap is worth knowing about when comparing the two outputs. It is not worth
 * closing by matching Next's accounting: the direction of the disagreement means
 * this gate is the stricter of the two, which is the correct direction for a
 * gate to be wrong in.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Run: `npm run check:budgets` (after `npm run build --workspace @tmm/storefront`)
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const buildDir = join(repoRoot, 'apps', 'storefront', '.next')

/**
 * §29.2 "Page-weight budgets", the JavaScript (gzipped) column, in kilobytes.
 *
 * These are the planning document's numbers, not tuned ones. If a budget is
 * wrong, the document is what changes — raising a number here to make a build
 * pass is the single most common way a performance budget stops meaning
 * anything.
 *
 * The studio's larger allowance comes with a condition §29.2 states directly:
 * *"Its editor code must be code-split and loaded only when the customer opens
 * the studio — never bundled into the product page."* That is risk R8, and it is
 * checkable only once the studio route exists (E4.9); see the note at the foot
 * of this file.
 */
const BUDGET_KB = {
  homepage: 170,
  category: 150,
  product: 190,
  studio: 300,
  checkout: 160,
}

/**
 * Which budget each built route is measured against.
 *
 * Explicit rather than inferred from the path, and a route missing from this
 * list **fails the check**. Inferring would mean a new route silently receiving
 * whichever budget its URL happened to resemble; failing means someone decides
 * what kind of page it is, which is a thirty-second decision at the time and an
 * archaeology exercise six months later.
 */
const ROUTE_BUDGETS = [
  { route: '/page', budget: 'homepage' },
  { route: '/(catalogue)/products/[slug]/page', budget: 'product' },

  /*
   * §18.1 and §18.2 are one funnel and §29.2 gives it one budget line —
   * "checkout" — so the cart is measured against it too. The cart is where a
   * customer decides whether to continue, and a heavy cart is abandoned for the
   * same reason a heavy checkout is.
   */
  { route: '/(shop)/cart/page', budget: 'checkout' },
  { route: '/(shop)/checkout/page', budget: 'checkout' },

  /*
   * The order confirmation, on the checkout budget as the last screen of the
   * same funnel. It has no interactive components at all today, which is the
   * point: it should stay the lightest page in the funnel, and a budget is what
   * notices when someone adds a tracking widget to it.
   */
  { route: '/(shop)/order/[id]/page', budget: 'checkout' },

  /*
   * Next's built-in 404. It is not one of §29.2's five page types and has no
   * budget of its own; it is listed so that "unmapped" continues to mean
   * "someone added a route and did not say what it is".
   */
  { route: '/_not-found/page', budget: null },
]

/* ========================================================================== *
 * MEASUREMENT
 * ========================================================================== */

let manifest
try {
  manifest = JSON.parse(readFileSync(join(buildDir, 'app-build-manifest.json'), 'utf8')).pages
} catch {
  console.error(
    '\n✗ no build to measure\n\n' +
      '  Run `npm run build --workspace @tmm/storefront` first. This gate reads\n' +
      '  .next/app-build-manifest.json — it cannot measure what was never built.\n',
  )
  process.exit(1)
}

/**
 * First-load JavaScript for a route: its own chunks plus those of the layouts
 * that actually wrap it.
 *
 * A layout's JavaScript loads on every route it wraps, so charging it only to
 * the layout entry would let a heavy root layout sit outside every budget in the
 * file while being present on every page in the site.
 *
 * **Ancestors only.** Unioning every layout in the manifest instead charged the
 * homepage for the catalogue group's layout chunks — 13 KB it never loads — and
 * a budget measured against a page nobody serves is a budget that fails for the
 * wrong reason and, worse, passes for the wrong reason.
 */
function firstLoadFiles(route) {
  const files = new Set(manifest[route] ?? [])

  const segments = route.slice(0, -'/page'.length).split('/')
  for (let depth = 0; depth < segments.length; depth += 1) {
    const layout = `${segments.slice(0, depth + 1).join('/')}/layout`
    for (const entry of manifest[layout] ?? []) files.add(entry)
  }

  return files
}

/**
 * §29.2's column is *JavaScript* (gzipped), so CSS is excluded.
 *
 * The manifest lists both. Counting the stylesheet here inflated the homepage by
 * 5.3 KB against a budget that does not cover it — an honest measurement of the
 * wrong thing. Page weight as a whole is §29.2's "total initial load" column,
 * which needs a real page load and belongs to Lighthouse.
 */
function gzippedKb(files) {
  let total = 0
  for (const file of files) {
    if (!file.endsWith('.js')) continue
    try {
      total += gzipSync(readFileSync(join(buildDir, file))).length
    } catch {
      /* A manifest entry with no file on disk is Next's business, not a budget failure. */
    }
  }
  return total / 1024
}

/* ========================================================================== *
 * REPORT
 * ========================================================================== */

const built = Object.keys(manifest).filter((route) => route.endsWith('/page'))
const failures = []
const rows = []

for (const route of built) {
  const entry = ROUTE_BUDGETS.find((candidate) => candidate.route === route)

  if (entry === undefined) {
    failures.push(
      `\`${route}\` has no budget. Add it to ROUTE_BUDGETS in scripts/check-bundle-budgets.mjs ` +
        `with one of §29.2's five page types — homepage, category, product, studio, checkout — ` +
        `or \`null\` if it is not a customer-facing page, with a comment saying why.`,
    )
    continue
  }

  const size = gzippedKb(firstLoadFiles(route))

  if (entry.budget === null) {
    rows.push({ route, size, budget: null, headroom: null })
    continue
  }

  const budget = BUDGET_KB[entry.budget]
  rows.push({ route, size, budget, headroom: budget - size, type: entry.budget })

  if (size > budget) {
    failures.push(
      `\`${route}\` is ${size.toFixed(1)} KB gzipped against §29.2's ${entry.budget} budget of ` +
        `${budget} KB — over by ${(size - budget).toFixed(1)} KB.`,
    )
  }
}

/* A configured route that no longer exists is stale config, not a build failure — say so and carry on. */
for (const entry of ROUTE_BUDGETS) {
  if (!built.includes(entry.route)) {
    console.warn(`  note: ROUTE_BUDGETS lists \`${entry.route}\`, which this build did not produce.`)
  }
}

console.log('\n§29.2 first-load JavaScript, gzipped\n')
for (const row of rows) {
  const budget = row.budget === null ? '     —' : `${String(row.budget).padStart(4)}KB`
  const headroom =
    row.headroom === null
      ? "no budget (not one of §29.2's page types)"
      : row.headroom >= 0
        ? `${row.headroom.toFixed(1)} KB headroom`
        : `${Math.abs(row.headroom).toFixed(1)} KB OVER`
  console.log(`  ${row.route.padEnd(38)} ${row.size.toFixed(1).padStart(6)}KB / ${budget}   ${headroom}`)
}

if (failures.length > 0) {
  console.error('\n✗ §29.2 page-weight budgets exceeded\n')
  for (const failure of failures) console.error(`  - ${failure}`)
  console.error(
    '\n  Raising the number in this script is not the fix. §29.2 is the source; if a budget\n' +
      '  is genuinely wrong, the planning document is what changes.\n',
  )
  process.exit(1)
}

console.log('\n✓ every route is inside its §29.2 JavaScript budget')
console.log(
  '  Reads higher than `next build`\'s table: that number omits root-layout client chunks,\n' +
    '  which every route loads. This gate counts them — stricter, deliberately.\n' +
    '  Not checked here: images above the fold, and total initial load. Both need a real\n' +
    '  page load and belong to Lighthouse CI (§29.4), which arrives with the E0.8 install.\n',
)
