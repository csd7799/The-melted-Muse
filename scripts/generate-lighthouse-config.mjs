/**
 * Generates `lighthouserc.json` from §29's budgets.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE CONFIG IS GENERATED RATHER THAN WRITTEN
 *
 * `lighthouserc.json` would otherwise hold a third copy of §29's numbers,
 * alongside `check-bundle-budgets.mjs` and `page-budgets.mjs`. Three copies of a
 * budget is three chances for someone to raise one of them, and the two gates
 * would then disagree about what §29.2 says while both reporting green.
 *
 * So this follows the pattern the repository already uses twice — the OpenAPI
 * spec generates its types, the design tokens generate `globals.css`, and both
 * have a `--check` mode that fails CI when the committed artefact is stale.
 *
 *   npm run lighthouse:generate    rewrite lighthouserc.json
 *   npm run lighthouse:check       fail if the committed copy is stale (CI)
 *
 * The generated file is committed rather than built on demand because
 * `@lhci/cli` reads it as a config file before any of our code runs.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  BLOCKED_PAGE_TYPES,
  JS_BUDGET_KB,
  MEASURABLE_PAGE_TYPES,
  PAGE_TYPES,
  TOTAL_BUDGET_KB,
  UNBUILT_PAGE_TYPES,
  WEB_VITALS,
} from './page-budgets.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const configPath = join(repoRoot, 'lighthouserc.json')

const ORIGIN = 'http://localhost:3000'

/**
 * §29.2's two measurable columns, as Lighthouse resource budgets.
 *
 * `script` and `total` are transfer sizes — compressed on the wire, which is
 * what §29.2's "gzipped" column means. Lighthouse budget figures are in KiB.
 */
const budgets = MEASURABLE_PAGE_TYPES.map((page) => ({
  path: page.budgetPath,
  resourceSizes: [
    { resourceType: 'script', budget: JS_BUDGET_KB[page.type] },
    { resourceType: 'total', budget: TOTAL_BUDGET_KB[page.type] },
  ],
}))

const config = {
  /*
   * A generated file. Regenerate with `npm run lighthouse:generate`; CI fails on
   * a stale copy. Editing this by hand is reverted by the next generate, and the
   * `--check` gate will report it as drift rather than accepting it.
   */
  '//': [
    'GENERATED from scripts/page-budgets.mjs — do not edit by hand; `npm run lighthouse:check` fails on drift.',
    `Measured: ${MEASURABLE_PAGE_TYPES.map((p) => p.type).join(', ') || 'nothing'}.`,
    BLOCKED_PAGE_TYPES.length > 0
      ? `Built but NOT measured, because the route needs a seeded backend a CI runner does not have: ${BLOCKED_PAGE_TYPES.map((p) => `${p.type} (${p.url})`).join('; ')}.`
      : '',
    UNBUILT_PAGE_TYPES.length > 0
      ? `No route yet: ${UNBUILT_PAGE_TYPES.map((p) => `${p.type} — ${p.epic}`).join('; ')}.`
      : '',
    `${MEASURABLE_PAGE_TYPES.length} of §29.2's ${PAGE_TYPES.length} page types are gated. The rest are tracked in docs/archive/launch-checklist.md.`,
  ]
    .filter(Boolean)
    .join(' '),

  ci: {
    collect: {
      /*
       * A production build, served by `next start`. A dev-server measurement is
       * meaningless: unminified bundles, no static optimisation, and a hot-reload
       * socket, all of which move every number this gate reads.
       */
      startServerCommand: 'npm run start --workspace @tmm/storefront',
      startServerReadyPattern: 'Ready in',
      url: MEASURABLE_PAGE_TYPES.map((page) => `${ORIGIN}${page.url}`),

      /*
       * Three runs, median reported. Lighthouse on a shared CI runner is noisy
       * enough that a single run produces false failures, and a gate that fails
       * randomly is a gate people re-run until it passes — which is the same as
       * not having one.
       */
      numberOfRuns: 3,

      settings: {
        /*
         * Mobile emulation with throttling, which is Lighthouse's default and is
         * also the right default here: §19 makes mobile the primary experience,
         * not a degraded variant, and §29's budgets are written for it.
         */
        budgets,
      },
    },

    assert: {
      assertions: {
        /*
         * §29.2. The `performance-budget` audit lists every over-budget resource
         * group; asserting the list is empty is what turns the budgets above
         * from a report into a gate.
         */
        'performance-budget': ['error', { maxLength: 0 }],

        /* §29.1's Core Web Vitals. INP is a field metric — see page-budgets.mjs. */
        'largest-contentful-paint': ['error', { maxNumericValue: WEB_VITALS.largestContentfulPaint }],
        'cumulative-layout-shift': ['error', { maxNumericValue: WEB_VITALS.cumulativeLayoutShift }],
        'total-blocking-time': ['error', { maxNumericValue: WEB_VITALS.totalBlockingTime }],

        /*
         * §33 targets WCAG 2.2 AA, and Lighthouse's accessibility category is a
         * subset of axe. A perfect score here is necessary and nowhere near
         * sufficient — it cannot see keyboard traps, focus obscured by the
         * sticky add-to-cart bar, or whether alt text is accurate rather than
         * merely present. docs/archive/accessibility-pass.md is the rest.
         */
        'categories:accessibility': ['error', { minScore: 1 }],

        /*
         * Warnings, not errors, and deliberately so. Both are real signals that
         * belong in the report; neither is a §29 budget, and failing a merge on
         * a number the planning document does not set is how a gate acquires a
         * reputation for blocking work for no stated reason.
         */
        'categories:performance': ['warn', { minScore: 0.9 }],
        'categories:seo': ['warn', { minScore: 1 }],
      },
    },

    upload: {
      /*
       * Filesystem, so the report is a CI artefact rather than a dependency on
       * temporary-public-storage — which uploads the rendered page to a public
       * URL. Harmless for a marketing homepage and not harmless for a page with
       * an order or a personalisation preview on it, which is what this will be
       * measuring by Sprint 4.
       */
      target: 'filesystem',
      outputDir: './.lighthouseci',
    },
  },
}

const serialised = `${JSON.stringify(config, null, 2)}\n`
const checking = process.argv.includes('--check')

if (!checking) {
  writeFileSync(configPath, serialised)
  console.log(
    `✓ wrote lighthouserc.json — ${MEASURABLE_PAGE_TYPES.length} of §29.2's ${PAGE_TYPES.length} page types gated`,
  )
  if (BLOCKED_PAGE_TYPES.length > 0) {
    console.log(
      `  built, not measured (needs a seeded backend): ${BLOCKED_PAGE_TYPES.map((p) => p.type).join(', ')}`,
    )
  }
  if (UNBUILT_PAGE_TYPES.length > 0) {
    console.log(`  no route yet: ${UNBUILT_PAGE_TYPES.map((p) => p.type).join(', ')}`)
  }
  process.exit(0)
}

let committed
try {
  committed = readFileSync(configPath, 'utf8')
} catch {
  console.error(
    '\n✗ lighthouserc.json is missing.\n\n  Run `npm run lighthouse:generate` and commit the result.\n',
  )
  process.exit(1)
}

if (committed !== serialised) {
  console.error(
    '\n✗ lighthouserc.json is stale.\n\n' +
      '  It no longer matches §29 as recorded in scripts/page-budgets.mjs. Either a budget\n' +
      '  changed and the config was not regenerated, or the config was edited by hand.\n\n' +
      '  Run `npm run lighthouse:generate` and commit the result.\n',
  )
  process.exit(1)
}

console.log('✓ lighthouserc.json matches §29')
