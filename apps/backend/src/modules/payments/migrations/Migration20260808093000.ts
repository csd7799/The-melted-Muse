import { Migration } from '@medusajs/framework/mikro-orm/migrations';

/**
 * E7's three payment tables, and the constraints that keep them honest.
 *
 * Created by hand for the reason stated at length in the compliance module's
 * `Migration20260808090000.ts`: `medusa db:generate` needs a running database and
 * a developer at a terminal, and the checkout path cannot deploy without these.
 * `IF NOT EXISTS` throughout, so the generator's own migration finds them present
 * and proposes nothing when it is next run.
 *
 * @see apps/backend/src/modules/payments/models/ — the three models this mirrors
 * @see packages/checkout — the COD, TTL and recovery rules these tables feed
 */
export class Migration20260808093000 extends Migration {

  override async up(): Promise<void> {
    /* ── cod_risk_rule — §5.4, §20.1 ────────────────────────────────────────── */

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "cod_risk_rule" (
        "id"            text        NOT NULL,
        "subject_type"  text        NOT NULL,
        "subject_value" text        NOT NULL,
        "reason"        text        NOT NULL,
        "rto_count"     integer     NOT NULL DEFAULT 0,
        "expires_at"    timestamptz NULL,
        "created_by"    text        NULL,
        "created_at"    timestamptz NOT NULL DEFAULT now(),
        "updated_at"    timestamptz NOT NULL DEFAULT now(),
        "deleted_at"    timestamptz NULL,
        CONSTRAINT "PK_cod_risk_rule" PRIMARY KEY ("id")
      );
    `);

    /**
     * One row per subject. Two rows are two answers with nothing to say which
     * wins, and the admin's "block this pincode" must be idempotent when clicked
     * twice.
     *
     * This index is also the conflict target of `recordRtoOutcome`'s
     * `ON CONFLICT … DO UPDATE`. Without it that statement raises
     * `there is no unique or exclusion constraint matching the ON CONFLICT
     * specification` — so the RTO counter fails closed rather than silently
     * double-counting, but it fails.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cod_risk_rule_subject_unique"
      ON "cod_risk_rule" ("subject_type", "subject_value")
      WHERE "deleted_at" IS NULL;
    `);

    /** The review queue: what is blocked, worst first. */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_cod_risk_rule_rto_count"
      ON "cod_risk_rule" ("rto_count" DESC)
      WHERE "deleted_at" IS NULL;
    `);

    this.addSql(`ALTER TABLE "cod_risk_rule" DROP CONSTRAINT IF EXISTS "CK_cod_risk_rule_subject_type";`);
    this.addSql(`
      ALTER TABLE "cod_risk_rule" ADD CONSTRAINT "CK_cod_risk_rule_subject_type"
      CHECK ("subject_type" IN ('pincode', 'customer'));
    `);

    /**
     * A blocklist entry must say why. Not decoration: a list of unexplained
     * entries is one nobody dares prune, so it only ever grows and eventually
     * refuses COD to a city. See the model.
     */
    this.addSql(`ALTER TABLE "cod_risk_rule" DROP CONSTRAINT IF EXISTS "CK_cod_risk_rule_reason_present";`);
    this.addSql(`
      ALTER TABLE "cod_risk_rule" ADD CONSTRAINT "CK_cod_risk_rule_reason_present"
      CHECK (btrim("reason") <> '');
    `);

    this.addSql(`ALTER TABLE "cod_risk_rule" DROP CONSTRAINT IF EXISTS "CK_cod_risk_rule_rto_count";`);
    this.addSql(`
      ALTER TABLE "cod_risk_rule" ADD CONSTRAINT "CK_cod_risk_rule_rto_count"
      CHECK ("rto_count" >= 0);
    `);

    /**
     * A `pincode` subject is six digits, first non-zero — the same shape
     * `pincode_serviceability` enforces in the delivery module. A `customer`
     * subject is a hash and is not constrained here beyond being non-empty:
     * constraining it to 64 hex characters would tie this table to SHA-256
     * specifically, and the hash function is an implementation detail of
     * `service.ts` rather than a schema decision.
     *
     * The failure this catches is a pincode typed as `56001` — five digits, which
     * matches no delivery area and therefore blocks nothing while appearing on
     * the blocklist as though it does.
     */
    this.addSql(`ALTER TABLE "cod_risk_rule" DROP CONSTRAINT IF EXISTS "CK_cod_risk_rule_subject_shape";`);
    this.addSql(`
      ALTER TABLE "cod_risk_rule" ADD CONSTRAINT "CK_cod_risk_rule_subject_shape"
      CHECK (
        CASE "subject_type"
          WHEN 'pincode'  THEN "subject_value" ~ '^[1-9][0-9]{5}$'
          WHEN 'customer' THEN btrim("subject_value") <> ''
          ELSE false
        END
      );
    `);

    /* ── payment_attempt ────────────────────────────────────────────────────── */

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "payment_attempt" (
        "id"                    text        NOT NULL,
        "order_id"              text        NOT NULL,
        "razorpay_order_id"     text        NULL,
        "razorpay_payment_id"   text        NULL,
        "method"                text        NOT NULL,
        "expected_amount_minor" bigint      NOT NULL,
        "status"                text        NOT NULL DEFAULT 'initiated',
        "advance_amount_minor"  bigint      NOT NULL DEFAULT 0,
        "failure_reason"        text        NULL,
        "captured_at"           timestamptz NULL,
        "created_at"            timestamptz NOT NULL DEFAULT now(),
        "updated_at"            timestamptz NOT NULL DEFAULT now(),
        "deleted_at"            timestamptz NULL,
        CONSTRAINT "PK_payment_attempt" PRIMARY KEY ("id")
      );
    `);

    /**
     * THE WEBHOOK'S LOOKUP, AND THE REASON IT IS UNIQUE.
     *
     * A signed `payment.captured` arrives carrying a Razorpay order id and nothing
     * else we recognise. Uniqueness is what lets the handler treat the result as
     * "the" order rather than guessing between two — and a handler that has to
     * guess which order to mark paid is a handler that will eventually pay for the
     * wrong one.
     *
     * Partial on the column being present, because a COD attempt opens no Razorpay
     * session and several nulls must not collide.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payment_attempt_razorpay_order_unique"
      ON "payment_attempt" ("razorpay_order_id")
      WHERE "deleted_at" IS NULL AND "razorpay_order_id" IS NOT NULL;
    `);

    /** "How did this order's payments go" — support, and §31.3's failure rate. */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_attempt_order"
      ON "payment_attempt" ("order_id")
      WHERE "deleted_at" IS NULL;
    `);

    /**
     * The TTL sweeper's query. Partial, so the index holds the in-flight set
     * rather than every payment the business has ever taken — which is the
     * difference between an index that stays small forever and one that grows with
     * revenue for no reader.
     */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_attempt_stale"
      ON "payment_attempt" ("created_at")
      WHERE "status" = 'initiated' AND "deleted_at" IS NULL;
    `);

    this.addSql(`ALTER TABLE "payment_attempt" DROP CONSTRAINT IF EXISTS "CK_payment_attempt_method";`);
    this.addSql(`
      ALTER TABLE "payment_attempt" ADD CONSTRAINT "CK_payment_attempt_method"
      CHECK ("method" IN ('upi', 'card', 'netbanking', 'wallet', 'emi', 'cod'));
    `);

    this.addSql(`ALTER TABLE "payment_attempt" DROP CONSTRAINT IF EXISTS "CK_payment_attempt_status";`);
    this.addSql(`
      ALTER TABLE "payment_attempt" ADD CONSTRAINT "CK_payment_attempt_status"
      CHECK ("status" IN ('initiated', 'authorized', 'captured', 'failed', 'abandoned'));
    `);

    /**
     * Money is a non-negative integer of paise (§43.4), and an advance can never
     * exceed what the order is worth — a customer paying an advance and then a
     * negative balance on delivery is arithmetic nobody can explain at the door.
     */
    this.addSql(`ALTER TABLE "payment_attempt" DROP CONSTRAINT IF EXISTS "CK_payment_attempt_amounts";`);
    this.addSql(`
      ALTER TABLE "payment_attempt" ADD CONSTRAINT "CK_payment_attempt_amounts"
      CHECK (
        "expected_amount_minor" >= 0
        AND "advance_amount_minor" >= 0
        AND "advance_amount_minor" <= "expected_amount_minor"
      );
    `);

    /**
     * A captured attempt carries the moment it captured, and nothing else does.
     *
     * Stated as a strict equivalence because both halves are real bugs: a capture
     * with no timestamp makes the settlement reconciliation (§11.3) unable to
     * place it in a day, and a timestamp on a failed attempt makes it look settled
     * to every report that filters on the column rather than on the status.
     */
    this.addSql(`ALTER TABLE "payment_attempt" DROP CONSTRAINT IF EXISTS "CK_payment_attempt_captured_at";`);
    this.addSql(`
      ALTER TABLE "payment_attempt" ADD CONSTRAINT "CK_payment_attempt_captured_at"
      CHECK (("status" = 'captured') = ("captured_at" IS NOT NULL));
    `);

    /**
     * §11.2, in the schema: **a prepaid attempt has a Razorpay order and a COD
     * attempt does not.**
     *
     * This is the constraint that stops the two paths quietly blurring. A COD
     * attempt that somehow acquired a Razorpay order id would be picked up by the
     * webhook handler and marked captured against money nobody sent; a prepaid
     * attempt without one can never be resolved by a webhook at all, so it would
     * sit `initiated` until the sweeper abandoned a payment the customer had
     * actually made.
     */
    this.addSql(`ALTER TABLE "payment_attempt" DROP CONSTRAINT IF EXISTS "CK_payment_attempt_cod_has_no_session";`);
    this.addSql(`
      ALTER TABLE "payment_attempt" ADD CONSTRAINT "CK_payment_attempt_cod_has_no_session"
      CHECK (("method" = 'cod') = ("razorpay_order_id" IS NULL));
    `);

    /* ── recovery_link — §18.2, §23.1 ───────────────────────────────────────── */

    this.addSql(`
      CREATE TABLE IF NOT EXISTS "recovery_link" (
        "id"            text        NOT NULL,
        "order_id"      text        NOT NULL,
        "cart_id"       text        NOT NULL,
        "token_hash"    text        NOT NULL,
        "purpose"       text        NOT NULL DEFAULT 'payment_recovery',
        "expires_at"    timestamptz NOT NULL,
        "consumed_at"   timestamptz NULL,
        "attempts_sent" integer     NOT NULL DEFAULT 0,
        "last_sent_at"  timestamptz NULL,
        "created_at"    timestamptz NOT NULL DEFAULT now(),
        "updated_at"    timestamptz NOT NULL DEFAULT now(),
        "deleted_at"    timestamptz NULL,
        CONSTRAINT "PK_recovery_link" PRIMARY KEY ("id")
      );
    `);

    /**
     * The verification read, and the un-reissuability guarantee: a token cannot be
     * minted twice, and a replay becomes a lookup that finds an already-consumed
     * row rather than a second live credential.
     */
    this.addSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_recovery_link_token_hash_unique"
      ON "recovery_link" ("token_hash")
      WHERE "deleted_at" IS NULL;
    `);

    /** "Does this order already have a live link?" — so a second failure reuses it. */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_recovery_link_order"
      ON "recovery_link" ("order_id")
      WHERE "deleted_at" IS NULL;
    `);

    /** The §30.3 retention purge: an expired bearer credential has no purpose left. */
    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_recovery_link_expiry"
      ON "recovery_link" ("expires_at")
      WHERE "deleted_at" IS NULL;
    `);

    this.addSql(`ALTER TABLE "recovery_link" DROP CONSTRAINT IF EXISTS "CK_recovery_link_purpose";`);
    this.addSql(`
      ALTER TABLE "recovery_link" ADD CONSTRAINT "CK_recovery_link_purpose"
      CHECK ("purpose" IN ('payment_recovery'));
    `);

    this.addSql(`ALTER TABLE "recovery_link" DROP CONSTRAINT IF EXISTS "CK_recovery_link_attempts";`);
    this.addSql(`
      ALTER TABLE "recovery_link" ADD CONSTRAINT "CK_recovery_link_attempts"
      CHECK ("attempts_sent" >= 0);
    `);

    /**
     * **The token is never stored, and this is the constraint that says so.**
     *
     * `token_hash` must be 64 lowercase hex characters — the shape of a SHA-256
     * digest and emphatically not the shape of the base64url token
     * `issueRecoveryToken` returns, which contains `-`, `_` and mixed case.
     *
     * So a future edit that stored the plaintext by mistake — the single worst
     * thing that could happen to this table, and an entirely plausible slip since
     * both values are strings sitting next to each other in the same function —
     * fails at the INSERT rather than shipping a database full of live
     * credentials. This is the whole reason to spend a CHECK on a format.
     */
    this.addSql(`ALTER TABLE "recovery_link" DROP CONSTRAINT IF EXISTS "CK_recovery_link_token_is_hashed";`);
    this.addSql(`
      ALTER TABLE "recovery_link" ADD CONSTRAINT "CK_recovery_link_token_is_hashed"
      CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS "recovery_link" CASCADE;`);
    this.addSql(`DROP TABLE IF EXISTS "payment_attempt" CASCADE;`);
    this.addSql(`DROP TABLE IF EXISTS "cod_risk_rule" CASCADE;`);
  }
}

export default Migration20260808093000;
