import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `proof_token`. Roadmap **E5.6**.
 *
 * > "proof_id, token_hash, purpose, expires_at, consumed_at. **Hash stored,
 * >  never the token.** Single-purpose, expiring (§43.4)."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS TABLE IS THE AUTHENTICATION FOR THE ONLY UNAUTHENTICATED WRITE PATH
 *
 * §14.2 lets a guest buy without an account, and C1 cancels and refunds an order
 * whose proof goes unanswered. A login wall in front of that button is a refund.
 * So the link *is* the authorisation, and every property that makes that safe is
 * a column here rather than a convention somewhere else:
 *
 *   `token_hash`  — **the token itself is never stored.** A database dump, a log
 *                   line or a support screenshot must not yield a working link.
 *   `purpose`     — one purpose per token. A proof link gets forwarded to the
 *                   person the gift is for; a token that could both approve and
 *                   fetch the print-ready file would put a commercially reusable
 *                   artwork file one forward away from anybody.
 *   `expires_at`  — it stops working whether or not anyone remembers it exists.
 *   `consumed_at` — set on the *decision*, never on the page view. A customer who
 *                   opens the email twice has not used anything up.
 *
 * The digest is taken over `tokenMaterial(proofId, purpose, secret)` — the proof
 * id and purpose are bound into the signed material, so a hash lifted from one
 * row and written into another stops verifying.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Under **D15** the carrier is email and email alone. That changes nothing here,
 * which is the point: **D6** puts this link outside authentication entirely, so
 * the channel is a delivery detail. What D15 changes is the stakes — R14 — since
 * a spam-foldered proof is now a silent failure with no second channel behind it.
 *
 * @see packages/proofing/src/tokens.ts, §43.4, §16
 */
export const ProofToken = model.define('proof_token', {
  id: model.id().primaryKey(),

  /** Same-module reference, so a plain column and a real FK in the migration. */
  proof_id: model.text(),

  /**
   * Hex digest of the signed material. **Not the token.**
   *
   * Unique in the migration: two rows with one digest would mean one link
   * authorising two proofs, and `verifyProofToken` would accept whichever row
   * came back first.
   */
  token_hash: model.text(),

  /** Mirrors `TOKEN_PURPOSES`. `proof_decision` acts; `proof_view` only looks. */
  purpose: model.enum(['proof_decision', 'proof_view']),

  /**
   * Stored as an instant, not derived from a TTL at read time.
   *
   * A TTL kept only in configuration means every token already issued silently
   * changes deadline when somebody edits the config — including tokens sitting in
   * inboxes. `expiryFor` computes this once, at issue.
   */
  expires_at: model.dateTime(),

  /**
   * Set when the decision was recorded. Null means unused, which is what
   * `verifyProofToken` checks.
   */
  consumed_at: model.dateTime().nullable(),

  /**
   * The IP that presented it, recorded on consumption.
   *
   * Not for rate limiting — §30.1's limiter does that upstream. This is the
   * evidence half of §43.3's "approval recorded with timestamp — this is the
   * evidence in any later dispute": an approval with no origin is weaker evidence
   * than one with.
   */
  consumed_from_ip: model.text().nullable(),
})
  .indexes([
    // THE HOT PATH, and the only read that matters: "is this presented digest a
    // token we issued?". Unique, for the reason on `token_hash` above.
    { on: ['token_hash'], unique: true, where: 'deleted_at IS NULL' },

    // "The live decision link for this proof" — what the resend path looks up,
    // and what the chase message needs so it links to the same token rather than
    // minting a second one the customer now has two of.
    { on: ['proof_id', 'purpose'] },

    // §30.3's purge: expired, consumed, or both. A token past its expiry has no
    // further use and is a credential-shaped row we should not keep forever.
    { on: ['expires_at'] },
  ])
