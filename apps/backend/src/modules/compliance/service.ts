import { randomUUID } from "node:crypto"

import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  MedusaError,
} from "@medusajs/framework/utils"

import { AuditLog } from "./models/audit-log"
import { IdempotencyKey } from "./models/idempotency-key"
import { Outbox } from "./models/outbox"
import { StockLedger } from "./models/stock-ledger"

/** A stored response, replayed verbatim on a duplicate request. */
export type ResponseEnvelope = {
  status: number
  body: Record<string, unknown>
}

/**
 * What `beginIdempotent` decided.
 *
 * - `claimed`   — first time seen (or reclaimed from an abandoned attempt). Proceed.
 * - `replay`    — already completed. Return `response` and do no work.
 * - `in_flight` — an identical request is running right now. Refuse; do not queue.
 */
export type IdempotencyOutcome =
  | { outcome: "claimed" }
  | { outcome: "replay"; response: ResponseEnvelope }
  | { outcome: "in_flight" }

/**
 * The six actors of §21.5/§30.1, mirroring `models/audit-log.ts`'s enum exactly.
 * Declared rather than inferred so a caller building an audit row gets the error
 * at its own call site rather than inside a generated method's overload list.
 */
export type AuditActorRole =
  | "owner"
  | "manager"
  | "staff"
  | "production"
  | "customer"
  | "system"

/** One audit row, as the transition endpoint builds it. */
export type AuditEntry = {
  actor_id: string | null
  actor_role: AuditActorRole
  action: string
  entity_type: string
  entity_id: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  ip: string | null
  occurred_at: Date
  reason?: string
}

/** One queued effect. `available_at` defaults to `occurred_at` when omitted. */
export type OutboxEntry = {
  topic: string
  payload: Record<string, unknown>
  available_at: Date
}

/** A row the dispatcher has claimed and is now responsible for. */
export type ClaimedOutboxRow = {
  id: string
  topic: string
  payload: Record<string, unknown>
  attempts: number
}

/**
 * The compliance module's public surface (§4.2: `index.ts` is the only way in;
 * nothing outside this folder imports a model or a repository directly).
 *
 * `MedusaService` generates create/list/retrieve/update/delete for every model
 * it is given. For these two tables, update and delete must not exist — so they
 * are overridden below to throw rather than left available and merely
 * discouraged.
 *
 * That is deliberately redundant with the database triggers in ../migrations.
 * The trigger is the guarantee; this is the error message. A developer who
 * calls `updateAuditLogs` should learn why it is wrong at the call site, with a
 * sentence explaining the rule, rather than from a Postgres exception surfacing
 * three layers away at runtime.
 */
class ComplianceModuleService extends MedusaService({
  AuditLog,
  IdempotencyKey,
  Outbox,
  StockLedger,
}) {
  /* ====================================================================== *
   * IDEMPOTENCY — §43.4, open question OQ14
   * ====================================================================== */

  /**
   * Claim `(scope, key)` for this request, or report what already happened.
   *
   * The `INSERT … ON CONFLICT DO NOTHING` is the whole mechanism. It is one
   * statement, so two concurrent requests carrying the same key cannot both
   * observe "not present" and both proceed — Postgres serialises them on the
   * unique index and exactly one gets a row back. A check-then-insert written
   * as two statements would have precisely the race it was added to close.
   *
   * `reclaimAfterSeconds` exists because in-flight is encoded as a null
   * response, so a request that dies between claiming and completing would
   * otherwise block its own retry permanently — the caller would be told
   * "already in progress" forever by a process that no longer exists. A claim
   * older than the window is treated as abandoned and taken over.
   *
   * That window is a genuine trade and worth stating: too short and a slow but
   * living request gets duplicated; too long and a crashed one blocks retries.
   * The caller picks it, and for the transition endpoint it is set well above
   * that endpoint's worst realistic duration.
   */
  @InjectTransactionManager()
  async beginIdempotent(
    input: { scope: string; key: string; now: Date; reclaimAfterSeconds: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<IdempotencyOutcome> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const inserted = await manager.execute(
      `
      INSERT INTO "idempotency_key" ("id", "scope", "key", "original_response", "claimed_at", "created_at", "updated_at")
      VALUES (?, ?, ?, NULL, ?::timestamptz, now(), now())
      ON CONFLICT DO NOTHING
      RETURNING "id";
      `,
      // A random id, not one derived from (scope, key). The unique index the
      // generator produces is PARTIAL — `WHERE deleted_at IS NULL` — so a
      // soft-deleted key stops being governed by it. A derived primary key would
      // still collide with that dead row and wedge the key forever; a random one
      // lets a purged or superseded key be claimed cleanly. Uniqueness is the
      // index's job here, not the id's.
      [`idem_${randomUUID()}`, input.scope, input.key, input.now]
    )

    if (inserted.length > 0) {
      return { outcome: "claimed" }
    }

    // The key exists. Completed, or someone else's live attempt, or a corpse.
    const [existing] = await manager.execute(
      `SELECT "original_response", "claimed_at" FROM "idempotency_key"
       WHERE "scope" = ? AND "key" = ? AND "deleted_at" IS NULL;`,
      [input.scope, input.key]
    )

    if (existing === undefined) {
      // Raced with a soft delete or a retention purge. Treat as unclaimed
      // rather than inventing a state — the next attempt will insert cleanly.
      return { outcome: "in_flight" }
    }

    if (existing["original_response"] !== null && existing["original_response"] !== undefined) {
      return {
        outcome: "replay",
        response: existing["original_response"] as ResponseEnvelope,
      }
    }

    // Null response: in flight. Reclaim it only if the claim is stale, and do
    // that as a conditional UPDATE so two would-be reclaimers cannot both win.
    const reclaimed = await manager.execute(
      `
      UPDATE "idempotency_key" SET "claimed_at" = ?::timestamptz, "updated_at" = now()
      WHERE "scope" = ? AND "key" = ?
        AND "original_response" IS NULL
        AND "claimed_at" < ?::timestamptz - make_interval(secs => ?)
      RETURNING "id";
      `,
      [input.now, input.scope, input.key, input.now, input.reclaimAfterSeconds]
    )

    return reclaimed.length > 0 ? { outcome: "claimed" } : { outcome: "in_flight" }
  }

  /**
   * Record what this request answered, so a retry replays it rather than
   * re-running the work.
   *
   * Called for refusals as well as successes. A refused transition is a
   * completed request: retrying it would re-refuse it, which is harmless but
   * wastes the evidence of when the caller was first told no.
   */
  @InjectTransactionManager()
  async completeIdempotent(
    input: { scope: string; key: string; response: ResponseEnvelope },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    await manager.execute(
      `UPDATE "idempotency_key"
       SET "original_response" = ?::jsonb, "updated_at" = now()
       WHERE "scope" = ? AND "key" = ? AND "original_response" IS NULL;`,
      [JSON.stringify(input.response), input.scope, input.key]
    )
  }

  /**
   * Release a claim without recording a response.
   *
   * For the case where the work failed in a way that should be *retryable* — an
   * unexpected exception, not a refusal. Leaving the claim in place would make
   * the caller wait out the reclaim window before it could try again, and a
   * 500 that cannot be retried for five minutes is worse than the 500.
   */
  @InjectTransactionManager()
  async abandonIdempotent(
    input: { scope: string; key: string },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    await manager.execute(
      `DELETE FROM "idempotency_key"
       WHERE "scope" = ? AND "key" = ? AND "original_response" IS NULL;`,
      [input.scope, input.key]
    )
  }

  /* ====================================================================== *
   * THE OUTBOX — improvement I4, open question OQ11
   * ====================================================================== */

  /**
   * Write the audit row and the effects it owes **in one transaction**.
   *
   * This method is the reason the outbox lives in this module rather than its
   * own. `@InjectTransactionManager` opens a transaction on this module's
   * entity manager and threads it through `sharedContext`; both generated
   * `create*` calls below join it. Either both rows land or neither does.
   *
   * That matters because the two rows are halves of one fact. An audit row
   * saying `order_transitioned … effects: ['refund_payment']` with no
   * corresponding outbox row is a lie the system will never detect on its own —
   * it reads as a completed refund forever. The failure this prevents is not a
   * crashed request; it is a *silent* one.
   *
   * **What this does NOT cover:** the `order_lifecycle` row itself, which lives
   * in a different module and therefore on a different entity manager, so it
   * cannot join this transaction through the module boundary §4.2 draws. The
   * transition endpoint handles that by ordering the writes so the surviving
   * failure mode is the safe one — see the comment at its write site.
   */
  @InjectTransactionManager()
  async recordTransition(
    input: { audit: AuditEntry; effects: OutboxEntry[] },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await this.createAuditLogs(input.audit, sharedContext)

    if (input.effects.length > 0) {
      await this.createOutboxes(
        input.effects.map((effect) => ({
          topic: effect.topic,
          payload: effect.payload,
          available_at: effect.available_at,
          status: "pending" as const,
          attempts: 0,
        })),
        sharedContext
      )
    }
  }

  /**
   * Claim up to `limit` due rows for this dispatcher run.
   *
   * `FOR UPDATE SKIP LOCKED` is the load-bearing clause and the reason this is
   * raw SQL rather than a `listOutboxes` followed by an `updateOutboxes`. Two
   * dispatchers running at once — which is the normal state of affairs the
   * moment there is more than one process, and §31.4's load test guarantees
   * there will be — would otherwise both read the same pending row and both
   * send the refund. `SKIP LOCKED` makes the second one step over it silently
   * instead of blocking or duplicating.
   *
   * The claim increments `attempts` and pushes `available_at` forward *before*
   * the handler runs, so a dispatcher that dies mid-handler leaves a row that
   * comes back on its own rather than one stuck `pending` and permanently
   * invisible. The cost is that a crash counts as an attempt, which is the
   * right direction to be wrong in: it bounds the blast radius of a handler
   * that crashes the process every time it runs.
   *
   * `topics` restricts the claim to effects that actually have a handler. A row
   * whose effect is not implemented yet is therefore never claimed at all — it
   * keeps `attempts: 0`, never backs off, and never drifts toward the
   * dead-letter threshold for the crime of being ahead of its sprint. It simply
   * waits, and `countPendingOutboxByTopic` is what makes it visible while it
   * waits. That is the OQ11 guarantee in one clause: an unperformed effect is
   * *recorded and pending*, never dropped and never silently "handled".
   */
  @InjectTransactionManager()
  async claimDueOutbox(
    input: { limit: number; now: Date; backoffSeconds: number; topics: string[] },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ClaimedOutboxRow[]> {
    if (input.topics.length === 0) {
      return []
    }

    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `
      UPDATE "outbox" SET
        "attempts"     = "outbox"."attempts" + 1,
        "available_at" = ?::timestamptz + make_interval(secs => ?),
        "updated_at"   = now()
      FROM (
        SELECT "id" FROM "outbox"
        WHERE "status" = 'pending'
          AND "deleted_at" IS NULL
          AND "available_at" <= ?::timestamptz
          AND "topic" = ANY(?)
        ORDER BY "available_at" ASC
        LIMIT ?
        FOR UPDATE SKIP LOCKED
      ) AS due
      WHERE "outbox"."id" = due."id"
      RETURNING "outbox"."id", "outbox"."topic", "outbox"."payload", "outbox"."attempts";
      `,
      [input.now, input.backoffSeconds, input.now, input.topics, input.limit]
    )

    return rows.map((row) => ({
      id: String(row["id"]),
      topic: String(row["topic"]),
      payload: (row["payload"] ?? {}) as Record<string, unknown>,
      attempts: Number(row["attempts"]),
    }))
  }

  /**
   * Count `pending` rows grouped by topic, for the dispatcher's visibility line.
   *
   * Exists so that "nine refunds are queued and nothing is draining them" is a
   * fact somebody can see, rather than a discovery made when a customer calls.
   */
  @InjectTransactionManager()
  async countPendingOutboxByTopic(
    _input: Record<string, never> = {},
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Record<string, number>> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `SELECT "topic", count(*) AS "n" FROM "outbox"
       WHERE "status" = 'pending' AND "deleted_at" IS NULL
       GROUP BY "topic" ORDER BY "n" DESC;`
    )

    return Object.fromEntries(rows.map((row) => [String(row["topic"]), Number(row["n"])]))
  }

  /* ====================================================================== *
   * APPEND-ONLY REFUSALS
   * ====================================================================== */

  private static refuse(entity: string, correction: string): never {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${entity} is append-only. ${correction} ` +
        `The database enforces this with a trigger, so this call would fail there too.`
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateAuditLogs(): Promise<never> {
    return ComplianceModuleService.refuse(
      "audit_log",
      "History is evidence (§27.2, §43.3); a record that can be edited is not evidence. " +
        "If a previous entry was wrong, append a new one describing the correction."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteAuditLogs(): Promise<never> {
    return ComplianceModuleService.refuse(
      "audit_log",
      "The audit log is excluded from retention purging by design (§19) — the log " +
        "pipeline may drop application logs, never this."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateStockLedgers(): Promise<never> {
    return ComplianceModuleService.refuse(
      "stock_ledger",
      "Correct a stock movement by appending a compensating entry with an explicit " +
        "reason, so the mistake and its correction are both visible to reconciliation."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteStockLedgers(): Promise<never> {
    return ComplianceModuleService.refuse(
      "stock_ledger",
      "Deleting a movement silently changes every balance computed after it."
    )
  }
}

export default ComplianceModuleService
