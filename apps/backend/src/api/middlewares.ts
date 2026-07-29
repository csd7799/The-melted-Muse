import { defineMiddlewares } from '@medusajs/framework/http'
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { Redis } from 'ioredis'

import {
  RATE_LIMITS,
  RateLimiter,
  callerKeyFrom,
  rateLimitHeaders,
  type RateLimitRule,
} from '../lib/rate-limit'

/**
 * HTTP middleware — **OQ22**, §30.1's rate limits.
 *
 * The contract marks the public store endpoints "Public, rate-limited" and
 * publishes a `429` that nothing could produce until now. This is what makes
 * that response reachable.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE CONNECTION, LAZILY OPENED
 *
 * Created on first use rather than at import, because this module is loaded by
 * `medusa build`, by `medusa exec` and by every migration — and none of those
 * should open a Redis connection or fail because Redis is not running. The seed
 * script in particular must work with `docker compose` down.
 * ─────────────────────────────────────────────────────────────────────────────
 */

let redis: Redis | undefined
let limiter: RateLimiter | undefined

function limiterOrUndefined(): RateLimiter | undefined {
  if (limiter !== undefined) return limiter

  const url = process.env['REDIS_URL']
  if (url === undefined || url.length === 0) return undefined

  redis = new Redis(url, {
    maxRetriesPerRequest: 1,

    // `commandTimeout` is what stops a limiter becoming a latency spike: during
    // a real outage each check fails in 500ms and the rule's `failOpen` decides,
    // rather than the request hanging while ioredis reconnects.
    commandTimeout: 500,

    // Offline queueing stays ON, and this was found by testing rather than
    // reasoned about. Turning it off looked right — "a limiter must not queue" —
    // but ioredis connects asynchronously, so every request arriving between
    // process start and the connection becoming ready failed with "Stream isn't
    // writeable". On `/store/uploads/sign` that is fail-closed, which means a
    // burst of refused uploads on every single deploy.
    //
    // With it on, those first commands buffer for the few milliseconds the
    // connect takes, and `commandTimeout` above still bounds the outage case.
    enableOfflineQueue: true,
  })

  redis.on('error', (error: Error) => {
    console.error(`[rate-limit] redis: ${error.message}`)
  })

  limiter = new RateLimiter(redis)
  return limiter
}

/**
 * Build the middleware for one route.
 *
 * **A missing `REDIS_URL` is refused in production and allowed in development.**
 * The asymmetry is deliberate: a developer running `npm run dev` without
 * `docker compose up` should get a working store, but a deployed instance
 * silently serving unlimited public endpoints because one environment variable
 * was unset is exactly the failure §30.1 exists to prevent — and it is invisible
 * until somebody finds it.
 */
function rateLimit(route: string, rule: RateLimitRule) {
  return async (
    req: MedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction,
  ): Promise<void> => {
    const active = limiterOrUndefined()

    if (active === undefined) {
      if (process.env['NODE_ENV'] === 'production') {
        console.error(`[rate-limit] REDIS_URL is unset — refusing ${route} rather than serving it unlimited.`)
        res.status(503).json({
          code: 'rate_limiter_unavailable',
          message: 'This endpoint is temporarily unavailable.',
        })
        return
      }
      next()
      return
    }

    const forwarded = req.headers['x-forwarded-for']
    const caller = callerKeyFrom(
      Array.isArray(forwarded) ? forwarded[0] : forwarded,
      req.socket.remoteAddress,
    )

    const verdict = await active.check(route, caller, rule, Date.now())

    for (const [name, value] of Object.entries(rateLimitHeaders(verdict))) {
      res.setHeader(name, value)
    }

    if (verdict.allowed) {
      next()
      return
    }

    // The published `Error` schema: a code a client can switch on and a message
    // a person can read. §33.2 — state the problem and the remedy.
    res.status(429).json({
      code: 'rate_limited',
      message: `Too many requests. Try again in ${String(verdict.resetSeconds)} seconds.`,
    })
  }
}

export default defineMiddlewares({
  routes: Object.entries(RATE_LIMITS).map(([route, rule]) => ({
    matcher: route,
    middlewares: [rateLimit(route, rule)],
  })),
})
