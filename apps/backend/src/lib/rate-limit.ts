import { Redis } from 'ioredis'

/**
 * A fixed-window rate limiter over Redis — **OQ22**, §30.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS
 *
 * The contract marks `/store/uploads/sign`, `/store/personalisation/*` and
 * `/store/delivery-estimate` "Public, rate-limited" and publishes a `429`. No
 * limiter existed, so that 429 was unreachable and the endpoints answered
 * without a bound.
 *
 * `/store/uploads/sign` is the sharpest case on the current surface: it is
 * unauthenticated, and every call costs a `design_asset` row and a storage
 * signature **whether or not a file follows**. A loop against it fills a table
 * and mints signed write URLs. C2's 15 MB cap bounds each object; it does not
 * bound the number of them.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY REDIS AND NOT A MAP
 *
 * An in-memory limiter would be worse than none. It reads as enforced while
 * resetting on every deploy and counting per-process the moment there is more
 * than one instance — which Render's autoscaling makes true without anybody
 * deciding it. A limiter that is wrong only under load is wrong exactly when it
 * matters.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FIXED WINDOW, NOT SLIDING, AND THE COST IS STATED
 *
 * `INCR` plus `EXPIRE` is atomic in Redis without a Lua script, and it is one
 * round trip. The known weakness is the boundary: a caller can spend a full
 * window at 11:59:59 and another at 12:00:00, so the true worst case is 2× the
 * configured limit across two seconds.
 *
 * That is acceptable here because these limits exist to stop *loops*, not to
 * meter a paid API. A sliding-window log costs a sorted set per caller and a
 * Lua script to trim it, and buys precision this does not need. If a limit is
 * ever attached to billing, revisit this — the interface below does not change.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type RateLimitRule = {
  /** Requests permitted per window. */
  readonly limit: number
  readonly windowSeconds: number
  /**
   * What to do when **Redis itself** is unreachable.
   *
   * Not a style preference — the two answers protect different things, so it is
   * set per route rather than globally:
   *
   * - `false` (fail closed) for anything that mints a credential or writes a
   *   row. A Redis outage is precisely when an attacker would rather the
   *   limiter were absent, and refusing an upload for a few minutes is
   *   recoverable in a way an unbounded signing loop is not.
   * - `true` (fail open) for read-only endpoints, where the limiter protects
   *   capacity rather than integrity and taking the page down to protect it
   *   would be the larger failure.
   */
  readonly failOpen: boolean
}

export type RateLimitVerdict = {
  readonly allowed: boolean
  readonly limit: number
  readonly remaining: number
  /** Seconds until the window resets — the `Retry-After` value. */
  readonly resetSeconds: number
  /** True when the verdict came from a Redis failure rather than from a count. */
  readonly degraded: boolean
}

/**
 * §30.1 gives no figures, so these are chosen and stated rather than derived.
 *
 * Each is set to a number a human interacting with the site will not reach and
 * a script will reach in seconds. The window is deliberately short: a per-hour
 * limit lets a burst through and then locks out a legitimate customer for
 * fifty-nine minutes, which is the shape of limit people route around.
 */
export const RATE_LIMITS: Readonly<Record<string, RateLimitRule>> = {
  // Mints a signed write URL and creates a row. Fail closed.
  '/store/uploads/sign': { limit: 20, windowSeconds: 60, failOpen: false },
  // Writes a design row.
  '/store/personalisation/designs': { limit: 30, windowSeconds: 60, failOpen: false },
  // Pure computation, no write. A customer editing text in the studio fires
  // this on every change, so the limit is higher than it looks.
  '/store/personalisation/validate': { limit: 120, windowSeconds: 60, failOpen: true },
  // Read-only; the storefront calls it on the PDP and in the cart.
  '/store/delivery-estimate': { limit: 60, windowSeconds: 60, failOpen: true },
}

/**
 * Who is being limited.
 *
 * `x-forwarded-for`'s FIRST entry, because Cloudflare and Render both append
 * rather than replace — taking the last gives every caller the same proxy
 * address and turns a per-caller limit into a global one, which would lock out
 * the entire site the moment one script ran.
 *
 * Trusting a client-supplied header is only safe behind a proxy that overwrites
 * it. §17.2 puts Cloudflare in front of everything, which does. **If that ever
 * stops being true, this becomes spoofable and the limiter becomes decorative.**
 */
export function callerKeyFrom(forwardedFor: string | undefined, socketAddress: string | undefined): string {
  const first = forwardedFor?.split(',')[0]?.trim()
  if (first !== undefined && first.length > 0) return first
  return socketAddress ?? 'unknown'
}

export class RateLimiter {
  readonly #redis: Redis

  constructor(redis: Redis) {
    this.#redis = redis
  }

  /**
   * Count this request and decide.
   *
   * The key carries the window number, so expiry is a fallback rather than the
   * mechanism — a key that outlives its window is simply never read again.
   */
  async check(route: string, caller: string, rule: RateLimitRule, nowMs: number): Promise<RateLimitVerdict> {
    const windowMs = rule.windowSeconds * 1000
    const windowIndex = Math.floor(nowMs / windowMs)
    const key = `rl:${route}:${caller}:${String(windowIndex)}`
    const resetSeconds = Math.ceil(((windowIndex + 1) * windowMs - nowMs) / 1000)

    try {
      // Pipelined: one round trip, and EXPIRE is set every time rather than only
      // on creation. Setting it unconditionally costs nothing and removes the
      // race where a process dies between INCR and EXPIRE, leaving a key with no
      // TTL that would block that caller forever.
      const [incr] = (await this.#redis
        .multi()
        .incr(key)
        .expire(key, rule.windowSeconds + 1)
        .exec()) as [[Error | null, number], [Error | null, number]]

      const count = incr[1]

      return {
        allowed: count <= rule.limit,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - count),
        resetSeconds,
        degraded: false,
      }
    } catch (error: unknown) {
      // §31.3: this is an operational alert. A limiter that has quietly stopped
      // limiting is indistinguishable from one that is working, right up until
      // it matters, so the log line is the only thing that makes the difference
      // visible.
      console.error(
        `[rate-limit] Redis unavailable for ${route} — ${rule.failOpen ? 'ALLOWING' : 'REFUSING'} (fail-${rule.failOpen ? 'open' : 'closed'}): ${error instanceof Error ? error.message : String(error)}`,
      )

      return {
        allowed: rule.failOpen,
        limit: rule.limit,
        remaining: 0,
        resetSeconds: rule.windowSeconds,
        degraded: true,
      }
    }
  }
}

/**
 * The headers the contract promises: *"Limits are returned in headers so clients
 * back off rather than retry blindly."*
 *
 * Names follow the IETF `RateLimit-*` draft, which is what a generic HTTP client
 * looks for. `Retry-After` is added on refusal because it is the one every
 * client already understands.
 */
export function rateLimitHeaders(verdict: RateLimitVerdict): Record<string, string> {
  const headers: Record<string, string> = {
    'RateLimit-Limit': String(verdict.limit),
    'RateLimit-Remaining': String(verdict.remaining),
    'RateLimit-Reset': String(verdict.resetSeconds),
  }
  if (!verdict.allowed) headers['Retry-After'] = String(verdict.resetSeconds)
  return headers
}
