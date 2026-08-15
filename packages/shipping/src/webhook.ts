/**
 * §27.2 and §43.4 — an inbound webhook that is signature-verified, deduplicated
 * by provider event id, and safe to replay.
 *
 * > "**Every inbound webhook writes to `idempotency_key` before it acts.**
 * >  Payment providers retry, and a duplicate order confirmation is worse than a
 * >  delayed one."
 *
 * This file provides the two things that decision needs and the route cannot be
 * trusted to improvise: a constant-time credential check, and a **derived**
 * idempotency key.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SHIPROCKET'S MECHANISM IS WEAKER THAN RAZORPAY'S, AND THAT CHANGES THE DESIGN
 *
 * Razorpay signs the body with HMAC-SHA256, so a valid signature proves the body
 * was not altered. Shiprocket authenticates with a **static shared token** in a
 * header — which proves only that the caller knows the token, and says nothing
 * about the body. Anyone who ever learns the token can post any payload.
 *
 * Both are supported here, and the asymmetry is handled rather than papered over:
 *
 *   - {@link verifyWebhookCredential} compares in constant time either way, so a
 *     timing oracle cannot recover the token a byte at a time.
 *   - With a shared token, deduplication stops being an efficiency measure and
 *     becomes the second half of the defence, so {@link webhookIdempotencyKey}
 *     **refuses** a payload with no event id rather than inventing one from a
 *     hash of the body — two genuine updates for one AWB seconds apart would
 *     hash differently and both apply, while a replay of one would be silently
 *     accepted as new.
 *   - The route still treats every field as untrusted input. A token check is
 *     authentication, not validation.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

import { ShippingInputError } from './types.ts'

/** How the provider proves who it is. */
export const CREDENTIAL_SCHEMES = {
  /** A static token in a header. Shiprocket's mechanism. */
  SHARED_TOKEN: 'shared_token',
  /** HMAC-SHA256 over the raw body, hex-encoded. The stronger option. */
  HMAC_SHA256: 'hmac_sha256',
} as const

export type CredentialScheme =
  (typeof CREDENTIAL_SCHEMES)[keyof typeof CREDENTIAL_SCHEMES]

/**
 * Verify an inbound webhook's credential.
 *
 * **Takes the raw body**, not a parsed object. `JSON.parse` followed by
 * `JSON.stringify` does not round-trip byte-for-byte — key order and number
 * formatting both move — so an HMAC computed over a re-serialised body fails
 * intermittently and the usual response is to disable the check.
 *
 * Returns a boolean rather than throwing. The caller answers `401` and records
 * the attempt; an exception here would be caught somewhere that turns it into a
 * `500`, and a provider seeing 500s retries the same rejected payload for hours.
 */
export function verifyWebhookCredential(input: {
  readonly scheme: CredentialScheme
  readonly raw_body: string
  readonly presented: string | undefined
  readonly secret: string
}): boolean {
  if (input.presented === undefined || input.presented === '') return false
  if (input.secret === '') {
    // An empty configured secret would make every request valid under a naive
    // comparison. Refuse rather than authenticate the world.
    return false
  }

  const expected =
    input.scheme === CREDENTIAL_SCHEMES.HMAC_SHA256
      ? createHmac('sha256', input.secret).update(input.raw_body, 'utf8').digest('hex')
      : input.secret

  return constantTimeEquals(input.presented, expected)
}

/**
 * Length-safe constant-time comparison.
 *
 * `timingSafeEqual` throws on a length mismatch, and a naive length check before
 * it leaks the expected length. Hashing both sides to a fixed width first removes
 * the length channel entirely — the comparison is then always over 32 bytes,
 * whatever arrived.
 */
function constantTimeEquals(presented: string, expected: string): boolean {
  const left = createHmac('sha256', 'tmm-webhook-compare').update(presented, 'utf8').digest()
  const right = createHmac('sha256', 'tmm-webhook-compare').update(expected, 'utf8').digest()
  return timingSafeEqual(left, right)
}

/* ── Idempotency ──────────────────────────────────────────────────────────── */

/** The `idempotency_key.scope` this provider's events are claimed under. */
export const WEBHOOK_SCOPE = 'webhook:shiprocket'

/**
 * The key to claim before acting.
 *
 * Derived from the provider's own event id, which is the only thing that
 * identifies "this update" across retries. A hash of the body would not: two
 * genuine updates arriving seconds apart differ, so both would be accepted, while
 * an exact replay would be indistinguishable from the original — and the whole
 * point is to tell those two cases apart.
 *
 * Refuses an absent id rather than falling back. §27.2 requires replay safety, and
 * a fallback that silently is not replay-safe is worse than a refused webhook: the
 * provider retries a refusal, and somebody notices.
 */
export function webhookIdempotencyKey(input: {
  readonly provider_event_id: string | null | undefined
  readonly awb: string
}): { readonly scope: string; readonly key: string } {
  const id = input.provider_event_id?.trim() ?? ''

  if (id === '') {
    throw new ShippingInputError(
      'The webhook carried no provider event id, so it cannot be deduplicated. §27.2 requires ' +
        'every inbound webhook to be safe to replay; a key derived from the body would accept a ' +
        'replay as new and reject two genuine updates as duplicates. Refuse it and let the ' +
        'provider retry — a rejected webhook is visible, a double-applied one is not.',
    )
  }

  // The AWB is included so a provider that recycles event ids across shipments
  // cannot have one shipment's update suppress another's.
  return { scope: WEBHOOK_SCOPE, key: `${input.awb}:${id}` }
}
