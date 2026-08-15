import {
  PIPELINE_STEPS,
  nextStep,
  stepsCompleted,
  type PipelineFacts,
} from '@tmm/personalisation-core'

/**
 * What the studio is told about an upload in flight.
 *
 * Shared by `[id]/status` and `[id]/complete`. Not a route itself — Medusa's
 * file router only registers `route.ts`, so a module here is shared code rather
 * than a URL.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS DELIBERATELY NOT IN THIS RESPONSE
 *
 * These endpoints are public and take an asset id, which is the only credential
 * involved. So the body is built by allow-list, and four things are left out on
 * purpose:
 *
 *   - **Storage keys.** `quarantine/<id>.jpg` tells a caller the bucket layout
 *     and the naming scheme, and the quarantine bucket's whole posture is "no
 *     read by anyone" (§10). A key in a public response is an invitation to
 *     confirm it.
 *   - **The scanner's signature name.** It is in `audit_log` where an operator
 *     can find it. Telling a customer which malware family their file matched
 *     tells anyone probing the endpoint the same thing.
 *   - **The moderation status.** `flagged` is a note for the staff member in the
 *     proofing queue (§30.4), and it is often wrong — that is why a person
 *     decides. Showing it to the customer would accuse them of something on a
 *     classifier's guess, and they can neither see the reason nor appeal it.
 *   - **The detected MIME type on the failure path.** Where it matters — HEIC
 *     needing a transcoder — it is already in the remedy sentence, in words the
 *     customer can act on.
 *
 * What *is* here is the pair §33.2 requires on every failure: the problem and
 * the remedy. A studio that can only say "upload failed" is a dead end, and on
 * the hardest surface on the site for accessibility (risk R10) it is a dead end
 * for a screen-reader user in particular.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type UploadState =
  /** The signature was issued; nothing has arrived, or the pipeline has work left. */
  | 'processing'
  /** All eight steps done. The asset may be referenced by a design. */
  | 'ready'
  /** Terminal. `problem` and `remedy` are populated. */
  | 'blocked'

export type UploadStatusBody = {
  readonly asset_id: string
  readonly state: UploadState
  /**
   * Progress as a fraction of §14.4's eight steps, for a determinate progress
   * bar. A determinate bar is not decoration here: uploads on a slow Indian
   * mobile connection take long enough that "is this stuck?" is a real question,
   * and the honest answer changes whether the customer waits or reloads.
   */
  readonly steps_completed: number
  readonly steps_total: number
  /** §33.2. Both present on `blocked`, both null otherwise. */
  readonly problem: string | null
  readonly remedy: string | null
  /** Measured from the file at step 5 — null until then, never the client's claim. */
  readonly width_px: number | null
  readonly height_px: number | null
}

export function uploadStatusBody(input: {
  readonly assetId: string
  readonly facts: PipelineFacts
  readonly haltProblem: string | null
  readonly haltRemedy: string | null
}): UploadStatusBody {
  const { assetId, facts } = input
  const progress = nextStep(facts)

  const state: UploadState =
    progress.kind === 'complete' ? 'ready' : progress.kind === 'halted' ? 'blocked' : 'processing'

  return {
    asset_id: assetId,
    state,
    steps_completed: stepsCompleted(facts),
    steps_total: PIPELINE_STEPS.length,
    /*
     * The stored sentences are preferred over the ones `nextStep` derives, and
     * the order matters. What the customer was shown when the halt happened is
     * what a support agent must see six weeks later; re-deriving would silently
     * substitute the current copy for the copy they are quoting back.
     *
     * The derived pair is the fallback for a row halted before those columns
     * existed — better a correct current sentence than a null.
     */
    problem:
      progress.kind === 'halted' ? (input.haltProblem ?? progress.halt.problem) : null,
    remedy: progress.kind === 'halted' ? (input.haltRemedy ?? progress.halt.remedy) : null,
    width_px: facts.dimensions?.widthPx ?? null,
    height_px: facts.dimensions?.heightPx ?? null,
  }
}
