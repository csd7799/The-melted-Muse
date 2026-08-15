import type { MedusaContainer } from "@medusajs/framework/types"

import { COMPLIANCE_MODULE } from "../modules/compliance"
import type ComplianceModuleService from "../modules/compliance/service"
import { PERSONALISATION_MODULE } from "../modules/personalisation"
import type PersonalisationModuleService from "../modules/personalisation/service"
import type { AssetRow } from "../lib/asset-pipeline/facts"
import { missingPorts, resolveAssetPipelinePorts } from "../lib/asset-pipeline/ports"
import { advanceAsset } from "../lib/asset-pipeline/run"

/**
 * The drainer for §14.4's upload pipeline — **E4.3**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS RUNS IN THE BACKEND AND NOT IN THE WORKER TIER, WHICH IS WHERE §2
 * PUTS IT
 *
 * §2 gives the worker tier "rendering, print artefact, messaging, index sync,
 * reports, retention purge, outbox dispatch", and `apps/workers` already
 * declares `upload.scan` and `upload.moderate` as job names. That is the right
 * long-term home and this is not a disagreement with it.
 *
 * It is not there yet for one concrete reason: **`apps/workers` has no database
 * access.** It is a queue, a policy table, payload contracts and a shutdown
 * path — all real and all tested — and nothing that can read a `design_asset`
 * row. Giving it one means an ORM connection, a second migration consumer and a
 * decision about whether the worker owns Medusa modules or talks to them over
 * HTTP. That is a Sprint 4 decision with a real design in it, not something to
 * settle as a side effect of shipping the pipeline.
 *
 * The precedent is directly next door and was taken for the same reason:
 * `outbox-dispatcher.ts` drains the outbox here rather than in the worker tier,
 * recorded as **OQ15**. This is the same trade with the same exit — when the
 * worker tier gains persistence, `advanceAsset` moves unchanged, because
 * everything it needs is already behind narrow structural types in `run.ts`
 * rather than behind a Medusa container.
 *
 * Recorded as **OQ25** so it is a decision deferred rather than a thing nobody
 * noticed.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS JOB WILL NOT DO. It will not mark an asset processed that it could
 * not process. With no adapters bound — and none is bound today, see `ports.ts`
 * — it logs one accurate line naming what is missing and does nothing else.
 * Assets stay `scan_status: 'pending'`, which is what `validateDesign`'s
 * `ASSET_NOT_SCANNED` violation refuses to attach to a cart. The safe state is
 * the one you get by doing nothing, which is how it should be for a step §14.4
 * calls non-negotiable.
 */

/** How many assets one run takes. Small: this runs every minute, and step 6 costs money per image. */
const BATCH_SIZE = 20

/**
 * Transient failures before an asset is left for a human.
 *
 * Lower than the outbox's eight. An outbox row is an unpaid refund and is worth
 * retrying for hours; an upload is a customer standing in the studio watching a
 * spinner, and the sixth retry is long after they have given up and re-uploaded.
 */
const MAX_ATTEMPTS = 5

/** Backoff ceiling. Beyond a few minutes, the customer has left. */
const MAX_BACKOFF_SECONDS = 5 * 60

/** Exponential from ten seconds — the scan usually succeeds on the first retry. */
function backoffSecondsFor(attempts: number): number {
  return Math.min(10 * 2 ** attempts, MAX_BACKOFF_SECONDS)
}

export default async function assetPipelineJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve("logger")
  const ports = resolveAssetPipelinePorts(container)

  if (ports === null) {
    // One line, not one per asset. The gap is a decision nobody has taken, and
    // repeating it sixty times an hour trains people to filter it out.
    logger.warn(
      `[asset-pipeline] not running — no adapter bound for: ${missingPorts(container).join(", ")}. ` +
        "Uploads stay unscanned and therefore unusable (ASSET_NOT_SCANNED), which is the safe state. " +
        "See apps/backend/src/lib/asset-pipeline/ports.ts."
    )
    return
  }

  const personalisation: PersonalisationModuleService = container.resolve(PERSONALISATION_MODULE)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

  const now = new Date()

  /*
   * The work queue: not halted, not yet retained. `retain_until` doubles as the
   * completion marker because step 8 is the last step — an asset with a
   * retention date has been through all eight.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * IT DOES NOT FILTER ON `received_at`, AND THAT IS THE POINT
   *
   * The obvious predicate is "assets whose upload has arrived", and it is a
   * deadlock: `received_at` is written by step 1, and step 1 only runs if the
   * asset is claimed. Filtering on it means an asset is picked up only after it
   * has been picked up.
   *
   * So every signed-but-unfinished asset is a candidate, and step 1's HEAD is
   * what decides. An abandoned signature — a customer who closed the tab — costs
   * `MAX_ATTEMPTS` HEAD requests spread over a few minutes of backoff and then
   * drops out of the queue on the attempts filter below. That is a bounded,
   * cheap, self-limiting cost, and it buys the property that matters: an upload
   * whose `/complete` call never arrived is still processed.
   * ───────────────────────────────────────────────────────────────────────────
   *
   * `pipeline_next_attempt_at` is filtered in code rather than in the query
   * because the generated `list*` filters do not express "null OR ≤ now" and
   * writing raw SQL for a twenty-row batch buys nothing. The index still does
   * the work; this discards a handful of rows on backoff.
   */
  const candidates = (await personalisation.listDesignAssets(
    { halt_code: null, retain_until: null },
    { order: { created_at: "ASC" }, take: BATCH_SIZE * 4 }
  )) as unknown as (AssetRow & {
    pipeline_attempts: number
    pipeline_next_attempt_at: Date | null
  })[]

  const due = candidates
    .filter((row) => row.pipeline_attempts < MAX_ATTEMPTS)
    .filter(
      (row) =>
        row.pipeline_next_attempt_at === null ||
        row.pipeline_next_attempt_at.getTime() <= now.getTime()
    )
    .slice(0, BATCH_SIZE)

  if (due.length === 0) return

  let completed = 0
  let halted = 0
  let retrying = 0
  let abandoned = 0

  for (const row of due) {
    try {
      const outcome = await advanceAsset({
        row,
        ports,
        assets: personalisation,
        compliance,
        now,
      })

      if (outcome.kind === "complete") {
        completed += 1
        continue
      }

      halted += 1
      // Not an error log. A halt is the pipeline working — an infected file was
      // caught, a rejected image was refused. Logging it at error level would
      // put a successful malware block into the same bucket as an outage.
      logger.info(
        `[asset-pipeline] ${row.id} halted at ${outcome.halt.at}: ${outcome.halt.code}`
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const attempts = row.pipeline_attempts + 1

      if (attempts >= MAX_ATTEMPTS) {
        /*
         * Given up on — and note what is *not* written: no `halt_code`.
         *
         * The distinction is the one this whole design rests on. A halt says
         * "this file is refused"; five failed attempts say "we could not find
         * out". Writing a halt here would tell a customer their photograph was
         * rejected because our scanner was down, and it would take the asset out
         * of every queue that would otherwise show it as stuck.
         *
         * It stays `scan_status: 'pending'`, so the constraint engine still
         * refuses to attach it, and it stays visible to anyone asking "what is
         * stalled?" — which is the question an operator needs answered.
         */
        await personalisation.updateDesignAssets({
          id: row.id,
          pipeline_attempts: attempts,
          pipeline_error: `Gave up after ${attempts} attempts. Last error: ${message}`,
        })
        abandoned += 1
        logger.error(
          `[asset-pipeline] ${row.id} abandoned after ${attempts} attempts: ${message}. ` +
            "It is NOT marked refused — the customer's file was never assessed. This needs a human."
        )
        continue
      }

      await personalisation.updateDesignAssets({
        id: row.id,
        pipeline_attempts: attempts,
        pipeline_error: message,
        pipeline_next_attempt_at: new Date(now.getTime() + backoffSecondsFor(attempts) * 1000),
      })
      retrying += 1
      logger.warn(
        `[asset-pipeline] ${row.id} failed on attempt ${attempts}, retrying in ` +
          `${backoffSecondsFor(attempts)}s: ${message}`
      )
    }
  }

  logger.info(
    `[asset-pipeline] ${due.length} claimed — ${completed} complete, ${halted} halted, ` +
      `${retrying} retrying, ${abandoned} abandoned.`
  )
}

export const config = {
  name: "asset-pipeline",
  /*
   * Every minute, matching the outbox dispatcher.
   *
   * The latency this adds is not what the customer experiences in the common
   * case — `POST /store/uploads/{id}/complete` clears the backoff the moment the
   * browser finishes its PUT, and this run picks it up on the next tick. A
   * minute is the ceiling for the uncommon case where that call never arrives,
   * which is precisely the case nobody would otherwise notice.
   */
  schedule: "* * * * *",
}
