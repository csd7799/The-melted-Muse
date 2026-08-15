import {
  ContentRefusedError,
  DERIVATIVE_KINDS,
  DRAFT_DESIGN_TTL_DAYS,
  SNIFF_BYTES,
  UnreadableAssetError,
  derivativeKeyFor,
  explainVerdict,
  haltForContentRefusal,
  haltForMissingTranscoder,
  haltForUnreadable,
  needsTranscoder,
  nextStep,
  recordStep,
  requiresEscalation,
  storageKeyFor,
  type AcceptedMimeType,
  type PipelineFacts,
  type PipelineHalt,
  type PipelineStep,
} from '@tmm/personalisation-core'

import { factsFromRow, patchForFacts, type AssetRow } from './facts'
import type { AssetPipelinePorts } from './ports'

/**
 * The driver — §14.4's eight steps, performed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE IS AND IS NOT ALLOWED TO DECIDE
 *
 * It decides nothing. `nextStep` says what is due, this calls the port for it,
 * `recordStep` folds the answer back in, and the resulting patch is written.
 * There is no branch here on whether an asset should proceed — the only `if`s
 * are about I/O and about turning a domain error into a persisted halt.
 *
 * That is the whole design: the rules are in a pure package tested without a
 * network, and the part that touches ClamAV and S3 is a loop that cannot
 * reorder them. §14.4 says "in order, none skippable"; the enforcement is
 * upstream of this file, which is why this file is short.
 *
 * **One write per step.** Not one write per run. A run that dies after step 4
 * leaves a row that resumes at step 5, because step 4's fact is already
 * committed. Batching the writes would be one fewer round trip and would make a
 * crash mid-pipeline replay the scan — which costs money at step 6 and is
 * exactly the kind of thing that only shows up under the load that caused the
 * crash.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/personalisation-core/src/pipeline.ts — the machine
 * @see apps/backend/src/lib/asset-pipeline/ports.ts — the four edges
 */

/**
 * The colour profile the print master is written in at step 7.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY NOT THE TEMPLATE'S PROFILE, WHICH IS WHAT §14.4 STEP 7 SAYS
 *
 * Because the template is not known yet, and the ordering that makes that true
 * is §14.4's own: the asset is uploaded *before* the design that references it
 * exists (`/store/uploads/sign` returns an `asset_id`, and `DesignInput` takes
 * it back afterwards). At step 7 there is no `personalisation_template` row to
 * read a `colour_profile` from, and inventing one would mean guessing which
 * product the customer is going to buy.
 *
 * So the print master is written **full-resolution in a documented working
 * profile**, and the template-specific conversion — CMYK, the ICC profile,
 * bleed and safe margins — belongs to **E5.4**, which is the roadmap item for
 * exactly that and which runs when the artefact is produced and the template
 * *is* known.
 *
 * What step 7 must still guarantee, and does: the print master is full
 * resolution, derived from the EXIF-stripped original rather than from the
 * preview, and stored separately from it. §43.5's "a remake never depends on a
 * derived asset" survives, because the original is never overwritten and E5.4
 * converts from this file, not from the WebP.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const PIPELINE_WORKING_PROFILE = 'sRGB IEC61966-2.1'

/** Just enough of the module service for this driver. Narrow on purpose — see the note in `advanceAsset`. */
export type AssetWriter = {
  updateDesignAssets(input: Record<string, unknown>): Promise<unknown>
}

/** Just enough of the compliance service. */
export type PipelineRecorder = {
  recordTransition(input: {
    audit: {
      actor_id: string | null
      actor_role: 'system'
      action: string
      entity_type: string
      entity_id: string
      before: Record<string, unknown> | null
      after: Record<string, unknown> | null
      ip: null
      occurred_at: Date
      reason?: string
    }
    effects: { topic: string; payload: Record<string, unknown>; available_at: Date }[]
  }): Promise<void>
}

export type AdvanceOutcome =
  | { readonly kind: 'complete'; readonly steps: readonly PipelineStep[] }
  | {
      readonly kind: 'halted'
      readonly halt: PipelineHalt
      readonly steps: readonly PipelineStep[]
    }

/**
 * The outbox topic raised when `ILLEGAL_COMBINATION` fires.
 *
 * A topic rather than an email send, because the obligation outlives whatever
 * channel currently carries it — and because I4's rule applies: an effect the
 * system owes is a row in a table, not a function call that may or may not have
 * happened. No handler is registered for it yet, which means the row sits
 * `pending` and is counted by `countPendingOutboxByTopic` rather than being
 * dropped. That is loud in exactly the right way for this particular effect.
 */
export const MODERATION_ESCALATION_TOPIC = 'moderation.illegal_content_detected'

/**
 * Run an asset as far as it can go.
 *
 * Returns when the pipeline completes or halts. **Throws on transient failure**
 * — a scanner timeout, a storage 500 — so the caller applies backoff and the
 * asset is picked up again. The distinction is the important one: a throw means
 * "ask again later", a halt means "this is the answer".
 *
 * The services are taken as narrow structural types rather than as the module
 * service classes, so this can be exercised against a fake in a unit test
 * without a container, a database, or the `@medusajs/framework` import chain.
 */
export async function advanceAsset(input: {
  readonly row: AssetRow
  readonly ports: AssetPipelinePorts
  readonly assets: AssetWriter
  readonly compliance: PipelineRecorder
  readonly now: Date
}): Promise<AdvanceOutcome> {
  const { row, ports, assets, compliance, now } = input

  let facts = factsFromRow(row)
  const performed: PipelineStep[] = []

  for (;;) {
    const progress = nextStep(facts)

    if (progress.kind === 'complete') return { kind: 'complete', steps: performed }
    if (progress.kind === 'halted') {
      return { kind: 'halted', halt: progress.halt, steps: performed }
    }

    const step = progress.step
    let next: PipelineFacts

    try {
      next = await performStep({ step, facts, row, ports, compliance, now })
    } catch (error) {
      // The two domain refusals are answers, not failures. Everything else —
      // a socket reset, a 503 from the classifier — propagates so the caller
      // backs off and tries again, because none of those is evidence about the
      // customer's photograph.
      if (error instanceof ContentRefusedError) {
        const halt = haltForContentRefusal(error.refusal)
        await persistHalt(assets, row.id, halt)
        return { kind: 'halted', halt, steps: performed }
      }
      if (error instanceof UnreadableAssetError) {
        const halt = haltForUnreadable()
        await persistHalt(assets, row.id, halt)
        return { kind: 'halted', halt, steps: performed }
      }
      if (error instanceof TranscoderUnavailableError) {
        // OQ23. A halt rather than a retry: no amount of waiting installs a
        // codec, and the customer has a remedy they can act on in thirty
        // seconds. The moment `sharp` gains HEIF support this stops happening
        // without anything else changing.
        await persistHalt(assets, row.id, error.halt)
        return { kind: 'halted', halt: error.halt, steps: performed }
      }
      throw error
    }

    const patch = patchForFacts(facts, next)
    if (Object.keys(patch).length > 0) {
      await assets.updateDesignAssets({ id: row.id, ...patch })
    }

    facts = next
    performed.push(step)

    // A halt that arrives as a *fact* — infected, or moderation-rejected — is
    // discovered on the next loop by `nextStep`. The cleanup that goes with it
    // happens here, once, at the moment the fact is recorded, rather than being
    // re-attempted on every later pass over the row.
    const after = nextStep(facts)
    if (after.kind === 'halted') {
      await onHalt({ halt: after.halt, row, facts, ports, assets, compliance, now })
      return { kind: 'halted', halt: after.halt, steps: performed }
    }
  }
}

/* ========================================================================== *
 * ONE STEP
 * ========================================================================== */

async function performStep(input: {
  readonly step: PipelineStep
  readonly facts: PipelineFacts
  readonly row: AssetRow
  readonly ports: AssetPipelinePorts
  readonly compliance: PipelineRecorder
  readonly now: Date
}): Promise<PipelineFacts> {
  const { step, facts, row, ports, compliance, now } = input

  switch (step) {
    /* ── Step 1 ─────────────────────────────────────────────────────────── */
    case 'receive_upload': {
      // Not the client's word that the upload finished. §14.4 step 1 has the
      // browser talking straight to storage, so the only party that knows
      // whether bytes arrived is storage.
      const head = await ports.store.head(row.original_url)

      if (head === null) {
        throw new UploadNotArrivedError(row.original_url)
      }

      return recordStep(facts, {
        step: 'receive_upload',
        quarantineKey: row.original_url,
        byteSize: head.byteSize,
      })
    }

    /* ── Step 2 ─────────────────────────────────────────────────────────── */
    case 'verify_content': {
      // Twelve bytes, by range request. Not the file. See `ObjectStore.readRange`.
      const leading = await ports.store.readRange(row.original_url, SNIFF_BYTES)
      const head = await ports.store.head(row.original_url)

      return recordStep(facts, {
        step: 'verify_content',
        // The client's claim, kept from signing time precisely so it can be
        // contradicted here. Its absence is itself a mismatch — an empty string
        // is on no allow-list, and `decideUpload` refuses it by name.
        declaredType: row.declared_mime_type ?? '',
        leadingBytes: leading,
        // The *stored* size, not the declared one. A signed URL that was told
        // 2 MB and received 40 MB is the case this catches, and it is the one
        // that costs money rather than merely being wrong.
        byteSize: head?.byteSize ?? row.byte_size,
      })
    }

    /* ── Step 3 ─────────────────────────────────────────────────────────── */
    case 'scan_for_malware': {
      const result = await ports.scanner.scan(row.original_url)

      // §27.2: audit_log is "written by system actors too". A scan is the kind
      // of thing that has to be answerable afterwards — "was this file ever
      // scanned, when, and by what" — and a job log rotates.
      await compliance.recordTransition({
        audit: {
          actor_id: null,
          actor_role: 'system',
          action: result.infected ? 'asset.scan_infected' : 'asset.scan_clean',
          entity_type: 'design_asset',
          entity_id: row.id,
          before: { scan_status: 'pending' },
          after: {
            scan_status: result.infected ? 'infected' : 'clean',
            signature: result.signature,
          },
          ip: null,
          occurred_at: now,
        },
        effects: [],
      })

      return recordStep(facts, { step: 'scan_for_malware', infected: result.infected })
    }

    /* ── Step 4 ─────────────────────────────────────────────────────────── */
    case 'strip_exif': {
      const cleanKey = storageKeyFor({
        assetId: row.id,
        mimeType: detectedTypeOf(facts),
        prefix: 'originals',
      })

      // Strip and promote in one operation, so there is no window in which a
      // readable copy still carries the customer's home address. See the port.
      await ports.processor.stripExif({ from: row.original_url, to: cleanKey })

      return recordStep(facts, { step: 'strip_exif', cleanKey })
    }

    /* ── Step 5 ─────────────────────────────────────────────────────────── */
    case 'measure': {
      // Measured from the stripped copy rather than the quarantined original:
      // nothing outside step 3 and step 4 reads the quarantine bucket, and
      // §10 gives it "no read by anyone" as its access posture.
      const size = await ports.processor.measure(cleanKeyOf(facts))

      return recordStep(facts, {
        step: 'measure',
        widthPx: size.widthPx,
        heightPx: size.heightPx,
      })
    }

    /* ── Step 6 ─────────────────────────────────────────────────────────── */
    case 'pre_moderate': {
      const verdict = await ports.classifier.classify(cleanKeyOf(facts))

      await compliance.recordTransition({
        audit: {
          actor_id: null,
          actor_role: 'system',
          action: 'asset.pre_moderated',
          entity_type: 'design_asset',
          entity_id: row.id,
          before: { moderation_status: 'pending' },
          // Scores, not just the outcome. A threshold argued about in six months
          // is only answerable if what it was applied to was written down.
          after: { provider: verdict.provider, available: verdict.available, scores: verdict.scores },
          ip: null,
          occurred_at: now,
          reason: explainVerdict(verdict),
        },
        effects: [],
      })

      // Raised here, from the verdict, rather than later from the halt — the
      // status has deliberately forgotten the scores by then, and the
      // obligation attaches to what the classifier actually said.
      await escalateIfRequired({ verdict, assetId: row.id, compliance, now })

      return recordStep(facts, { step: 'pre_moderate', verdict })
    }

    /* ── Step 7 ─────────────────────────────────────────────────────────── */
    case 'generate_derivatives': {
      const sourceType = detectedTypeOf(facts)

      if (needsTranscoder(facts)) {
        // OQ23. Refused before the port is called, so the customer gets §33.2's
        // remedy — the iPhone camera-format setting — rather than a decoder
        // exception surfacing as a generic failure.
        throw new TranscoderUnavailableError(sourceType)
      }

      const previewKey = derivativeKeyFor({ assetId: row.id, kind: DERIVATIVE_KINDS.PREVIEW })
      const printMasterKey = derivativeKeyFor({
        assetId: row.id,
        kind: DERIVATIVE_KINDS.PRINT_MASTER,
      })

      const from = cleanKeyOf(facts)

      // Both derive from the EXIF-stripped original, never one from the other.
      // A print master rendered from the preview is a web-sized image on a
      // t-shirt, and it is indistinguishable from a correct one until it prints.
      await ports.processor.derive({
        from,
        to: previewKey,
        kind: DERIVATIVE_KINDS.PREVIEW,
        sourceType,
        colourProfile: PIPELINE_WORKING_PROFILE,
      })
      await ports.processor.derive({
        from,
        to: printMasterKey,
        kind: DERIVATIVE_KINDS.PRINT_MASTER,
        sourceType,
        colourProfile: PIPELINE_WORKING_PROFILE,
      })

      return recordStep(facts, { step: 'generate_derivatives', previewKey, printMasterKey })
    }

    /* ── Step 8 ─────────────────────────────────────────────────────────── */
    case 'schedule_retention': {
      /*
       * §14.4 step 8: "uploads for abandoned carts are deleted after 30 days".
       *
       * The same clock the draft design gets, and deliberately the same
       * constant — an asset that outlives its design is an orphan the purge
       * cannot reason about, and one that dies before it is a design that
       * renders a missing image.
       *
       * The *other* half of step 8 — "uploads attached to orders are retained
       * for the reorder window" — is not this date. It is a different policy on
       * a different clock, applied when the design is attached to an order, and
       * collapsing the two is how a customer's reorder link stops working a
       * month after they bought.
       */
      const retainUntil = new Date(
        now.getTime() + DRAFT_DESIGN_TTL_DAYS * 24 * 60 * 60 * 1000,
      )

      return recordStep(facts, {
        step: 'schedule_retention',
        retainUntil: retainUntil.toISOString(),
      })
    }
  }
}

/* ========================================================================== *
 * HALTS
 * ========================================================================== */

/**
 * What happens the moment a halt becomes a fact.
 *
 * Two obligations, and only one of them is a database write:
 *
 *   1. **The bytes go.** An infected file and a rejected one are both
 *      liabilities rather than assets, and §10 gives quarantine a 24h lifecycle
 *      for the ones that slip past this.
 *   2. **The escalation is raised** where `ILLEGAL_COMBINATION` fired. That one
 *      carries a legal reporting obligation, and `requiresEscalation` exists as
 *      a separate function from the status precisely so it cannot be discharged
 *      by setting a column.
 */
async function onHalt(input: {
  readonly halt: PipelineHalt
  readonly row: AssetRow
  readonly facts: PipelineFacts
  readonly ports: AssetPipelinePorts
  readonly assets: AssetWriter
  readonly compliance: PipelineRecorder
  readonly now: Date
}): Promise<void> {
  const { halt, row, facts, ports, assets, compliance, now } = input

  await persistHalt(assets, row.id, halt)

  // Best-effort deletion. A storage failure here must not undo the halt that is
  // already committed — the row says infected, the constraint engine already
  // refuses it, and §10's bucket lifecycle catches the object. Throwing would
  // put the asset back through a scan it has already failed.
  for (const key of [row.original_url, facts.cleanKey]) {
    if (key === null || key === '') continue
    try {
      await ports.store.remove(key)
    } catch {
      // Deliberately swallowed. See above.
    }
  }

  await compliance.recordTransition({
    audit: {
      actor_id: null,
      actor_role: 'system',
      action: `asset.halted.${halt.code}`,
      entity_type: 'design_asset',
      entity_id: row.id,
      before: null,
      after: { halt_code: halt.code, at_step: halt.at },
      ip: null,
      occurred_at: now,
      reason: halt.problem,
    },
    effects: [],
  })
}

/**
 * Raise the escalation for `ILLEGAL_COMBINATION`.
 *
 * Separate from `onHalt` and called by the caller that has the verdict, because
 * the halt is derived from a status and the status has deliberately forgotten
 * the scores. See `moderation.ts`.
 */
export async function escalateIfRequired(input: {
  readonly verdict: Parameters<typeof requiresEscalation>[0]
  readonly assetId: string
  readonly compliance: PipelineRecorder
  readonly now: Date
}): Promise<boolean> {
  if (!requiresEscalation(input.verdict)) return false

  await input.compliance.recordTransition({
    audit: {
      actor_id: null,
      actor_role: 'system',
      action: 'asset.escalated',
      entity_type: 'design_asset',
      entity_id: input.assetId,
      before: null,
      // The image itself is deliberately not referenced by a readable key here.
      // Whoever handles this needs the asset id and the provider's scores; they
      // do not need a link that invites opening it.
      after: { provider: input.verdict.provider, scores: input.verdict.scores },
      ip: null,
      occurred_at: input.now,
      reason:
        'Automated pre-moderation matched the combination that is refused without human review. ' +
        'This carries a reporting obligation — see ILLEGAL_COMBINATION in @tmm/personalisation-core.',
    },
    effects: [
      {
        topic: MODERATION_ESCALATION_TOPIC,
        payload: { asset_id: input.assetId, detected_at: input.now.toISOString() },
        available_at: input.now,
      },
    ],
  })

  return true
}

async function persistHalt(
  assets: AssetWriter,
  assetId: string,
  halt: PipelineHalt,
): Promise<void> {
  await assets.updateDesignAssets({
    id: assetId,
    halt_code: halt.code,
    halt_at_step: halt.at,
    // The customer-facing pair, stored rather than re-derived, so the studio and
    // a support agent reading the row six weeks later see the same sentence.
    halt_problem: halt.problem,
    halt_remedy: halt.remedy,
  })
}

/* ========================================================================== *
 * TRANSIENT FAILURES
 * ========================================================================== */

/**
 * Step 1 was asked to confirm an object that is not there.
 *
 * Transient, not a halt, and the difference is a real one: a `POST /complete`
 * can race the storage provider's own consistency, and a customer on a slow
 * connection may have had the request time out after the last byte. Retrying
 * costs a HEAD. The asset is swept by retention if nothing ever arrives.
 */
export class UploadNotArrivedError extends Error {
  constructor(key: string) {
    super(
      `No object at \`${key}\`. The signed URL was issued but nothing has been stored yet, so ` +
        'there is nothing to verify. This is retried rather than refused — the upload may still ' +
        'be in flight.',
    )
    this.name = 'UploadNotArrivedError'
  }
}

/** OQ23 — HEIC arrived and no transcoder is configured. Becomes a halt at the caller. */
export class TranscoderUnavailableError extends Error {
  readonly halt: PipelineHalt

  constructor(mimeType: string) {
    super(`No transcoder for ${mimeType}.`)
    this.name = 'TranscoderUnavailableError'
    this.halt = haltForMissingTranscoder(mimeType)
  }
}

function detectedTypeOf(facts: PipelineFacts): AcceptedMimeType {
  if (facts.detectedMimeType === null) {
    // Unreachable: step 2 precedes every caller of this, and `nextStep` enforces
    // that. Stated as an error rather than a non-null assertion so that if the
    // machine is ever changed the failure names the invariant it broke.
    throw new Error('The detected type is missing after step 2. The pipeline order is broken.')
  }
  return facts.detectedMimeType
}

function cleanKeyOf(facts: PipelineFacts): string {
  if (facts.cleanKey === null) {
    throw new Error('The clean key is missing after step 4. The pipeline order is broken.')
  }
  return facts.cleanKey
}
