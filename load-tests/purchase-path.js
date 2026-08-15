import { check, group, sleep } from 'k6'
import http from 'k6/http'

/**
 * §31.4's 3×-peak load test, over §32's three named surfaces.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * READ `README.md` IN THIS DIRECTORY FIRST
 *
 * It derives the peak this multiplies, and explains why the resulting number is
 * deliberately small. The short version: at ~3,000 monthly sessions the
 * interesting failures are contention and connection exhaustion, not throughput,
 * and a scenario tuned to an impressive request rate measures the CDN.
 *
 * WHAT THIS SCRIPT REFUSES TO DO
 *
 * Skip silently. The cart and checkout stages do not exist yet (E7). A load test
 * that quietly omits two of the three surfaces §32 names, and then reports a
 * green summary, is worse than no load test — it produces evidence for a
 * checklist item it did not verify. So the unbuilt stages abort the run with a
 * message saying which epic they wait on, unless `SURFACES` explicitly narrows
 * the scope.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000'

/** 3 is §31.4's figure. `MULTIPLIER=1` is for a local smoke run, not for a gate. */
const MULTIPLIER = Number(__ENV.MULTIPLIER || 3)

/**
 * Peak concurrency at 1×, derived in README.md from §39.2's session target.
 * Roughly 100 sessions in the busiest festive hour.
 */
const PEAK_VUS = 9

/**
 * Which of §32's three surfaces to exercise.
 *
 * Defaults to all three, which is what the gate requires. Narrowing it is
 * legitimate — there is no checkout to test in Sprint 1 — but it has to be
 * stated on the command line, so a partial run cannot be mistaken for a full one
 * when someone reads the summary six weeks later.
 */
const SURFACES = (__ENV.SURFACES || 'product,cart,checkout').split(',').map((s) => s.trim())

const PRODUCT_SLUG = __ENV.PRODUCT_SLUG || 'amber-oud-soy-candle'

export const options = {
  stages: [
    /* Ramp rather than step. A cold connection pool filling instantly is a
     * different test from one filling over two minutes, and the second is what
     * real traffic does. */
    { duration: '2m', target: Math.ceil(PEAK_VUS * MULTIPLIER * 0.5) },
    { duration: '2m', target: PEAK_VUS * MULTIPLIER },
    /* Hold. Connection and memory problems appear in the plateau, not the ramp —
     * ten minutes is the minimum that has ever surfaced one. */
    { duration: '10m', target: PEAK_VUS * MULTIPLIER },
    { duration: '2m', target: 0 },
  ],

  thresholds: {
    /* §29.1 leaves 2.5s for LCP; server time has to fit inside it with room for
     * render, images and fonts. These are server-time budgets, not page budgets —
     * the page budgets are Lighthouse's job (lighthouserc.json). */
    'http_req_duration{surface:product}': ['p(95)<800'],
    'http_req_duration{surface:cart}': ['p(95)<1000'],
    'http_req_duration{surface:checkout}': ['p(95)<1200'],

    /* One request in a hundred failing under 3× peak is the failure being looked
     * for. `abortOnFail` because continuing to load a system that is already
     * erroring measures how it breaks, not whether it holds. */
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true }],

    /* A checked assertion that fails is a correctness bug surfacing under load —
     * a stale price, a promise that vanished, a 200 with an error body. Those
     * matter more than latency and are easy to lose in a summary full of green
     * percentiles. */
    checks: ['rate>0.99'],
  },
}

export function setup() {
  const missing = SURFACES.filter((surface) => surface === 'cart' || surface === 'checkout')

  if (missing.length > 0) {
    throw new Error(
      `load-tests/purchase-path.js: ${missing.join(' and ')} do not exist yet (E7 — cart and ` +
        `checkout, Sprints 3–4), so this run cannot cover §32's three surfaces.\n\n` +
        `  Run the product surface alone, and record the run as partial:\n` +
        `    k6 run --env SURFACES=product --env BASE_URL=${BASE_URL} load-tests/purchase-path.js\n\n` +
        `  Delete this guard in the pull request that adds checkout, not before.`,
    )
  }

  /* Fail fast on a wrong BASE_URL rather than reporting a 100% error rate for
   * fifteen minutes and calling it a capacity finding. */
  const probe = http.get(`${BASE_URL}/`)
  if (probe.status !== 200) {
    throw new Error(`${BASE_URL}/ returned ${probe.status} before the test started.`)
  }

  return { baseUrl: BASE_URL }
}

export default function purchasePath(data) {
  const base = data.baseUrl

  if (SURFACES.includes('product')) {
    group('browse', () => {
      const home = http.get(`${base}/`, { tags: { surface: 'product' } })
      check(home, { 'home 200': (r) => r.status === 200 })
      sleep(randomBetween(2, 5))

      const product = http.get(`${base}/products/${PRODUCT_SLUG}`, {
        tags: { surface: 'product' },
      })

      check(product, {
        'product 200': (r) => r.status === 200,

        /*
         * §25.1 requires product data in the initial HTML payload. Under load
         * this is also a correctness check with teeth: if server rendering
         * degrades to a shell that hydrates, the response stays 200 and fast
         * while the page becomes invisible to a crawler and slow for a customer.
         * A status-code-only load test reports that as a pass.
         */
        'product data is server-rendered': (r) => r.body.includes(PRODUCT_SLUG),

        /*
         * §36's dated promise is the most computation on the hot path. It
         * disappearing under load is the exact failure that would otherwise be
         * invisible: the page still renders, and the thing that differentiates
         * this store from a marketplace listing is quietly gone.
         */
        'delivery promise present': (r) => /deliver|dispatch/i.test(r.body),
      })

      sleep(randomBetween(3, 8))
    })
  }

  /*
   * cart and checkout arrive with E7. The stages belong here, tagged
   * `surface:cart` and `surface:checkout` so the thresholds above already apply
   * to them, and the guard in setup() is what stops this file claiming coverage
   * it does not have in the meantime.
   *
   * When they are written, the two that matter most are not latency:
   *
   *   - Concurrent add-to-cart on the SAME variant, to prove stock reservation
   *     holds under real transactions rather than in a unit test.
   *   - A retried checkout POST with the same idempotency key, to prove a
   *     timeout under load produces one order rather than two.
   */
}

function randomBetween(min, max) {
  return Math.random() * (max - min) + min
}

export function handleSummary(summary) {
  /*
   * A one-line reminder in the summary, because the stock invariant is checked
   * against the database afterwards and is the one step most likely to be
   * skipped — it is the only part of this gate that k6 cannot do itself.
   */
  return {
    stdout:
      `\n${JSON.stringify(summary.metrics.http_req_duration?.values ?? {}, null, 2)}\n\n` +
      `  Surfaces exercised: ${SURFACES.join(', ')} (at ${MULTIPLIER}× peak)\n` +
      `  NOT DONE YET: reconcile stock_ledger against on-hand. A run that met every\n` +
      `  threshold and left stock wrong has failed. See load-tests/README.md.\n`,
  }
}
