/**
 * E5.6 — customer approval via a signed, expiring token, **no login**.
 *
 * The channel is email, and email alone (DECISIONS.md **D15** — WhatsApp is
 * deferred out of Phase 1). That ruling changes nothing in this file, which is
 * the point of it: **D6** puts the proof link outside authentication entirely,
 * so a token is a string that works identically in whatever carries it. WhatsApp
 * returns as a delivery adapter, not as a second approval mechanism.
 *
 * D15 does change the stakes, and R14 states them: with one channel there is no
 * second attempt, so a spam-foldered proof is a silent failure that ends in a C1
 * cancel-and-refund with the customer never having seen anything. Nothing here
 * can fix that — it is deliverability work — but it is why the refusal messages
 * below are written to be forwarded to a human rather than merely logged.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THERE IS NO LOGIN ON THIS PATH
 *
 * §14.2 lets a guest design and buy without an account, so a proof link that
 * demanded one would be a sign-up wall in front of the single most
 * time-sensitive action in the system — and the clock behind it (C1) cancels and
 * refunds the order if the customer does not act. A password reset at 11pm
 * before Diwali is how an order gets refunded that everybody wanted fulfilled.
 * Under D15 that argument gets stronger, not weaker: one channel, one link, and
 * anything standing between the customer and the button is a refund.
 *
 * So the link *is* the authorisation, and the security has to come from the
 * token's own properties rather than from a session:
 *
 *   **Single-purpose.** A token that approves cannot download the print file.
 *   **Expiring.** It stops working whether or not anyone remembers it exists.
 *   **Single-use.** `consumed_at` is set on the decision, not on the page view.
 *   **Stored as a hash.** §28.2: "Hash stored, never the token." A database
 *     dump, a log line or a support screenshot must not yield a working link.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NOTHING HERE COMPUTES A DIGEST. `verifyProofToken` is handed the digest of the
 * presented token and compares it with the stored one. That keeps this package
 * free of crypto and — more usefully — makes the entire approval path testable
 * without a key, including the refusals, which are the parts that matter and the
 * parts a crypto dependency would make awkward to exercise.
 *
 * @see §14.5, §43.4, §16 (link security), DECISIONS.md C1
 */

import { ProofingDataError, isActionableByCustomer, type IsoInstant, type ProofStatus } from './types.ts'

/* ========================================================================== *
 * PURPOSE AND SHAPE
 * ========================================================================== */

/**
 * What a token is for. **One purpose per token, always.**
 *
 * §28.2 makes `purpose` a column, and the reason is worth being explicit about:
 * a proof link is forwarded. Customers forward them to the person the gift is
 * for, to a partner, to a WhatsApp group. A token that could both approve *and*
 * download the print-ready file would put a commercially reusable artwork file
 * one forward away from anybody.
 */
export const TOKEN_PURPOSES = {
  /** View the proof and approve or request a change. The only one a customer ever gets. */
  PROOF_DECISION: 'proof_decision',
  /**
   * Fetch the rendered proof image itself, for the `<img>` on that page and for
   * the image in the email. Separate because that URL ends up in mail clients,
   * image proxies (Gmail fetches and caches every one) and CDN logs, and it must
   * not carry the right to decide anything.
   */
  PROOF_VIEW: 'proof_view',
} as const

export type TokenPurpose = (typeof TOKEN_PURPOSES)[keyof typeof TOKEN_PURPOSES]

export const ALL_TOKEN_PURPOSES: readonly TokenPurpose[] = Object.freeze(
  Object.values(TOKEN_PURPOSES),
)

/**
 * Bytes of entropy in the random part of a token.
 *
 * 32 — 256 bits. Larger than strictly needed against a rate-limited endpoint,
 * and the cost is thirty characters of URL. The reason for the margin is that
 * this token stands in for authentication on an endpoint that moves an order to
 * a state money depends on, and it lives in email archives and WhatsApp
 * backups indefinitely.
 */
export const TOKEN_ENTROPY_BYTES = 32

/**
 * How long a decision link lives, in hours.
 *
 * 168 — seven days, comfortably past the C1 cut-off (96h from `proof_sent`, per
 * OQ3) so that the *token* is never the thing that failed. If a customer clicks
 * a dead link the message must be "this order was cancelled and refunded, here
 * is why", not "this link has expired", which tells them nothing and generates a
 * support ticket instead of a re-purchase.
 *
 * The margin is the point: expiry is a backstop against an ancient forwarded
 * link, not part of the response deadline. Two mechanisms enforcing one deadline
 * is two mechanisms that will disagree.
 */
export const DECISION_TOKEN_TTL_HOURS = 168

/** The image link outlives nothing; it exists for as long as the decision does. */
export const VIEW_TOKEN_TTL_HOURS = DECISION_TOKEN_TTL_HOURS

export function ttlHoursFor(purpose: TokenPurpose): number {
  return purpose === TOKEN_PURPOSES.PROOF_DECISION
    ? DECISION_TOKEN_TTL_HOURS
    : VIEW_TOKEN_TTL_HOURS
}

/**
 * The string a token's digest is taken over.
 *
 * The random secret alone would be enough to be unguessable. Binding the proof
 * id and the purpose into the signed material buys something else: a token
 * cannot be *moved*. A stored digest lifted from one row and written into
 * another stops verifying, because the material no longer matches.
 *
 * Field separator is a character that cannot appear in any of the parts, so
 * `("a", "bc")` and `("ab", "c")` cannot produce the same material — the classic
 * concatenation ambiguity, and the reason this is a named function rather than a
 * template literal at the call site.
 */
export function tokenMaterial(input: {
  readonly proofId: string
  readonly purpose: TokenPurpose
  readonly secret: string
}): string {
  for (const [label, value] of [
    ['proofId', input.proofId],
    ['secret', input.secret],
  ] as const) {
    if (value.includes('\u0000') || value.length === 0) {
      throw new ProofingDataError(
        `\`${label}\` must be a non-empty string containing no NUL. It is part of signed material ` +
          'and an ambiguous separator is a token that can be forged by rearrangement.',
      )
    }
  }

  return ['tmm.proof', input.purpose, input.proofId, input.secret].join('\u0000')
}

/* ========================================================================== *
 * VERIFICATION
 * ========================================================================== */

/** The stored row, as §28.2 defines it. The token itself is never among these fields. */
export interface ProofTokenRecord {
  readonly proofId: string
  readonly purpose: TokenPurpose
  /** Hex digest of `tokenMaterial`. §28.2: hash stored, never the token. */
  readonly tokenHash: string
  readonly expiresAt: IsoInstant
  /** Set when the decision was recorded. Not when the page was opened. */
  readonly consumedAt: IsoInstant | null
}

export const TOKEN_REFUSAL_CODES = {
  /** The digest does not match. Deliberately indistinguishable from "no such token". */
  INVALID: 'token_invalid',
  EXPIRED: 'token_expired',
  /** Already used to record a decision. */
  CONSUMED: 'token_consumed',
  /** A view token was presented to the decision endpoint, or the reverse. */
  WRONG_PURPOSE: 'token_wrong_purpose',
  /** The token is fine; the proof has moved on — approved already, or cancelled under it. */
  PROOF_NOT_ACTIONABLE: 'proof_not_actionable',
} as const

export type TokenRefusalCode =
  (typeof TOKEN_REFUSAL_CODES)[keyof typeof TOKEN_REFUSAL_CODES]

export type TokenVerification =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: TokenRefusalCode; readonly message: string }

/**
 * May this presented token act on this proof, now?
 *
 * **Order matters and is not cosmetic.** The digest is checked first, before
 * expiry, before consumption, before the proof's status. Checking cheaper
 * conditions first would let an attacker with no valid token learn from the
 * response which proof ids exist and what state they are in, simply by varying
 * the id. Everything an unauthenticated caller can learn from a wrong token is
 * the single word `token_invalid`.
 *
 * The status check is last for the mirror-image reason: by then the caller has
 * proved they hold a token that we issued for this proof, so telling them
 * plainly that it was already approved is information they are entitled to, and
 * it is the message that prevents a support ticket.
 */
export function verifyProofToken(input: {
  /** Digest of the presented token, computed by the caller with the server key. */
  readonly presentedHash: string
  readonly record: ProofTokenRecord | null
  readonly expectedPurpose: TokenPurpose
  readonly proofStatus: ProofStatus
  readonly now: IsoInstant
}): TokenVerification {
  const invalid: TokenVerification = {
    ok: false,
    code: TOKEN_REFUSAL_CODES.INVALID,
    message:
      'This link is not valid. If it was forwarded or retyped, ask for the original — and if it ' +
      'came from us, contact support rather than trying again.',
  }

  if (input.record === null) return invalid
  if (!constantTimeEquals(input.presentedHash, input.record.tokenHash)) return invalid

  if (input.record.purpose !== input.expectedPurpose) {
    return {
      ok: false,
      code: TOKEN_REFUSAL_CODES.WRONG_PURPOSE,
      message:
        `This link is a \`${input.record.purpose}\` link and was presented to the ` +
        `\`${input.expectedPurpose}\` endpoint. Tokens are single-purpose so that a forwarded ` +
        'image link cannot approve an order.',
    }
  }

  if (input.record.expiresAt <= input.now) {
    return {
      ok: false,
      code: TOKEN_REFUSAL_CODES.EXPIRED,
      message:
        'This link has expired. Proof links are deliberately short-lived; contact us and we will ' +
        'send a fresh one.',
    }
  }

  if (input.record.consumedAt !== null) {
    return {
      ok: false,
      code: TOKEN_REFUSAL_CODES.CONSUMED,
      message:
        `This link was already used on ${input.record.consumedAt}. Your decision is recorded — ` +
        'nothing has been lost.',
    }
  }

  // Only reached by a caller holding a token we issued for this proof.
  if (
    input.expectedPurpose === TOKEN_PURPOSES.PROOF_DECISION &&
    !isActionableByCustomer(input.proofStatus)
  ) {
    return {
      ok: false,
      code: TOKEN_REFUSAL_CODES.PROOF_NOT_ACTIONABLE,
      message:
        `This proof is \`${input.proofStatus}\` and is no longer waiting on you. If that is a ` +
        'surprise, contact us — it is the sort of thing worth sorting out by message rather than ' +
        'by clicking again.',
    }
  }

  return { ok: true }
}

/**
 * Compare two hex digests without leaking where they first differ.
 *
 * `a === b` on strings short-circuits at the first differing character, and the
 * timing difference is measurable across enough requests. It is a small margin
 * here — the digests are of unguessable material and the endpoint is rate
 * limited — but this is four lines and the alternative is an argument about how
 * small "small" is.
 *
 * Length is compared without branching to a fast return for the same reason,
 * and both operands are folded so a length mismatch still walks the full loop.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  let difference = a.length ^ b.length
  const length = Math.max(a.length, b.length)

  for (let index = 0; index < length; index += 1) {
    // `charCodeAt` past the end is NaN, and NaN ^ n is 0 — which would make a
    // short string that prefixes a long one compare equal on the overrun. The
    // `|| 0` substitutes a code that no hex digit uses, so the length mismatch
    // already folded in is never cancelled out.
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0)
  }

  return difference === 0
}

/**
 * When a token issued now should expire.
 *
 * Returned as an instant rather than a duration because it is stored as one:
 * `expires_at` is a column, and a TTL kept only in configuration means every
 * token already issued silently changes deadline when somebody edits the config.
 */
export function expiryFor(input: {
  readonly issuedAt: IsoInstant
  readonly purpose: TokenPurpose
  readonly ttlHours?: number
}): IsoInstant {
  const issued = Date.parse(input.issuedAt)

  if (Number.isNaN(issued)) {
    throw new ProofingDataError(`\`${input.issuedAt}\` is not a parseable RFC 3339 instant.`)
  }

  const hours = input.ttlHours ?? ttlHoursFor(input.purpose)

  if (!Number.isFinite(hours) || hours <= 0) {
    throw new ProofingDataError(`A token TTL must be a positive number of hours, got ${hours}.`)
  }

  return new Date(issued + hours * 3_600_000).toISOString()
}
