import { Redis } from 'ioredis'

/**
 * §27.4's cache for the delivery estimate — "Redis, keyed pincode + lead-time
 * class, short TTL".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ITS OWN FILE AND NOT A FEW LINES IN THE ROUTE
 *
 * G3's finding about the delivery promise was that it is "a real service with
 * real caching. Unowned." The caching half is as easy to get subtly wrong as
 * the arithmetic, and in the same direction: a stale entry is a date the
 * workshop never agreed to, served fast.
 *
 * THREE RULES, EACH OF WHICH HAS A FAILURE BEHIND IT
 *
 * **1. The key never contains a product id.** `deliveryCacheKey` in
 * `@tmm/delivery-promise` builds it from pincode + lead-time class + capability,
 * because every product sharing those produces the same answer. Keying by
 * product gives one entry per product per pincode and a hit rate near zero on
 * the day it matters most (§38.3).
 *
 * **2. The key contains the shop-local DATE.** The promise depends on today and
 * on whether the cut-off has passed; an entry written at 13:00 is wrong at
 * 14:01 and catastrophically wrong tomorrow. The date is in the key and the TTL
 * is short, so the two mechanisms disagree in the safe direction — a key that
 * outlives its day is simply never read again.
 *
 * **3. A cache failure is a cache miss, never an error.** Redis being down must
 * make the endpoint slower, not broken. This is the opposite of the rate
 * limiter's fail-closed stance on `/store/uploads/sign`, and deliberately so:
 * there, failing open lets an attacker through; here, failing closed would take
 * the delivery estimate off every product page during a Redis blip.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §27.4 — cache policy
 * @see packages/delivery-promise/src/promise.ts — `deliveryCacheKey`
 */

/**
 * Sixty seconds.
 *
 * Short because the inputs move: a capacity row is decremented on every
 * transition to `in_production` (§21.4), and during a festive week that is the
 * difference between "arrives Thursday" and "arrives Monday". Long enough that a
 * traffic spike on a PDP is not one Postgres round-trip per visitor, which is
 * the entire reason §27.4 asks for a cache.
 *
 * It is a starting point, not a measured one. The number to watch is the hit
 * rate during a festive week, not on an ordinary Tuesday.
 */
export const DELIVERY_CACHE_TTL_SECONDS = 60

/** The subset of ioredis this module uses. Narrow, so a test can pass a fake. */
export type CacheClient = {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string, mode: 'EX', ttl: number) => Promise<unknown>
}

let client: CacheClient | undefined
let attempted = false

/**
 * One lazily-opened connection, or `undefined` when `REDIS_URL` is unset.
 *
 * Lazy for the same reason `middlewares.ts` is: this module is loaded by
 * `medusa build`, by `medusa exec` and by every migration, and none of those
 * should open a Redis connection or fail because Redis is not running.
 *
 * **An unset `REDIS_URL` is allowed in every environment here**, unlike the rate
 * limiter, which refuses in production. A missing limiter is a security hole
 * serving unlimited public endpoints; a missing cache is a slower correct answer.
 */
function cacheClient(): CacheClient | undefined {
  if (attempted) return client
  attempted = true

  const url = process.env['REDIS_URL']
  if (url === undefined || url.length === 0) return undefined

  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    // Bounded, so a Redis outage costs 200ms per request rather than hanging
    // the PDP's delivery zone behind a reconnect.
    commandTimeout: 200,
    enableOfflineQueue: true,
  })

  redis.on('error', (error: Error) => {
    console.error(`[delivery-cache] redis: ${error.message}`)
  })

  client = redis
  return client
}

/** Test seam. Passing `undefined` restores the real client on the next call. */
export function setDeliveryCacheClient(fake: CacheClient | undefined): void {
  client = fake
  attempted = fake !== undefined
}

/**
 * The full Redis key.
 *
 * `deliveryCacheKey` supplies the §27.4 half; the shop-local date and a version
 * prefix are added here. The version is what makes a promise-logic change
 * deployable: bump it and every entry written by the old code is unreachable,
 * rather than being served for another minute by a process that no longer agrees
 * with it.
 */
export function deliveryRedisKey(promiseKey: string, shopDate: string): string {
  return `dp:v1:${shopDate}:${promiseKey}`
}

/** A miss on absence, on malformed JSON, and on any Redis failure. */
export async function readCached<T>(key: string): Promise<T | undefined> {
  const redis = cacheClient()
  if (redis === undefined) return undefined

  try {
    const raw = await redis.get(key)
    if (raw === null) return undefined
    return JSON.parse(raw) as T
  } catch (error) {
    console.error(`[delivery-cache] read failed for ${key}: ${String(error)}`)
    return undefined
  }
}

/** Best-effort. A write that fails is logged and forgotten — the caller already has its answer. */
export async function writeCached(key: string, value: unknown): Promise<void> {
  const redis = cacheClient()
  if (redis === undefined) return

  try {
    await redis.set(key, JSON.stringify(value), 'EX', DELIVERY_CACHE_TTL_SECONDS)
  } catch (error) {
    console.error(`[delivery-cache] write failed for ${key}: ${String(error)}`)
  }
}
