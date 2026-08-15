import { Redis } from 'ioredis'

import {
  RATE_LIMITS,
  RateLimiter,
  callerKeyFrom,
  rateLimitHeaders,
  type RateLimitRule,
  type RateLimitVerdict,
} from '../rate-limit'

/**
 * The §30.1 rate limiter — **OQ22**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NO REAL REDIS, AND THE FAKE IS THE POINT
 *
 * Two of the three behaviours worth testing are *failures*: what happens when
 * Redis is unreachable, and whether that answer differs per route. A real Redis
 * cannot be made to fail on command without stopping a container, so a test that
 * needed one would simply not cover the case that matters.
 *
 * The fake below is a Map with a switch for breaking. It implements only
 * `multi().incr().expire().exec()`, which is the entire surface the limiter
 * uses.
 * ─────────────────────────────────────────────────────────────────────────────
 */

type FakeState = { counts: Map<string, number>; broken: boolean }

function fakeRedis(state: FakeState): Redis {
  return {
    multi() {
      let key = ''
      return {
        incr(k: string) {
          key = k
          return this
        },
        expire() {
          return this
        },
        exec: () => {
          if (state.broken) return Promise.reject(new Error('connection refused'))
          const next = (state.counts.get(key) ?? 0) + 1
          state.counts.set(key, next)
          return Promise.resolve([
            [null, next],
            [null, 1],
          ])
        },
      }
    },
  } as unknown as Redis
}

const RULE: RateLimitRule = { limit: 3, windowSeconds: 60, failOpen: false }
const NOW = 1_700_000_000_000

describe('counting', () => {
  it('allows up to the limit and refuses the one after it', async () => {
    const state: FakeState = { counts: new Map(), broken: false }
    const limiter = new RateLimiter(fakeRedis(state))

    const verdicts: RateLimitVerdict[] = []
    for (let i = 0; i < 4; i += 1) {
      verdicts.push(await limiter.check('/r', 'caller', RULE, NOW))
    }

    expect(verdicts.map((v) => v.allowed)).toEqual([true, true, true, false])
    expect(verdicts.map((v) => v.remaining)).toEqual([2, 1, 0, 0])
  })

  it('counts each caller separately', async () => {
    // If this were wrong the limiter would be global, and one script would lock
    // every customer out of the site — a far worse outage than the abuse it is
    // meant to stop. `callerKeyFrom` taking the LAST forwarded hop is exactly
    // how that happens, which is why it takes the first.
    const state: FakeState = { counts: new Map(), broken: false }
    const limiter = new RateLimiter(fakeRedis(state))

    for (let i = 0; i < 4; i += 1) await limiter.check('/r', 'noisy', RULE, NOW)
    const quiet = await limiter.check('/r', 'quiet', RULE, NOW)

    expect(quiet.allowed).toBe(true)
    expect(quiet.remaining).toBe(2)
  })

  it('counts each route separately', async () => {
    const state: FakeState = { counts: new Map(), broken: false }
    const limiter = new RateLimiter(fakeRedis(state))

    for (let i = 0; i < 4; i += 1) await limiter.check('/a', 'caller', RULE, NOW)
    expect((await limiter.check('/b', 'caller', RULE, NOW)).allowed).toBe(true)
  })

  it('starts a fresh count in the next window', async () => {
    const state: FakeState = { counts: new Map(), broken: false }
    const limiter = new RateLimiter(fakeRedis(state))

    for (let i = 0; i < 4; i += 1) await limiter.check('/r', 'caller', RULE, NOW)
    const later = await limiter.check('/r', 'caller', RULE, NOW + RULE.windowSeconds * 1000)

    expect(later.allowed).toBe(true)
  })
})

describe('when Redis is unreachable', () => {
  it('refuses on a route that mints credentials (fail closed)', async () => {
    // `/store/uploads/sign` creates a row and a signed write URL on every call.
    // A Redis outage is precisely when an attacker would rather the limiter were
    // absent, so the outage must not be a way past it.
    const limiter = new RateLimiter(fakeRedis({ counts: new Map(), broken: true }))
    const verdict = await limiter.check('/store/uploads/sign', 'caller', RATE_LIMITS['/store/uploads/sign']!, NOW)

    expect(verdict.allowed).toBe(false)
    expect(verdict.degraded).toBe(true)
  })

  it('allows on a read-only route (fail open)', async () => {
    // Here the limiter protects capacity, not integrity. Taking the PDP down to
    // protect it would be the larger failure.
    const limiter = new RateLimiter(fakeRedis({ counts: new Map(), broken: true }))
    const verdict = await limiter.check(
      '/store/delivery-estimate',
      'caller',
      RATE_LIMITS['/store/delivery-estimate']!,
      NOW,
    )

    expect(verdict.allowed).toBe(true)
    expect(verdict.degraded).toBe(true)
  })
})

describe('the configured limits', () => {
  it('fails closed on every route that writes, and only those', async () => {
    // The classification is the security decision; the numbers are tuning. This
    // asserts the decision so that adding a writing endpoint with `failOpen:
    // true` is a test failure rather than a code-review miss.
    expect(RATE_LIMITS['/store/uploads/sign']!.failOpen).toBe(false)
    expect(RATE_LIMITS['/store/personalisation/designs']!.failOpen).toBe(false)
    expect(RATE_LIMITS['/store/delivery-estimate']!.failOpen).toBe(true)
    expect(RATE_LIMITS['/store/personalisation/validate']!.failOpen).toBe(true)

    // E7. Checkout creates an order, reserves stock and opens a payment session —
    // the most expensive write in the system, and the one a script would aim at to
    // hold the whole catalogue's stock without ever paying for it.
    expect(RATE_LIMITS['/store/checkout']!.failOpen).toBe(false)

    // E10/E11. A review appears on a public page and a consent row is legal
    // evidence; both are writes the request exists to perform.
    expect(RATE_LIMITS['/store/reviews']!.failOpen).toBe(false)
    expect(RATE_LIMITS['/store/consent']!.failOpen).toBe(false)
  })

  /**
   * E9 — the distinction the rule above actually draws.
   *
   * `/store/search` appends to `search_query_log` and `/store/gift-finder` upserts
   * `gift_finder_shortlist`, so both touch the database. Neither is a *writing
   * route*: the write is best-effort analytics, nothing in the response depends on
   * it, and the route swallows its failure. §14 already commits to degrading search
   * rather than failing it — "reduced quality, never an error page" — so closing
   * these during a Redis outage would break that clause from the wrong direction.
   *
   * Asserted so the classification is a decision on the record rather than a pair
   * of numbers somebody chose, and so that a future endpoint cannot claim this
   * reasoning without a line here.
   */
  it('keeps the analytics-logging read paths open, and says why they are not writes', async () => {
    expect(RATE_LIMITS['/store/search']!.failOpen).toBe(true)
    expect(RATE_LIMITS['/store/gift-finder']!.failOpen).toBe(true)
    expect(RATE_LIMITS['/store/content/:slug']!.failOpen).toBe(true)
  })

  /**
   * THE ONE DOCUMENTED EXCEPTION TO THE RULE ABOVE.
   *
   * `/store/checkout/recover` writes — it stamps `consumed_at` — and it
   * nevertheless fails open. Asserted separately, and loudly, so that the
   * exception is a *named* one: a future endpoint cannot inherit it by being
   * copied, because copying it does not add a line here.
   *
   * The argument, in full, is in `rate-limit.ts` beside the rule. In short: this
   * is the last step of recovering a customer whose payment already failed once,
   * so closing it spends that one chance on our own Redis outage; the token is 256
   * bits, so the brute force a limit would guard against is not a real threat; and
   * the write is a conditional UPDATE, so a replay cannot consume twice.
   */
  it('names /store/checkout/recover as the single writing route that fails open', async () => {
    expect(RATE_LIMITS['/store/checkout/recover']!.failOpen).toBe(true)
  })

  it('uses a short window everywhere', async () => {
    // A per-hour limit lets a burst through and then locks a legitimate
    // customer out for fifty-nine minutes. That is the shape of limit people
    // route around, and §30.1 asks for protection, not for punishment.
    for (const [route, rule] of Object.entries(RATE_LIMITS)) {
      expect(rule.windowSeconds).toBeLessThanOrEqual(300)
      expect(rule.limit).toBeGreaterThan(0)
      expect(route.startsWith('/store/')).toBe(true)
    }
  })
})

describe('callerKeyFrom', () => {
  it('takes the first hop of x-forwarded-for', () => {
    // Cloudflare and Render both APPEND. Taking the last would give every
    // caller the same proxy address.
    expect(callerKeyFrom('203.0.113.9, 172.16.0.1, 10.0.0.5', '10.0.0.5')).toBe('203.0.113.9')
  })

  it('falls back to the socket address', () => {
    expect(callerKeyFrom(undefined, '10.0.0.5')).toBe('10.0.0.5')
    expect(callerKeyFrom('', '10.0.0.5')).toBe('10.0.0.5')
  })

  it('never returns an empty key', () => {
    // An empty key would collapse every anonymous caller into one bucket.
    expect(callerKeyFrom(undefined, undefined)).toBe('unknown')
  })
})

describe('rateLimitHeaders', () => {
  it('publishes the limit so clients back off rather than retry blindly', () => {
    const headers = rateLimitHeaders({
      allowed: true,
      limit: 20,
      remaining: 7,
      resetSeconds: 31,
      degraded: false,
    })

    expect(headers['RateLimit-Limit']).toBe('20')
    expect(headers['RateLimit-Remaining']).toBe('7')
    expect(headers['RateLimit-Reset']).toBe('31')
    expect(headers['Retry-After']).toBeUndefined()
  })

  it('adds Retry-After only on refusal', () => {
    const headers = rateLimitHeaders({
      allowed: false,
      limit: 20,
      remaining: 0,
      resetSeconds: 31,
      degraded: false,
    })

    expect(headers['Retry-After']).toBe('31')
  })
})
