import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto'

import type { Context } from '@medusajs/framework/types'
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from '@medusajs/framework/utils'
import {
  MAX_PROOF_ROUNDS,
  PROOF_STATUSES,
  TOKEN_ENTROPY_BYTES,
  TOKEN_PURPOSES,
  decideArtefactWrite,
  expiryFor,
  isTerminalProofStatus,
  tokenMaterial,
  verifyProofToken,
  type ArtefactType,
  type DesignSnapshot,
  type ProofFlag,
  type ProofStatus,
  type ProofTokenRecord,
  type TokenPurpose,
  type TokenVerification,
} from '@tmm/proofing'

import { ArtefactDownload } from './models/artefact-download'
import { DigitisingTask } from './models/digitising-task'
import { Proof } from './models/proof'
import { ProofEscalation } from './models/proof-escalation'
import { ProofToken } from './models/proof-token'
import { ProductionArtefact } from './models/production-artefact'
import { QcRecord } from './models/qc-record'

/**
 * The proofing module's persistence — roadmap **E5**.
 *
 * **It holds no proofing rules.** What a snapshot contains, what gets flagged,
 * which artefact a template yields, how many rounds a customer gets, when a chase
 * is due and whether a download is allowed are all decided by `@tmm/proofing`,
 * which is pure, zero-dependency and covered by 256 tests including the parity
 * suite that keeps it in step with the lifecycle machine. This service reads rows,
 * writes rows, and does the two things a pure package cannot.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TWO THINGS THAT LIVE HERE AND NOT IN THE PACKAGE
 *
 * **1. The HMAC.** `@tmm/proofing` verifies a token by comparing digests and
 * never computes one — which is what makes the whole approval path, refusals
 * included, testable without a key. The key lives in the environment and the
 * digest is computed in `digestFor` below. It is the only place in the codebase
 * that reads `PROOF_TOKEN_SECRET`.
 *
 * **2. Serialisation.** `decideArtefactWrite` computes the next version
 * correctly and races anyway: two workers reading the same rows both compute
 * version 3. The unique index on `(order_line_item_id, version)` is what makes
 * the loser fail, and `recordArtefact` below is where that failure is turned into
 * a refusal a caller can act on rather than a raw constraint violation.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing — the rules
 * @see §4.2 — this module's only public surface is index.ts
 */

/** What `createProof` needs. The hash is computed from the snapshot, never supplied. */
export type NewProofInput = {
  readonly order_id: string
  readonly order_line_item_id: string
  readonly snapshot: DesignSnapshot
  readonly snapshot_hash: string
  readonly round: number
}

/** A minted token: the plaintext for the link, and nothing else stored. */
export type MintedToken = {
  readonly token: string
  readonly expiresAt: string
}

class ProofingModuleService extends MedusaService({
  Proof,
  ProofToken,
  ProductionArtefact,
  DigitisingTask,
  ArtefactDownload,
  QcRecord,
  ProofEscalation,
}) {
  /* ====================================================================== *
   * PROOFS — E5.1
   * ====================================================================== */

  /**
   * Create a proof and freeze its snapshot in one write.
   *
   * `round` is bounded by a CHECK at 3 rather than validated here, because the
   * authoritative counter is on the order (`order_lifecycle.proof_rounds_used`)
   * and re-deriving the bound from two sources is how they disagree. This method
   * takes what the caller computed and the database refuses a fourth.
   */
  async createProof(input: NewProofInput): Promise<{ id: string }> {
    const [created] = await this.createProofs([
      {
        order_id: input.order_id,
        order_line_item_id: input.order_line_item_id,
        // Cast because Medusa's DML types a `json()` column as
        // `Record<string, unknown>`, and a `DesignSnapshot` is exactly that
        // shaped — the same cast `personalisation/service.ts` documents for its
        // JSON arrays, in one place rather than at each call site.
        design_snapshot: input.snapshot as unknown as Record<string, unknown>,
        snapshot_hash: input.snapshot_hash,
        round: input.round,
        status: PROOF_STATUSES.PENDING_RENDER,
      },
    ])

    if (created === undefined) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, 'The proof insert returned no row.')
    }

    return { id: created.id }
  }

  /**
   * Attach the render and its flags, moving the proof to `awaiting_review`.
   *
   * The flags are **stored as taken**, not recomputed on every queue render.
   * The cheap reason is that the batch screen would otherwise re-run the whole
   * flag pass for forty proofs per page load. The load-bearing one: a flag is a
   * statement about this proof at the moment it was rendered, and recomputing it
   * against today's thresholds would silently change what a reviewer was warned
   * about *after* they acted on it.
   */
  async recordRender(input: {
    readonly id: string
    readonly render_key: string
    readonly flags: readonly ProofFlag[]
    readonly generated_at: Date
  }): Promise<void> {
    await this.updateProofs({
      id: input.id,
      render_key: input.render_key,
      flags: [...input.flags] as unknown as Record<string, unknown>,
      generated_at: input.generated_at,
      status: PROOF_STATUSES.AWAITING_REVIEW,
    })
  }

  /**
   * Move a proof to a decided status, refusing if it has already been decided.
   *
   * A conditional update rather than a read-then-write, for the reason the
   * transition endpoint states about `expectedState`: two customers cannot click
   * the same link twice, but a customer and a member of staff acting on their
   * behalf absolutely can, and the loser must not overwrite the winner.
   *
   * Returns `null` when the row had already moved — the caller turns that into a
   * 409 rather than a silent success.
   */
  @InjectTransactionManager()
  async decideProof(
    input: {
      id: string
      from: ProofStatus
      to: ProofStatus
      respondedBy: string
      respondedAt: Date
      changeRequestText?: string
      staffNotes?: string
    },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{ id: string } | null> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `
      UPDATE "proof" SET
        "status"              = ?,
        "responded_at"        = ?::timestamptz,
        "responded_by"        = ?,
        "change_request_text" = COALESCE(?, "change_request_text"),
        "staff_notes"         = COALESCE(?, "staff_notes"),
        "updated_at"          = now()
      WHERE "id" = ? AND "status" = ? AND "deleted_at" IS NULL
      RETURNING "id";
      `,
      [
        input.to,
        input.respondedAt,
        input.respondedBy,
        input.changeRequestText ?? null,
        input.staffNotes ?? null,
        input.id,
        input.from,
      ],
    )

    const row = rows[0]
    return row === undefined ? null : { id: String(row['id']) }
  }

  /**
   * Record that the proof has gone out, and start C1's clock.
   *
   * `sent_at` and the chase counter move together and nowhere else. The counter
   * resets to zero because a new proof starts a new response window — OQ4's
   * default, and the reading that does not penalise the customer who engaged
   * twice and then went quiet.
   */
  async markSent(input: { readonly id: string; readonly sentAt: Date }): Promise<void> {
    await this.updateProofs({
      id: input.id,
      status: PROOF_STATUSES.SENT,
      sent_at: input.sentAt,
      chase_attempts_made: 0,
    })
  }

  /**
   * Increment the chase counter, and only for a chase that has not been counted.
   *
   * Conditional on the current value, so an at-least-once queue delivering the
   * same `proof.chase` job twice cannot record two attempts for one message.
   * That matters in the direction C1 cares about: an over-counted chase brings a
   * cancellation forward, which is the one outcome that must never happen because
   * of a queue hiccup.
   *
   * Returns `false` when the increment did not apply, which the processor treats
   * as "already done" rather than as a failure.
   */
  @InjectTransactionManager()
  async recordChase(
    input: { id: string; attemptNumber: number },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `UPDATE "proof" SET "chase_attempts_made" = ?, "updated_at" = now()
       WHERE "id" = ? AND "chase_attempts_made" = ? AND "status" = 'sent' AND "deleted_at" IS NULL
       RETURNING "id";`,
      [input.attemptNumber, input.id, input.attemptNumber - 1],
    )

    return rows.length > 0
  }

  /**
   * Mark every earlier live proof for a line as superseded.
   *
   * `superseded`, not `changes_requested` — the distinction is the audit trail.
   * `changes_requested` says the customer acted; `superseded` says we replaced it
   * ourselves, after an internal rejection or a re-render. Both end a proof's
   * life; only one is evidence about the customer.
   */
  @InjectTransactionManager()
  async supersedeEarlierProofs(
    input: { orderLineItemId: string; exceptProofId: string },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<number> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `UPDATE "proof" SET "status" = 'superseded', "updated_at" = now()
       WHERE "order_line_item_id" = ? AND "id" <> ?
         AND "status" IN ('pending_render', 'awaiting_review', 'sent')
         AND "deleted_at" IS NULL
       RETURNING "id";`,
      [input.orderLineItemId, input.exceptProofId],
    )

    return rows.length
  }

  /* ====================================================================== *
   * TOKENS — E5.6
   * ====================================================================== */

  /**
   * Mint a token: return the plaintext once, store only its digest.
   *
   * §28.2: "Hash stored, never the token." The plaintext is returned to the
   * caller, put in one email, and never written down — so this method is the only
   * moment it exists, and there is no code path that can produce it again. A
   * customer who loses the link gets a *new* token, which is also why
   * `supersedeTokens` exists.
   */
  async mintToken(input: {
    readonly proofId: string
    readonly purpose: TokenPurpose
    readonly issuedAt: Date
    readonly ttlHours?: number
  }): Promise<MintedToken> {
    const secret = randomBytes(TOKEN_ENTROPY_BYTES).toString('base64url')
    const expiresAt = expiryFor({
      issuedAt: input.issuedAt.toISOString(),
      purpose: input.purpose,
      ...(input.ttlHours === undefined ? {} : { ttlHours: input.ttlHours }),
    })

    await this.createProofTokens([
      {
        proof_id: input.proofId,
        token_hash: this.digestFor({ proofId: input.proofId, purpose: input.purpose, secret }),
        purpose: input.purpose,
        expires_at: new Date(expiresAt),
      },
    ])

    return { token: secret, expiresAt }
  }

  /**
   * Verify a presented token against the stored row.
   *
   * The digest is computed here and the *decision* is `@tmm/proofing`'s — which is
   * what keeps the ordering of its checks (digest first, always) in a package with
   * an exhaustive test suite rather than in a route handler.
   *
   * Note it looks the row up **by digest, not by proof id**. Looking up by a proof
   * id from the URL and then comparing would let an unauthenticated caller
   * enumerate proof ids from the response; this way the only thing a wrong token
   * can learn is the word `token_invalid`.
   */
  async verifyToken(input: {
    readonly proofId: string
    readonly presented: string
    readonly expectedPurpose: TokenPurpose
    readonly now: Date
  }): Promise<{ verification: TokenVerification; proofId: string | null; tokenId: string | null }> {
    const digest = this.digestFor({
      proofId: input.proofId,
      purpose: input.expectedPurpose,
      secret: input.presented,
    })

    const [row] = await this.listProofTokens({ token_hash: digest })

    if (row === undefined) {
      return {
        verification: verifyProofToken({
          presentedHash: digest,
          record: null,
          expectedPurpose: input.expectedPurpose,
          proofStatus: PROOF_STATUSES.SENT,
          now: input.now.toISOString(),
        }),
        proofId: null,
        tokenId: null,
      }
    }

    const [proof] = await this.listProofs({ id: row.proof_id })

    const record: ProofTokenRecord = {
      proofId: row.proof_id,
      purpose: row.purpose as TokenPurpose,
      tokenHash: row.token_hash,
      expiresAt: row.expires_at.toISOString(),
      consumedAt: row.consumed_at === null ? null : row.consumed_at.toISOString(),
    }

    return {
      verification: verifyProofToken({
        presentedHash: digest,
        record,
        expectedPurpose: input.expectedPurpose,
        // A token whose proof has vanished is refused as invalid rather than
        // crashing: `pending_render` is not customer-actionable, so the package's
        // own status check produces the refusal.
        proofStatus: (proof?.status as ProofStatus | undefined) ?? PROOF_STATUSES.PENDING_RENDER,
        now: input.now.toISOString(),
      }),
      proofId: row.proof_id,
      tokenId: row.id,
    }
  }

  /**
   * Burn the token, conditionally.
   *
   * `consumed_at IS NULL` in the WHERE clause is the whole mechanism: two
   * simultaneous clicks on one link both verify — verification is a read — and
   * exactly one of them gets a row back here. The loser is told its token was
   * consumed, which is true, and no decision is recorded twice.
   */
  @InjectTransactionManager()
  async consumeToken(
    input: { tokenId: string; at: Date; ip: string | null },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `UPDATE "proof_token"
       SET "consumed_at" = ?::timestamptz, "consumed_from_ip" = ?, "updated_at" = now()
       WHERE "id" = ? AND "consumed_at" IS NULL AND "deleted_at" IS NULL
       RETURNING "id";`,
      [input.at, input.ip, input.tokenId],
    )

    return rows.length > 0
  }

  /**
   * Consume every live token for a proof without recording a decision.
   *
   * Called when a proof is superseded or its order cancelled. A decision link for
   * artwork that is no longer current must stop working — otherwise a customer
   * forwarding an old email can approve round 2 after round 3 has gone out.
   */
  @InjectTransactionManager()
  async supersedeTokens(
    input: { proofId: string; at: Date },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<number> {
    const manager = sharedContext.transactionManager as unknown as {
      execute: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
    }

    const rows = await manager.execute(
      `UPDATE "proof_token" SET "consumed_at" = ?::timestamptz, "updated_at" = now()
       WHERE "proof_id" = ? AND "consumed_at" IS NULL AND "deleted_at" IS NULL
       RETURNING "id";`,
      [input.at, input.proofId],
    )

    return rows.length
  }

  /**
   * The HMAC. **The only place in the codebase that reads `PROOF_TOKEN_SECRET`.**
   *
   * SHA-256 over `tokenMaterial`, which binds the proof id and the purpose into
   * the signed input — so a digest lifted from one row and written into another
   * stops verifying, and a view token cannot be replayed at the decision
   * endpoint even if the two rows were swapped.
   *
   * The secret is read per call rather than captured at construction. That is a
   * deliberate trade of a negligible lookup for the ability to rotate it without
   * a restart, and it keeps the failure — a missing secret — at the moment a
   * token is actually needed rather than at boot, where it would take the whole
   * backend down over a feature nobody was using yet.
   */
  private digestFor(input: {
    readonly proofId: string
    readonly purpose: TokenPurpose
    readonly secret: string
  }): string {
    const key = process.env['PROOF_TOKEN_SECRET']

    if (key === undefined || key.length < 32) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        '`PROOF_TOKEN_SECRET` is missing or shorter than 32 characters. It is the only thing ' +
          'standing between a guessed URL and an approved order (E5.6, §16), so this refuses ' +
          'rather than falling back to an unkeyed hash. See docs/secrets.md.',
      )
    }

    return createHmac('sha256', key)
      .update(tokenMaterial({ proofId: input.proofId, purpose: input.purpose, secret: input.secret }))
      .digest('hex')
  }

  /* ====================================================================== *
   * ARTEFACTS — E5.3
   * ====================================================================== */

  /**
   * Write an artefact at the next version, or refuse with a reason.
   *
   * The decision is `decideArtefactWrite`'s; this adds the two things it cannot
   * know. First, the existing rows. Second — and this is the part worth reading —
   * what happens when two writers agree on the same version number.
   *
   * `decideArtefactWrite` is pure and correct and still races: two `artefact.
   * generate` jobs reading the same rows both compute version 3. The unique index
   * on `(order_line_item_id, version)` decides between them, and the insert below
   * therefore has to distinguish *that* failure from any other. A 23505 here is
   * not an error to retry blindly — it means somebody else already produced this
   * version, which is exactly the outcome the job's `guarded_by_key` policy wants.
   */
  async recordArtefact(input: {
    readonly order_id: string
    readonly order_line_item_id: string
    readonly proof_id: string
    readonly artefactType: ArtefactType
    readonly storage_key: string
    readonly format: string
    readonly dpi: number | null
    readonly colour_profile: string | null
    readonly origin: 'render' | 'upload'
    readonly generated_by: string
    readonly generated_at: Date
    readonly size_bytes?: number
    readonly productionStarted: boolean
  }): Promise<
    | { readonly ok: true; readonly id: string; readonly version: number }
    | { readonly ok: false; readonly code: string; readonly message: string }
  > {
    const existing = await this.listProductionArtefacts({
      order_line_item_id: input.order_line_item_id,
    })

    const decision = decideArtefactWrite({
      artefactType: input.artefactType,
      existing: existing.map((row) => ({
        version: row.version,
        type: row.type as ArtefactType,
        storageKey: row.storage_key,
      })),
      productionStarted: input.productionStarted,
      origin: input.origin,
    })

    if (!decision.ok) return decision

    try {
      const [created] = await this.createProductionArtefacts([
        {
          order_id: input.order_id,
          order_line_item_id: input.order_line_item_id,
          proof_id: input.proof_id,
          type: input.artefactType,
          storage_key: input.storage_key,
          format: input.format,
          dpi: input.dpi,
          colour_profile: input.colour_profile,
          origin: input.origin,
          generated_by: input.generated_by,
          generated_at: input.generated_at,
          version: decision.version,
          // A render was composed *from* the snapshot, so there is nothing for a
          // person to reconcile. An upload's relationship to the proof is a human
          // judgement — D3's whole consequence — so it starts unaccepted.
          accepted: input.origin === 'render',
          size_bytes: input.size_bytes ?? null,
        },
      ])

      if (created === undefined) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          'The artefact insert returned no row.',
        )
      }

      return { ok: true, id: created.id, version: created.version }
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        return {
          ok: false,
          code: 'artefact_version_taken',
          message:
            `Version ${decision.version} of this artefact was written by another process while this ` +
            'one was deciding. Nothing was written here. Re-read the line: if the other write was ' +
            'the same artwork it produced the same file, and if it was not, the newer version is ' +
            'the one to use.',
        }
      }
      throw error
    }
  }

  /**
   * Accept a digitised artefact and close its task, in one transaction.
   *
   * Two rows are halves of one fact — the file is checked, and the task that
   * commissioned it is done — and a half-applied acceptance is the worse of the
   * two failure modes in each direction: an accepted file with an open task gets
   * digitised twice, and a closed task with an unaccepted file is a line the
   * production board cannot make and cannot see why.
   *
   * The CHECK on `digitising_task` refuses an accepted task with no output, so
   * even an out-of-order write cannot leave that second state behind.
   */
  @InjectTransactionManager()
  async acceptDigitisedArtefact(
    input: { taskId: string; artefactId: string; at: Date },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    await this.updateProductionArtefacts(
      { id: input.artefactId, accepted: true },
      sharedContext,
    )

    await this.updateDigitisingTasks(
      {
        id: input.taskId,
        status: 'accepted',
        output_artefact_id: input.artefactId,
        resolved_at: input.at,
      },
      sharedContext,
    )
  }

  /* ====================================================================== *
   * DOWNLOADS — E5.9
   * ====================================================================== */

  /**
   * Record a download. Called **before** the signed URL is issued, never after.
   *
   * The order matters and is the same argument the transition endpoint makes
   * about its own write order: if the process dies between the two, the surviving
   * state is a logged download that may not have completed — which over-reports
   * and is investigable — rather than a copy that left with no record, which is
   * §27.3 quietly not holding.
   */
  async recordDownload(input: {
    readonly artefactId: string
    readonly artefactVersion: number
    readonly actorId: string
    readonly actorRole: 'owner' | 'manager' | 'staff' | 'production' | 'customer' | 'system'
    readonly purpose: 'production' | 'remake' | 'supplier' | 'investigation'
    readonly historical: boolean
    readonly at: Date
    readonly ip: string | null
  }): Promise<void> {
    await this.createArtefactDownloads([
      {
        artefact_id: input.artefactId,
        artefact_version: input.artefactVersion,
        actor_id: input.actorId,
        actor_role: input.actorRole,
        purpose: input.purpose,
        historical: input.historical,
        downloaded_at: input.at,
        ip: input.ip,
      },
    ])
  }

  /* ====================================================================== *
   * APPEND-ONLY REFUSALS
   *
   * Deliberately redundant with the trigger in the migration, and for the same
   * reason the compliance module states its own: the trigger is the guarantee,
   * this is the error message. A developer who calls `updateArtefactDownloads`
   * should learn why it is wrong at the call site, with a sentence, rather than
   * from a Postgres exception three layers away.
   * ====================================================================== */

  private static refuseDownloadLogMutation(correction: string): never {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `artefact_download is append-only. ${correction} The database enforces this with a trigger, ` +
        'so this call would fail there too.',
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateArtefactDownloads(): Promise<never> {
    return ProofingModuleService.refuseDownloadLogMutation(
      '§27.3 asks who took a copy of a print file and when; a record that can be edited does not ' +
        'answer that. If an entry was wrong, append a new one describing the correction.',
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteArtefactDownloads(): Promise<never> {
    return ProofingModuleService.refuseDownloadLogMutation(
      'The access log is excluded from retention purging by design — it is the evidence that a ' +
        "customer's artwork was handled properly, which is precisely what a DSAR asks about.",
    )
  }

  /* ====================================================================== *
   * READS THE QUEUE AND THE SCHEDULER NEED
   * ====================================================================== */

  /**
   * Proofs waiting for review, oldest render first.
   *
   * Deliberately **not** ranked by promised date. That ordering is §38.3's and it
   * belongs to `@tmm/operations`, which has the order rows this module does not.
   * A second ranking here would be a second answer to the same question. This is
   * the raw set; the admin route joins it to the ranked queue.
   */
  async proofsAwaitingReview(limit = 100): Promise<
    readonly {
      id: string
      order_id: string
      order_line_item_id: string
      round: number
      generated_at: Date | null
      flags: unknown
      snapshot_hash: string
    }[]
  > {
    const rows = await this.listProofs(
      { status: PROOF_STATUSES.AWAITING_REVIEW },
      { order: { generated_at: 'ASC' }, take: limit },
    )

    return rows.map((row) => ({
      id: row.id,
      order_id: row.order_id,
      order_line_item_id: row.order_line_item_id,
      round: row.round,
      generated_at: row.generated_at,
      flags: row.flags,
      snapshot_hash: row.snapshot_hash,
    }))
  }

  /**
   * Sent proofs the chase scheduler must consider, oldest first.
   *
   * Every sent proof, not "those with a chase due" — the due calculation is
   * `nextNonResponseAction`'s and depends on a schedule the caller builds from
   * configuration. Filtering here would mean encoding the schedule in SQL, and
   * then a festive-week change to the configuration would not reach the query.
   */
  async proofsAwaitingResponse(limit = 500): Promise<
    readonly {
      id: string
      order_id: string
      sent_at: Date | null
      chase_attempts_made: number
      round: number
    }[]
  > {
    const rows = await this.listProofs(
      { status: PROOF_STATUSES.SENT },
      { order: { sent_at: 'ASC' }, take: limit },
    )

    return rows.map((row) => ({
      id: row.id,
      order_id: row.order_id,
      sent_at: row.sent_at,
      chase_attempts_made: row.chase_attempts_made,
      round: row.round,
    }))
  }

  /**
   * The round a new proof for this line should carry.
   *
   * Derived from the line's existing proofs rather than from the order's counter,
   * because a two-line order on its second round has two proofs at round 2 while
   * the order has consumed one round. The CHECK at 3 is what stops this exceeding
   * §37.3's bound if it is ever called on an escalated line.
   */
  async nextRoundFor(orderLineItemId: string): Promise<number> {
    const rows = await this.listProofs({ order_line_item_id: orderLineItemId })
    const highest = rows.reduce((max, row) => Math.max(max, row.round), 0)

    if (highest >= MAX_PROOF_ROUNDS) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Line \`${orderLineItemId}\` already has ${highest} of ${MAX_PROOF_ROUNDS} proof rounds. ` +
          '§37.3 escalates to a call rather than a fourth proof — raise an escalation instead of ' +
          'rendering again.',
      )
    }

    return highest + 1
  }

  /** Whether every proof on this order has reached a terminal status. */
  async allProofsDecided(orderId: string): Promise<boolean> {
    const rows = await this.listProofs({ order_id: orderId })
    if (rows.length === 0) return false
    return rows.every((row) => isTerminalProofStatus(row.status as ProofStatus))
  }
}

/**
 * A unique-index violation, as the driver reports it.
 *
 * Postgres error 23505. Matched on the code rather than the message so it does
 * not depend on the server's locale, and narrowed through `unknown` because
 * `useUnknownInCatchVariables` is on and a cast would be the lie this check
 * exists to avoid.
 */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown; cause?: { code?: unknown } }).code
  const causeCode = (error as { cause?: { code?: unknown } }).cause?.code
  return code === '23505' || causeCode === '23505'
}

/**
 * Re-exported so a caller comparing digests uses the same primitive the token
 * path does. `@tmm/proofing`'s `constantTimeEquals` works on strings in a package
 * with no crypto; this is the platform one, for callers that already hold buffers.
 */
export { timingSafeEqual }

export default ProofingModuleService
