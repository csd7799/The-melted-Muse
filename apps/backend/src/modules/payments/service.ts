import { createHash, randomBytes, randomUUID } from 'node:crypto'

import type { Context } from '@medusajs/framework/types'
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from '@medusajs/framework/utils'
import type { CodCustomer, CodDestination } from '@tmm/checkout'

import { CodRiskRule } from './models/cod-risk-rule'
import { PaymentAttempt } from './models/payment-attempt'
import { RecoveryLink } from './models/recovery-link'

/**
 * The payments module's persistence. **It holds no payment rules.**
 *
 * Whether COD is allowed, what advance it needs, when a reservation may be
 * released and what a recovery schedule looks like are all decided by
 * `@tmm/checkout`; whether a webhook is genuine and what it means is decided by
 * `@tmm/payments`. Both are pure and exhaustively tested. This service reads
 * rows, writes rows, and does as it is told — the same arrangement
 * `CatalogueModuleService` has with `@tmm/catalogue`.
 *
 * Two methods are exceptions, and both for the same reason the catalogue's
 * `reserveAtomically` is one: **they are properties of a transaction or of a
 * cryptographic primitive, and neither can be expressed in a pure function.**
 * `issueRecoveryToken` mints a secret; `claimRecoveryLink` consumes one exactly
 * once. Everything else here is a row.
 */

/** The minimum of MikroORM's EntityManager this service uses. Kept narrow deliberately. */
type SqlManager = {
  execute: <T = Record<string, unknown>[]>(sql: string, params?: unknown[]) => Promise<T>
}

/** A freshly minted token and the row that will verify it. */
export type IssuedRecoveryToken = {
  /**
   * The plaintext token. **Returned once and never stored.**
   *
   * The caller puts it in a URL and hands it to the outbox. Nothing may log it,
   * and nothing may persist it — see the header of `models/recovery-link.ts`.
   */
  readonly token: string
  readonly link_id: string
  readonly expires_at: Date
}

class PaymentsModuleService extends MedusaService({
  CodRiskRule,
  PaymentAttempt,
  RecoveryLink,
}) {
  /* ====================================================================== *
   * COD RISK — §20.1
   * ====================================================================== */

  /**
   * The two blocklist answers `decideCod` needs, in one read each.
   *
   * Returns the shapes `@tmm/checkout` declares rather than rows, so the call
   * site in the checkout route reads as `decideCod({ destination, customer, … })`
   * with no translation step in between. A translation step is where a `blocked`
   * flag gets inverted.
   *
   * **An expired rule does not block.** `expires_at` exists so a block is a
   * decision the business is forced to re-take (see the model), and honouring it
   * here rather than in a nightly cleanup means an expiry takes effect at the
   * moment it says it does, not at the next sweep.
   *
   * `cod_serviceable` is deliberately **not** answered here: it belongs to
   * `pincode_serviceability` in the delivery module, which is the courier's
   * capability rather than our policy. The checkout route composes the two.
   */
  async codRiskFor(
    input: { pincode: string; identityHash: string; now: Date },
  ): Promise<{ pincodeBlocked: boolean; customerBlocked: boolean }> {
    const rules = await this.listCodRiskRules({
      $or: [
        { subject_type: 'pincode', subject_value: input.pincode },
        { subject_type: 'customer', subject_value: input.identityHash },
      ],
    })

    const live = rules.filter(
      (rule) => rule.expires_at === null || new Date(rule.expires_at) > input.now,
    )

    return {
      pincodeBlocked: live.some((rule) => rule.subject_type === 'pincode'),
      customerBlocked: live.some((rule) => rule.subject_type === 'customer'),
    }
  }

  /**
   * Compose this module's answer with the courier's into the two inputs
   * `decideCod` takes.
   *
   * A convenience, and a deliberate one: the alternative is a checkout route that
   * assembles two objects from three sources, which is where `blocked: false` gets
   * passed for a pincode nobody looked up. One function, one place to be wrong.
   */
  async codInputsFor(input: {
    pincode: string
    identityHash: string
    codServiceable: boolean
    now: Date
  }): Promise<{ destination: CodDestination; customer: CodCustomer }> {
    const risk = await this.codRiskFor(input)

    return {
      destination: {
        pincode: input.pincode,
        cod_serviceable: input.codServiceable,
        blocked: risk.pincodeBlocked,
      },
      customer: { identity_hash: input.identityHash, blocked: risk.customerBlocked },
    }
  }

  /**
   * §20.1's "so the list learns" — record an RTO against a pincode and a customer.
   *
   * `ON CONFLICT … DO UPDATE` rather than a read-then-write because two RTOs
   * processed concurrently would otherwise both read `rto_count = 2` and both
   * write 3, quietly losing a refusal from a list whose entire value is its count.
   *
   * **It does not block anything by itself.** Counting and blocking are separated
   * on purpose: an automatic block on the first refusal would blacklist a customer
   * whose parcel was lost by the courier. A human decides, and this gives them the
   * number to decide on.
   */
  @InjectTransactionManager()
  async recordRtoOutcome(
    input: { pincode: string; identityHash: string; orderId: string },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as SqlManager

    for (const [subjectType, subjectValue] of [
      ['pincode', input.pincode],
      ['customer', input.identityHash],
    ] as const) {
      await manager.execute(
        `
        INSERT INTO "cod_risk_rule"
          ("id", "subject_type", "subject_value", "reason", "rto_count", "created_at", "updated_at")
        VALUES (?, ?, ?, ?, 1, now(), now())
        ON CONFLICT ("subject_type", "subject_value") WHERE "deleted_at" IS NULL
        DO UPDATE SET "rto_count" = "cod_risk_rule"."rto_count" + 1, "updated_at" = now();
        `,
        [
          `codrisk_${randomUUID()}`,
          subjectType,
          subjectValue,
          // A counted-but-unblocked row still needs a reason, because the column is
          // NOT NULL and because an operator reviewing the list has to be able to
          // tell an automatic count from a judgement call.
          `Automatic: RTO recorded on order ${input.orderId}. Counted, not blocked — a human decides.`,
        ],
      )
    }
  }

  /* ====================================================================== *
   * RECOVERY LINKS — §18.2, §23.1
   * ====================================================================== */

  /**
   * Mint a recovery token, store only its hash, and return the plaintext once.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * 32 BYTES FROM `randomBytes`, NOT A UUID
   *
   * A v4 UUID carries 122 bits of entropy and is fine on that count, but it *reads*
   * like an identifier, and identifiers get logged, put in analytics, and pasted
   * into support tickets. This is a **bearer credential**: it grants access to an
   * order's gift note and delivery address with no login. 256 bits of base64url
   * that looks like a secret is treated like one.
   *
   * SHA-256 rather than a password hash, deliberately. Argon2 and bcrypt defend a
   * *low-entropy* secret against offline guessing; a 256-bit random token has
   * nothing to guess, so the slow hash buys nothing and costs latency on a path
   * §29 budgets. The property needed here is one-wayness, which SHA-256 has.
   * ─────────────────────────────────────────────────────────────────────────
   *
   * **Reuses a live link for the same order** rather than minting a second. A
   * customer who fails payment twice would otherwise hold two working URLs and be
   * sent two different ones, and §23.2's cap is counted per link.
   */
  @InjectTransactionManager()
  async issueRecoveryToken(
    input: { orderId: string; cartId: string; expiresAt: Date; now: Date },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<IssuedRecoveryToken | null> {
    const existing = await this.listRecoveryLinks(
      { order_id: input.orderId, consumed_at: null },
      {},
      sharedContext,
    )

    const live = existing.find((link) => new Date(link.expires_at) > input.now)

    if (live !== undefined) {
      // A live link exists and its plaintext is gone — by design. There is nothing
      // to return, and returning null is the honest answer: the caller must send
      // the message that was already scheduled rather than mint a second
      // credential. See the header.
      return null
    }

    const token = randomBytes(32).toString('base64url')

    const [created] = await this.createRecoveryLinks(
      [
        {
          order_id: input.orderId,
          cart_id: input.cartId,
          token_hash: hashToken(token),
          purpose: 'payment_recovery' as const,
          expires_at: input.expiresAt,
          attempts_sent: 0,
        },
      ],
      sharedContext,
    )

    if (created === undefined) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        'Failed to create a recovery link row; the token has been discarded rather than returned ' +
          'against no row to verify it.',
      )
    }

    return { token, link_id: created.id, expires_at: input.expiresAt }
  }

  /**
   * Consume a recovery token exactly once, or report why not.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * THE `consumed_at IS NULL` IN THE WHERE CLAUSE IS THE WHOLE MECHANISM
   *
   * It is a conditional UPDATE, so two requests arriving with the same token — a
   * double-tapped link on a slow phone, which is the common case, not the exotic
   * one — serialise on the row and exactly one gets a result back. A
   * read-then-write would let both proceed.
   *
   * Expiry is checked in the same statement rather than afterwards, so an expired
   * token is never marked consumed. That distinction matters to the customer: a
   * consumed link says "you have already completed this order" and an expired one
   * says something else, and a token that got marked consumed on the way to being
   * refused would tell them the wrong one.
   * ─────────────────────────────────────────────────────────────────────────
   *
   * The token itself is **never** logged by this method, including in its error
   * paths. A failed verification logs that a token failed, not which.
   */
  @InjectTransactionManager()
  async claimRecoveryLink(
    input: { token: string; now: Date },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<
    | { ok: true; order_id: string; cart_id: string }
    | { ok: false; reason: 'unknown' | 'consumed' | 'expired' }
  > {
    const manager = sharedContext.transactionManager as unknown as SqlManager
    const hash = hashToken(input.token)

    const claimed = await manager.execute(
      `
      UPDATE "recovery_link"
      SET "consumed_at" = ?::timestamptz, "updated_at" = now()
      WHERE "token_hash" = ?
        AND "deleted_at" IS NULL
        AND "consumed_at" IS NULL
        AND "expires_at" > ?::timestamptz
      RETURNING "order_id", "cart_id";
      `,
      [input.now, hash, input.now],
    )

    const row = claimed[0]
    if (row !== undefined) {
      return { ok: true, order_id: String(row['order_id']), cart_id: String(row['cart_id']) }
    }

    // It did not claim. Distinguish the three reasons, because each needs
    // different words in front of the customer.
    const [found] = await manager.execute(
      `SELECT "consumed_at", "expires_at" FROM "recovery_link"
       WHERE "token_hash" = ? AND "deleted_at" IS NULL;`,
      [hash],
    )

    if (found === undefined) return { ok: false, reason: 'unknown' }
    if (found['consumed_at'] !== null) return { ok: false, reason: 'consumed' }
    return { ok: false, reason: 'expired' }
  }

  /**
   * Note that a recovery message went out, for §23.2's frequency cap.
   *
   * An increment rather than a set, and conditional on the link still being live:
   * a cap counted from a stale read is not a cap, and there is no reason to record
   * a send against a link that has already been consumed.
   */
  @InjectTransactionManager()
  async recordRecoverySend(
    input: { linkId: string; sentAt: Date },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as SqlManager

    await manager.execute(
      `UPDATE "recovery_link"
       SET "attempts_sent" = "attempts_sent" + 1,
           "last_sent_at"  = ?::timestamptz,
           "updated_at"    = now()
       WHERE "id" = ? AND "deleted_at" IS NULL AND "consumed_at" IS NULL;`,
      [input.sentAt, input.linkId],
    )
  }

  /* ====================================================================== *
   * PAYMENT ATTEMPTS
   * ====================================================================== */

  /**
   * Resolve a signed webhook's `razorpay_order_id` to one of our orders.
   *
   * The unique partial index on that column is what lets this return at most one
   * row, and the webhook handler depends on it: a `payment.captured` that
   * ambiguously matched two attempts would have to guess which order to pay for.
   *
   * Returns `null` for an unknown Razorpay order rather than throwing. That case
   * is real and is not an error — it is a webhook for a session created by another
   * environment sharing the same Razorpay account (a staging test firing at
   * production, which §17.1's sandbox rule exists to prevent and which happens
   * anyway). The handler answers 200 and does nothing, because retrying it forever
   * would not make the order appear.
   */
  async attemptByRazorpayOrder(razorpayOrderId: string): Promise<{
    id: string
    order_id: string
    expected_amount_minor: number
    status: string
  } | null> {
    const [attempt] = await this.listPaymentAttempts({ razorpay_order_id: razorpayOrderId })

    if (attempt === undefined) return null

    return {
      id: attempt.id,
      order_id: attempt.order_id,
      expected_amount_minor: Number(attempt.expected_amount_minor),
      status: String(attempt.status),
    }
  }

  /**
   * Move an attempt to a terminal status, once.
   *
   * `WHERE status = 'initiated' OR status = 'authorized'` is a compare-and-swap,
   * and it is here for the same reason the lifecycle service has one: the
   * idempotency key stops the *same* request being applied twice, and this stops
   * two *different* requests racing on one row. A `payment.failed` arriving after a
   * `payment.captured` — which Razorpay will do, in that order, for a retried
   * payment — must not un-capture a settled attempt.
   *
   * Returns whether it moved, so the caller can tell "recorded" from "already
   * terminal" and skip the downstream effect rather than emitting it twice.
   */
  @InjectTransactionManager()
  async settleAttempt(
    input: {
      attemptId: string
      status: 'authorized' | 'captured' | 'failed' | 'abandoned'
      razorpayPaymentId: string | null
      failureReason: string | null
      at: Date
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as unknown as SqlManager

    const moved = await manager.execute(
      `
      UPDATE "payment_attempt" SET
        "status"              = ?,
        "razorpay_payment_id" = COALESCE(?, "razorpay_payment_id"),
        "failure_reason"      = ?,
        "captured_at"         = CASE WHEN ? = 'captured' THEN ?::timestamptz ELSE "captured_at" END,
        "updated_at"          = now()
      WHERE "id" = ?
        AND "deleted_at" IS NULL
        AND "status" IN ('initiated', 'authorized')
      RETURNING "id";
      `,
      [
        input.status,
        input.razorpayPaymentId,
        input.failureReason,
        input.status,
        input.at,
        input.attemptId,
      ],
    )

    return moved.length > 0
  }

  /**
   * Attempts still `initiated` past a cut-off — the TTL sweeper's input.
   *
   * Returns the attempt and its order so the sweeper can release the reservation
   * and move the order in one pass. Ordered oldest-first and bounded, so a backlog
   * drains deterministically rather than a large sweep timing out and retrying the
   * same head of the queue forever.
   */
  async staleAttempts(input: { olderThan: Date; limit: number }): Promise<
    { id: string; order_id: string }[]
  > {
    const attempts = await this.listPaymentAttempts(
      { status: 'initiated', created_at: { $lt: input.olderThan } },
      { order: { created_at: 'ASC' }, take: input.limit },
    )

    return attempts.map((attempt) => ({ id: attempt.id, order_id: attempt.order_id }))
  }
}

/**
 * `sha256(token)`, lowercase hex.
 *
 * Module-private and used by both the mint and the claim, so the two cannot
 * disagree about the encoding — which would produce a token that verifies against
 * nothing and a recovery flow that is broken for every customer while looking
 * completely healthy in the logs.
 */
function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export default PaymentsModuleService
