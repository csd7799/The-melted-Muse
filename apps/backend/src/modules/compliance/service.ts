import { randomUUID } from "node:crypto"

import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  MedusaError,
} from "@medusajs/framework/utils"

import { AuditLog } from "./models/audit-log"
import { ConsentRecord } from "./models/consent-record"
import { IdempotencyKey } from "./models/idempotency-key"
import { Invoice } from "./models/invoice"
import { InvoiceSequence } from "./models/invoice-sequence"
import { NotificationLog } from "./models/notification-log"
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
 * it is given. On the three append-only tables — `audit_log`, `stock_ledger` and
 * `invoice` — update and delete must not exist, so they are overridden below to
 * throw rather than left available and merely discouraged. (`outbox` and
 * `invoice_sequence` are deliberately not on that list: a dispatcher must move a
 * row from `pending` to `dispatched`, and the sequence's whole mechanism is an
 * incrementing `UPDATE` under a row lock.)
 *
 * That is deliberately redundant with the database triggers in ../migrations.
 * The trigger is the guarantee; this is the error message. A developer who
 * calls `updateAuditLogs` should learn why it is wrong at the call site, with a
 * sentence explaining the rule, rather than from a Postgres exception surfacing
 * three layers away at runtime.
 */
class ComplianceModuleService extends MedusaService({
  AuditLog,
  ConsentRecord,
  IdempotencyKey,
  Invoice,
  InvoiceSequence,
  NotificationLog,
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
   * THE GAPLESS DOCUMENT SEQUENCE — gap G7, risk R11, §30.4
   * ====================================================================== */

  /**
   * Allocate the next ordinal in a (series, financial year), under a row lock.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * THIS METHOD IS THE WHOLE OF G7. THE PURE PACKAGE CANNOT DO IT.
   *
   * `@tmm/tax-invoice` owns the format, the financial-year boundary and the
   * reconciliation check. It cannot own *gaplessness*, because gaplessness is
   * not a property of a function — it is a property of a lock. This is the lock.
   *
   * Two statements, in this order, and the order is load-bearing:
   *
   *   1. `INSERT … ON CONFLICT DO NOTHING` opens the financial year. It exists
   *      because you cannot `FOR UPDATE` a row that is not there — the first
   *      allocation of a new year would otherwise have nothing to lock, and two
   *      concurrent first allocations would both insert `last_ordinal = 1`. The
   *      `ON CONFLICT` makes the loser of that race a no-op rather than an error.
   *
   *   2. `UPDATE … RETURNING` increments and reads in one statement. Postgres
   *      takes a row lock for the duration of an `UPDATE`, so a second
   *      transaction touching the same row **blocks** here rather than reading a
   *      stale value. It resumes when the first commits, sees 47, and returns 48.
   *
   * Written as an UPDATE rather than the textbook `SELECT … FOR UPDATE` then
   * `UPDATE` because the two-statement form is where this gets subtly wrong: a
   * reader who drops the `FOR UPDATE` — or an ORM that helpfully doesn't emit it
   * — produces code that looks identical, passes every test that is not
   * concurrent, and issues duplicate invoice numbers under load. One statement
   * has nowhere to put that mistake.
   *
   * WHY THE CALLER'S TRANSACTION MATTERS MORE THAN THIS METHOD
   *
   * `@InjectTransactionManager` means this joins whatever transaction the caller
   * opened. **That is the point, and it is what a Postgres `SEQUENCE` could not
   * give us:** if the caller's transaction rolls back — the payment did not
   * capture, an exception downstream — the increment rolls back with it and the
   * ordinal is reissued to the next document. `nextval` does not roll back, so a
   * sequence would leave a consumed-but-unissued number, which is a gap produced
   * by the mechanism chosen to prevent gaps.
   *
   * The corollary is a rule for callers: **allocate inside the same transaction
   * that writes the `invoice` row.** Allocating first and inserting later is how
   * the guarantee is lost.
   * ─────────────────────────────────────────────────────────────────────────
   *
   * @see packages/tax-invoice/src/sequence.ts — `nextOrdinal`, and the note on
   *      why it is a named function rather than `+ 1` at a call site
   */
  @InjectTransactionManager()
  async allocateDocumentNumber(
    input: { series: string; financialYear: string },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    // Step 1. Open the year if nobody has. A random id for the same reason
    // `beginIdempotent` uses one: the generated unique index is partial
    // (`WHERE deleted_at IS NULL`), so a derived primary key would collide with a
    // soft-deleted row and wedge the series permanently.
    await manager.execute(
      `
      INSERT INTO "invoice_sequence"
        ("id", "series", "financial_year", "last_ordinal", "created_at", "updated_at")
      VALUES (?, ?, ?, 0, now(), now())
      ON CONFLICT DO NOTHING;
      `,
      [`invseq_${randomUUID()}`, input.series, input.financialYear]
    )

    // Step 2. Increment under the lock the UPDATE itself takes.
    const rows = await manager.execute(
      `
      UPDATE "invoice_sequence"
      SET "last_ordinal" = "last_ordinal" + 1, "updated_at" = now()
      WHERE "series" = ? AND "financial_year" = ? AND "deleted_at" IS NULL
      RETURNING "last_ordinal";
      `,
      [input.series, input.financialYear]
    )

    const ordinal = rows[0]?.["last_ordinal"]

    if (ordinal === undefined) {
      // The row was inserted a statement ago, so its absence means it was
      // soft-deleted between the two — by a retention job, or by hand. Refusing
      // is the only safe answer: continuing would mean issuing a number from a
      // counter nobody is holding, which is exactly the duplicate this method
      // exists to prevent.
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Could not allocate a ${input.series} number for ${input.financialYear}: the sequence row ` +
          `was inserted and then not found. Something soft-deleted \`invoice_sequence\`. Do not ` +
          `retry blindly — an invoice series with two live counters issues duplicate numbers, ` +
          `which is the same statutory violation as a gap (G7).`
      )
    }

    return Number(ordinal)
  }

  /**
   * Every ordinal issued in one series and financial year, ascending.
   *
   * The read half of §11.3's daily reconciliation. The lock above is correct
   * every time and still has to be *demonstrated* to have been — risk **R11**
   * asks for "gapless allocator; reconciliation job", and this feeds
   * `findSequenceBreaks`, which is the part a database cannot assert about
   * itself.
   *
   * Deliberately returns the whole year rather than a page. A gap is found by
   * looking at neighbours, and a paginated scan finds a false gap at every page
   * boundary. One financial year of a business doing tens of orders a day is a
   * few thousand integers.
   */
  @InjectTransactionManager()
  async listIssuedOrdinals(
    input: { series: string; financialYear: string },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number[]> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `SELECT "ordinal" FROM "invoice"
       WHERE "series" = ? AND "financial_year" = ? AND "deleted_at" IS NULL
       ORDER BY "ordinal" ASC;`,
      [input.series, input.financialYear]
    )

    return rows.map((row) => Number(row["ordinal"]))
  }

  /**
   * Issue the tax invoice for a paid order — allocation and document in **one
   * transaction**.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * THIS METHOD IS WHY `allocateDocumentNumber` IS NOT PUBLIC-FACING
   *
   * The allocator's own comment states the rule it cannot enforce: *"allocate
   * inside the same transaction that writes the `invoice` row."* Allocating in one
   * request and inserting in another leaves an ordinal consumed by a document that
   * was never issued — a gap, in the one series where a gap is a statutory problem.
   *
   * `@InjectTransactionManager` is what makes the rule hold. Both statements join
   * one transaction, so either the number is allocated **and** the document exists,
   * or neither happened and the next order takes that number cleanly.
   * ───────────────────────────────────────────────────────────────────────────
   *
   * IDEMPOTENT BY THE UNIQUE INDEX, NOT BY A CHECK
   *
   * A re-delivered `payment.captured` must not issue a second invoice for one
   * order. The obvious guard — "select, and return early if one exists" — is a
   * check-then-act with exactly the race it was written to close: two deliveries
   * both see none and both insert.
   *
   * So the existing document is looked up first as a **fast path**, and the
   * guarantee underneath it is `IDX_invoice_series_fy_ordinal_unique` plus the
   * transaction: a genuine race has one winner and the loser's transaction aborts
   * on the constraint. The caller sees a thrown error, retries, and takes the fast
   * path. That is the correct shape — the database decides, and the application
   * merely avoids the common case.
   */
  @InjectTransactionManager()
  async issueInvoice(
    input: {
      orderId: string
      series: string
      financialYear: string
      issuedOn: Date
      placeOfSupply: string
      supplyType: "intra_state" | "inter_state"
      lines: unknown
      hsnSummary: unknown
      taxableMinor: number
      cgstMinor: number
      sgstMinor: number
      igstMinor: number
      taxMinor: number
      totalMinor: number
      hideInvoice: boolean
      creditNoteOf: string | null
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ id: string; number: string; ordinal: number; replayed: boolean }> {
    // Fast path. Not the guarantee — see the header.
    const existing = await this.listInvoices(
      { order_id: input.orderId, series: input.series },
      {},
      sharedContext
    )

    const already = existing[0]
    if (already !== undefined) {
      return {
        id: already.id,
        number: String(already.number),
        ordinal: Number(already.ordinal),
        replayed: true,
      }
    }

    const ordinal = await this.allocateDocumentNumber(
      { series: input.series, financialYear: input.financialYear },
      sharedContext
    )

    /**
     * The number is composed here rather than by the caller, because the ordinal is
     * only known **inside this transaction** — a caller could not have supplied it.
     *
     * `formatDocumentNumber` from `@tmm/tax-invoice` is the canonical renderer and
     * this is the one other place the format appears, which is a duplication worth
     * naming. Two guards stop them drifting: that package's own test pins
     * `INV/2627/000047`, and `CK_invoice_number_length` in the migration enforces
     * Rule 46's sixteen-character cap on whatever either of them produces.
     */
    const shortYear = `${input.financialYear.slice(2, 4)}${input.financialYear.slice(5, 7)}`
    const number = `${input.series}/${shortYear}/${String(ordinal).padStart(6, "0")}`

    const [created] = await this.createInvoices(
      [
        {
          number,
          series: input.series,
          financial_year: input.financialYear,
          ordinal,
          order_id: input.orderId,
          place_of_supply: input.placeOfSupply,
          supply_type: input.supplyType,
          issued_on: input.issuedOn,
          /**
           * The jsonb boundary. `model.json()` is typed as an object, and what is
           * stored here is an **array** of lines and an array of HSN rows — which
           * Postgres `jsonb` holds perfectly well and the generated type does not
           * describe.
           *
           * Cast rather than reshaped: wrapping them in `{ items: [...] }` to satisfy
           * a type would change what a filed document looks like on disk, and the
           * stored shape is the thing a reader and a GSTR export depend on.
           */
          lines: input.lines as Record<string, unknown>,
          hsn_summary: input.hsnSummary as Record<string, unknown>,
          taxable_minor: input.taxableMinor,
          cgst_minor: input.cgstMinor,
          sgst_minor: input.sgstMinor,
          igst_minor: input.igstMinor,
          tax_minor: input.taxMinor,
          total_minor: input.totalMinor,
          hide_invoice: input.hideInvoice,
          credit_note_of: input.creditNoteOf,
          // Null until a worker renders it. The row is what carries the statutory
          // deadline; the PDF is a rendering of a row that already exists, so a
          // renderer being down must never stop an invoice being *numbered*.
          pdf_key: null,
        },
      ],
      sharedContext
    )

    if (created === undefined) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Allocated ${number} but no invoice row was created. The transaction will roll back, so ` +
          `the ordinal is released rather than consumed — retry is safe.`
      )
    }

    return { id: created.id, number, ordinal, replayed: false }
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

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateConsentRecords(): Promise<never> {
    return ComplianceModuleService.refuse(
      "consent_record",
      "§30.3 needs an audit trail rather than a boolean, and an editable trail is not one. " +
        "A withdrawal is a NEW row with `granted: false` — `recordConsentChange` in " +
        "@tmm/messaging builds it. Overwriting the grant would destroy the only answer to " +
        "“was this customer opted in on the day we mailed them”."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteConsentRecords(): Promise<never> {
    return ComplianceModuleService.refuse(
      "consent_record",
      "Deleting a consent removes the evidence that it was given or withdrawn. The §30.3 " +
        "retention job erases a customer's history as one deliberate act with a recorded run; " +
        "it is not the same operation as a stray delete from application code."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateInvoices(): Promise<never> {
    return ComplianceModuleService.refuse(
      "invoice",
      "An issued tax document may not be edited (§30.4). Correct it by issuing a credit " +
        "note against it and a fresh invoice — that is what the statute expects and it is " +
        "what leaves the paper trail an assessment needs. `pdf_key` is the only column " +
        "that arrives late, and the renderer writes the row after the PDF exists rather " +
        "than editing one that already does."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteInvoices(): Promise<never> {
    return ComplianceModuleService.refuse(
      "invoice",
      "Deleting an invoice puts a gap in a statutory series, which to an assessing officer " +
        "is an invoice issued and then suppressed — with the burden of proving otherwise on " +
        "us (G7). Cancel a supply with a credit note instead."
    )
  }
}

export default ComplianceModuleService
