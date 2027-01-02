import { model } from '@medusajs/framework/utils'

/**
 * §18.2 / §23.1 / §43.3 — the link that gets a failed checkout back.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE HASH IS STORED. THE TOKEN NEVER IS.
 *
 * This is the same rule `proof_token` follows (`docs/architecture/erd.md` §5.3, §43.4), and
 * for the same reason: the token is a **bearer credential**. Anyone holding it can
 * see an order's contents — the gift note, the personalisation, the delivery
 * address — with no login, because that is the entire point (§43.4, D6: the link
 * arrives by email on a phone the customer has never logged in on).
 *
 * A database that stores the token can hand out that access to anyone who reads
 * it: a backup, a support screen, a `SELECT *` pasted into a ticket. Storing
 * `sha256(token)` means the database can *check* a token presented to it and
 * cannot *produce* one. The plaintext exists in exactly two places — the email
 * that was sent, and the URL the customer clicks.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * SINGLE-PURPOSE, AND WHY THAT IS A COLUMN RATHER THAN AN ASSUMPTION
 *
 * §43.4 requires these tokens to be single-purpose. `purpose` is here so a
 * recovery token cannot be replayed against the proof-approval endpoint if the two
 * ever share a verification helper — which they will, because they should.
 * Enforcing purpose at the row makes that sharing safe.
 *
 * `consumed_at` is checked **before** expiry by `checkRecoveryLink`, because "you
 * have already completed this order" and "this link has expired" need different
 * words to the customer.
 *
 * @see packages/checkout/src/recovery.ts — the schedule and `checkRecoveryLink`
 * @see docs/architecture/erd.md §5.3 — `proof_token`, the table this deliberately mirrors
 */
export const RecoveryLink = model
  .define('recovery_link', {
    id: model.id().primaryKey(),

    /** The order that failed to be paid for. Not a foreign key — §4.2. */
    order_id: model.text(),

    /**
     * The cart to restore.
     *
     * Held separately from the order because §18.2's requirement is that **the
     * cart and the personalisation are never lost** — and the cart is the thing
     * with the design attached to it (G2). Recovering to the order would recover a
     * `payment_failed` record; recovering to the cart puts the customer back where
     * they were, with their photograph and their chosen font still there.
     */
    cart_id: model.text(),

    /**
     * `sha256(token)`, lowercase hex. Never the token. See the header.
     *
     * Unique, and that uniqueness is doing real work: it is what makes a token
     * un-reissuable and what turns a replay into a lookup that finds an already
     * `consumed_at` row rather than a second live credential.
     */
    token_hash: model.text(),

    /**
     * What this token is allowed to do. One value today; the column exists so the
     * §43.4 single-purpose rule is enforced rather than assumed. See the header.
     */
    purpose: model.enum(['payment_recovery']).default('payment_recovery'),

    /**
     * When it stops working — `failed_at + link_lifetime_hours`, from
     * `DEFAULT_RECOVERY_POLICY`.
     *
     * Bounded rather than permanent, and both reasons are about honesty: prices
     * and stock move, so a fortnight-old link restores a cart we may no longer be
     * able to sell; and an unexpiring bearer credential is one that leaks
     * eventually.
     */
    expires_at: model.dateTime(),

    /** When it was used. Null while live. Checked before expiry — see the header. */
    consumed_at: model.dateTime().nullable(),

    /**
     * How many recovery messages have been sent against this link, and when the
     * last one went.
     *
     * Here rather than only in `notification_log` because §23.2's frequency cap is
     * checked on the send path and this is the row that path already holds. The
     * log remains the record; this is the counter.
     */
    attempts_sent: model.number().default(0),
    last_sent_at: model.dateTime().nullable(),
  })
  .indexes([
    /** The verification read, and the un-reissuability guarantee. See `token_hash`. */
    { on: ['token_hash'], unique: true, where: 'deleted_at IS NULL' },

    /**
     * "Does this order already have a live link?" — so a second failure on the
     * same order reuses the link rather than minting a second live credential and
     * sending the customer two different URLs.
     */
    { on: ['order_id'] },

    /**
     * The retention purge (§30.3). An expired bearer credential is a row with no
     * remaining purpose, and the purge is what §30.3 requires be automated rather
     * than intended.
     */
    { on: ['expires_at'], where: 'deleted_at IS NULL' },
  ])

export default RecoveryLink
