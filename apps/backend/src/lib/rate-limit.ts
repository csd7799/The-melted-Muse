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
  // Clears an asset's backoff so the next drain picks it up. One call per
  // finished upload, so the limit tracks `/sign`'s — a caller cannot complete
  // more uploads than it was given signatures for.
  '/store/uploads/:id/complete': { limit: 20, windowSeconds: 60, failOpen: false },
  // Polled by the studio roughly every two seconds while the eight steps run.
  // Read-only, so it fails open: an upload that finished successfully must not
  // look stuck because Redis is down.
  '/store/uploads/:id/status': { limit: 180, windowSeconds: 60, failOpen: true },
  // Writes a design row.
  '/store/personalisation/designs': { limit: 30, windowSeconds: 60, failOpen: false },
  // Pure computation, no write. A customer editing text in the studio fires
  // this on every change, so the limit is higher than it looks.
  '/store/personalisation/validate': { limit: 120, windowSeconds: 60, failOpen: true },
  // The studio's cold-start payload (E4.5) — one call per visit to the studio.
  // Read-only, and it fails OPEN because §19 makes this the interaction that
  // sells the product: a Redis outage must not be the reason a customer cannot
  // open the studio at all.
  '/store/personalisation/studio/:handle': { limit: 60, windowSeconds: 60, failOpen: true },
  // Read-only; the storefront calls it on the PDP and in the cart.
  '/store/delivery-estimate': { limit: 60, windowSeconds: 60, failOpen: true },
  /*
   * Every grid of products (§9.2). The limit is generous because one page view
   * is one call and a customer narrowing filters makes a handful in a row — and
   * because the storefront caches the response for sixty seconds, so a busy
   * category costs one call per minute per edge rather than one per visitor.
   *
   * Fails OPEN. It is read-only, and a Redis outage that emptied the shop would
   * turn a cache problem into a closed storefront.
   */
  '/store/listing': { limit: 120, windowSeconds: 60, failOpen: true },

  /*
   * E5.6 — the proof decision path. **The only unauthenticated endpoints in the
   * system that move an order**, so these two rules deserve their own note.
   *
   * `/store/proofs/:token` is read-only and fails OPEN. A customer has 96 hours
   * to respond before C1 cancels and refunds them (OQ3), and a Redis outage that
   * made the proof page unreachable would spend that window on our infrastructure
   * problem. Under D15 there is no second channel to fall back to (R14), which
   * makes closing this the more expensive failure by a wide margin.
   *
   * The limit is low because a legitimate customer opens this a handful of times
   * — once from the email, once more to look again — and the endpoint is the one
   * place where an attacker with no credential can probe for a valid token.
   * `verifyProofToken` makes that probe worthless (256 bits of entropy, and the
   * only thing a wrong token learns is the word `token_invalid`), so the limit is
   * defence in depth rather than the control.
   *
   * The decision endpoint writes, records a lifecycle transition and burns a
   * single-use token, so it fails CLOSED — the same classification
   * `/store/uploads/sign` has, and the unit test in `__tests__/rate-limit` asserts
   * that every writing store endpoint is on this side of the line.
   */
  '/store/proofs/:token': { limit: 30, windowSeconds: 60, failOpen: true },
  '/store/proofs/:token/respond': { limit: 10, windowSeconds: 60, failOpen: false },

  /*
   * E7 — checkout. The most expensive write in the system: it creates an order,
   * reserves stock atomically and opens a payment session.
   *
   * Fails **CLOSED**, like every other writing store route. The failure it
   * prevents is specific: a Redis outage that let this through unlimited would let
   * one caller hold the entire catalogue's stock behind abandoned checkouts. The
   * TTL sweeper would release all of it — half an hour later, having sold nothing
   * to anybody in the meantime, which during a festive evening is the whole
   * evening.
   *
   * Ten a minute is generous against a real customer and useless to a script: a
   * person retries a failed payment two or three times, switches method, tries
   * again, and never reaches ten.
   */
  '/store/checkout': { limit: 10, windowSeconds: 60, failOpen: false },

  /*
   * E7 — the §18.2 recovery link. Consumes a single-use token and returns the
   * cart, so it writes (`consumed_at`) and by the rule above should fail closed.
   *
   * **It deliberately fails OPEN, and the exception is argued rather than
   * assumed.** This endpoint is the last step of a recovery flow for a customer
   * whose payment has *already* failed once. Closing it during a Redis outage
   * spends the one chance to recover that sale on our own infrastructure problem —
   * the same argument D15 makes about `/store/proofs/:token`, and the same
   * conclusion.
   *
   * What makes it safe to make the exception: the token is 256 bits from
   * `randomBytes`, so the brute force this limit would otherwise be guarding
   * against is not a threat the limit is doing any work against; and the write is
   * a conditional `UPDATE … WHERE consumed_at IS NULL`, so replaying it cannot
   * consume twice however many requests arrive.
   *
   * The unit test in `__tests__/rate-limit` asserts the writing-routes-fail-closed
   * rule; this route is named there as its single documented exception, so the
   * exception cannot be copied to a new endpoint by accident.
   */
  '/store/checkout/recover': { limit: 20, windowSeconds: 60, failOpen: true },

  /*
   * E7 — the cart. The read fails OPEN, the three writes fail CLOSED.
   *
   * The read limit is high because §18.1's cart recomputes every price on each view
   * — cross-device persistence means a stored price is a stale price — so a customer
   * adjusting quantities generates a call per interaction rather than per page view.
   * Nothing here is cached, deliberately: a cached cart is a stale price with a CDN
   * in front of it, which makes this the busiest read on the purchase path.
   *
   * Add-to-cart writes, and it is also the endpoint an inventory-probing script
   * would reach for: it reports a shortfall with the exact quantity available. That
   * is the right behaviour for a customer (§18.1 wants "only two left" shown before
   * the payment screen) and it is a competitor's stock report if left unbounded.
   */
  '/store/carts/:cartId': { limit: 120, windowSeconds: 60, failOpen: true },
  '/store/carts/:cartId/line-items': { limit: 60, windowSeconds: 60, failOpen: false },
  '/store/carts/:cartId/line-items/:lineId': { limit: 60, windowSeconds: 60, failOpen: false },

  /*
   * E9 — discovery. §30.1 names search in its rate-limit row, and instant search
   * is why: a customer typing "personalised candle" fires a request per keystroke,
   * so the limit has to survive twenty in five seconds from one honest person.
   *
   * Both fail **OPEN**. They are read-only, and §14 already commits to degrading
   * search rather than failing it — *"reduced quality, never an error page"*. A
   * Redis outage that closed the search box would be the one failure mode that
   * clause exists to rule out, arriving from the wrong direction.
   *
   * **Both of these touch the database, and neither is a "writing route".** The
   * distinction the fail-closed rule actually draws is not "does a row get
   * written" — `/store/delivery-estimate` has always been on the open side while
   * warming a Redis key — it is *does the customer's outcome depend on the write*.
   *
   * Search appends to `search_query_log` and the gift finder upserts
   * `gift_finder_shortlist`; both are **best-effort analytics**, both are awaited
   * by nothing the response contains, and a failure of either is logged and
   * swallowed by the route. The gift-finder upsert is additionally idempotent by
   * construction — `ON CONFLICT DO UPDATE` on a code derived from the answers — so
   * any number of duplicate requests produce one row and a counter increment, and
   * an unlimited burst cannot hold a resource or oversell anything.
   *
   * That is why neither is a documented exception like `/store/checkout/recover`:
   * that route's write is the *point* of the request. These two would be no less
   * correct with the write removed entirely.
   */
  '/store/search': { limit: 120, windowSeconds: 60, failOpen: true },
  '/store/gift-finder': { limit: 60, windowSeconds: 60, failOpen: true },

  /*
   * E10 — published content: policies, the founder story, the journal (§9.2,
   * §15.2). Read-only, fails open, and generous because the storefront renders
   * these through ISR — a busy policy page costs one call per revalidation window
   * rather than one per visitor (§27.4).
   */
  '/store/content/:slug': { limit: 120, windowSeconds: 60, failOpen: true },

  /*
   * E10 — review submission. Writes a row that will appear on a public page, so it
   * fails **CLOSED** like every other writing store route.
   *
   * Three a minute rather than thirty: a review is a considered act, and this is
   * also the endpoint where a competitor would paste the same text at every
   * product in the catalogue. §30.1 puts Turnstile on review submission for the
   * same reason; this limit is the layer that works when the challenge is solved.
   */
  '/store/reviews': { limit: 3, windowSeconds: 60, failOpen: false },

  /*
   * E11 — a consent change (§30.3). Writes an append-only row, so it fails closed.
   *
   * The limit is low and the reason is not abuse: this endpoint is reached from an
   * account screen and from a one-click unsubscribe link, and neither is used more
   * than a handful of times by one person. A burst against it is either a script or
   * a retry loop, and both are better refused than recorded — a consent table full
   * of identical rows is a history nobody can read.
   */
  '/store/consent': { limit: 10, windowSeconds: 60, failOpen: false },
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
