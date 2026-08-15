/**
 * §14.4's eight steps, as a machine that cannot run them out of order.
 *
 * > "The pipeline is §14.4's eight steps, in order, **none skippable**: signed
 * >  direct-to-storage upload → content-type verification by inspection, not
 * >  extension → ClamAV scan → EXIF strip, including GPS → resolution check
 * >  against required print DPI at physical size → automated moderation
 * >  pre-screen (roadmap I5) → derivative generation → retention scheduling."
 * >  — TECHNICAL_ARCHITECTURE.md §10
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY "NONE SKIPPABLE" IS A TYPE AND NOT A COMMENT
 *
 * The obvious implementation of an eight-step pipeline is eight function calls
 * in a row inside one worker, and it is wrong here for a specific reason: these
 * steps do not all complete in one process, in one go, or even on one day. The
 * scan is a ClamAV round trip, moderation is a vendor API call with a per-image
 * cost, derivative generation is CPU-bound. Each can fail, retry hours later,
 * or land on a different worker after a deploy.
 *
 * The moment work resumes from persisted state rather than from a call stack,
 * "in order" stops being guaranteed by the code's shape and starts being
 * guaranteed by whoever wrote the resume logic. That is exactly the class of
 * thing §14.4 calls non-negotiable — and the failure is silent: an asset whose
 * scan was skipped looks identical to one that passed, because the same column
 * holds both answers.
 *
 * So the order lives in **data**. `nextStep` derives what is due from the facts
 * recorded so far, and `recordStep` refuses a result for any step that is not
 * the one due. There is no code path that stores a derivative for an unscanned
 * file, because there is no way to record step 7 while step 3's fact is absent.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Pure and zero-dependency, like everything else in this package. It decides
 * *what happens next*; it performs nothing. The scanner, the EXIF stripper, the
 * classifier and the derivative renderer are all ports the backend resolves —
 * which is also why this file can be exhaustively tested without a container, a
 * bucket, or a virus.
 *
 * @see apps/backend/src/lib/asset-pipeline/run.ts — the driver that owns the I/O
 * @see DECISIONS.md C2 (15 MB cap), C3 (moderation), G11 (scanner choice)
 */

import { moderationStatusFor, type ModerationVerdict } from './moderation.ts'
import {
  decideUpload,
  requiresTranscode,
  type AcceptedMimeType,
  type UploadRefusal,
} from './upload.ts'

/* ========================================================================== *
 * THE STEPS
 * ========================================================================== */

/**
 * The eight steps, in §14.4's order. **The order of this array is the
 * specification** — `nextStep` walks it, so moving an entry moves the pipeline.
 *
 * Named as actions rather than as states ("scan_for_malware", not "scanned")
 * because the question this array answers is "what is due?", and a caller that
 * reads `awaiting: 'scan_for_malware'` knows what to do without a lookup table.
 */
export const PIPELINE_STEPS = [
  /**
   * Step 1 — the bytes have landed in `uploads-quarantine` via the signed URL
   * issued by `POST /store/uploads/sign`. Files never pass through the API, so
   * this step is not an upload we perform; it is the fact that one happened,
   * reported by the client and confirmed against the store.
   */
  'receive_upload',

  /**
   * Step 2 — "content type verified by **inspecting the file**, not by trusting
   * the extension". Everything the client told us in step 1 was a claim; this is
   * where the first bytes of the stored object are read and `decideUpload` runs
   * again for real.
   */
  'verify_content',

  /** Step 3 — ClamAV. §14.4 calls it non-negotiable; G11 is the vendor choice. */
  'scan_for_malware',

  /**
   * Step 4 — strip EXIF, "including GPS coordinates, which customers routinely
   * upload without realising". Also where the object is promoted out of
   * quarantine: nothing may read the raw upload, and the stripped copy is the
   * first artefact anything else is allowed to see.
   */
  'strip_exif',

  /**
   * Step 5 — read the real pixel dimensions from the file.
   *
   * §14.4 phrases this as "resolution check against required print DPI at
   * physical size", and the *check* deliberately does not happen here: the same
   * photograph is fine at 40mm and unusable at 200mm, so the question has no
   * answer until the asset is placed in an area. What the pipeline can do — and
   * the only thing it can do honestly — is establish the pixel count from the
   * bytes rather than from what the browser reported.
   *
   * The decision then belongs to `validateDesign`, which compares these
   * dimensions against the area's stored `minResolutionPx` on every validate,
   * every add-to-cart and again at checkout (§27.2). Two halves of one step, and
   * this is the half that has evidence.
   */
  'measure',

  /**
   * Step 6 — automated pre-moderation (improvement **I5**, decision **C3**).
   *
   * Ahead of the human queue, not instead of it. §30.3 notes uploads frequently
   * show children; the point is to keep staff from being the first pair of eyes
   * on illegal content, not to have a classifier decide what ships.
   */
  'pre_moderate',

  /**
   * Step 7 — derivatives: the WebP/AVIF preview the studio and proof render
   * from, and the colour-converted print master production uses. The original
   * is never overwritten (§43.5: "a remake never depends on a derived asset").
   */
  'generate_derivatives',

  /**
   * Step 8 — retention scheduling. §14.4: "uploads for abandoned carts are
   * deleted after 30 days". The deadline is written onto the row here so the
   * purge job reads a date rather than re-deriving a policy.
   */
  'schedule_retention',
] as const

export type PipelineStep = (typeof PIPELINE_STEPS)[number]

/* ========================================================================== *
 * THE FACTS EACH STEP ESTABLISHES
 * ========================================================================== */

/**
 * What the pipeline knows about one asset.
 *
 * **Exactly one field per step, in step order.** That correspondence is not
 * cosmetic — it is what lets `nextStep` be a walk down a list instead of a
 * decision tree, and what makes "step 4 ran" a thing you can answer years later
 * from the row rather than from a job log that has rotated.
 *
 * Every field starts at its "not yet known" value, and no field is optional: an
 * absent fact and a false fact must not be the same shape, because the whole
 * design rests on unscanned being distinguishable from clean.
 */
export interface PipelineFacts {
  /** Step 1. The object exists in quarantine at this key; `null` until it does. */
  readonly quarantineKey: string | null

  /** Step 2. What the bytes actually are. `null` until inspected. */
  readonly detectedMimeType: AcceptedMimeType | null

  /** Step 3. `pending` is not "probably fine" — see `ASSET_NOT_SCANNED`. */
  readonly scanStatus: 'pending' | 'clean' | 'infected'

  /** Step 4. The EXIF-stripped object, out of quarantine. `null` until step 4 runs. */
  readonly cleanKey: string | null

  /** Step 5. Read from the file, never from the client. */
  readonly dimensions: { readonly widthPx: number; readonly heightPx: number } | null

  /** Step 6. `flagged` still reaches a human (C3); only `rejected` is final. */
  readonly moderationStatus: 'pending' | 'passed' | 'flagged' | 'rejected'

  /** Step 7. Both, or neither — a preview without a print master is a half-processed asset. */
  readonly derivatives: {
    readonly previewKey: string
    readonly printMasterKey: string
  } | null

  /** Step 8. ISO 8601. `null` until the deadline is written. */
  readonly retainUntil: string | null
}

/** A brand-new asset: the signed URL has been issued, nothing has arrived. */
export const NO_FACTS_YET: PipelineFacts = Object.freeze({
  quarantineKey: null,
  detectedMimeType: null,
  scanStatus: 'pending',
  cleanKey: null,
  dimensions: null,
  moderationStatus: 'pending',
  derivatives: null,
  retainUntil: null,
})

/* ========================================================================== *
 * HALTS
 * ========================================================================== */

/**
 * Reasons the pipeline stops and does not resume.
 *
 * A halt is not a failure to be retried. Retrying a ClamAV timeout is right;
 * retrying an infected file is not, and conflating the two is how a worker
 * spends its afternoon re-scanning the same malware. The driver distinguishes
 * them by type: a thrown error is a retry, a `halted` progress is a decision.
 */
export const PIPELINE_HALT_CODES = {
  /** Step 2 — the stored bytes are not what the client declared, or not an image at all. */
  CONTENT_REFUSED: 'content_refused',
  /** Step 3 — ClamAV said so. The object is deleted, not promoted. */
  INFECTED: 'infected',
  /** Step 5 — the file decoded far enough to sniff but not far enough to measure. */
  UNREADABLE: 'unreadable',
  /** Step 6 — automated rejection. C3 reserves this for the categories no human should have to look at. */
  MODERATION_REJECTED: 'moderation_rejected',
  /**
   * Step 7 — HEIC arrived and no transcoder is configured (OQ21/OQ23).
   *
   * A halt rather than a shrug, because the alternative is storing bytes no
   * browser outside Safari can render: the studio preview and the staff proofing
   * queue would both show an empty box, and a staff member cannot tell a broken
   * image from a bad photograph.
   */
  TRANSCODE_UNAVAILABLE: 'transcode_unavailable',
} as const

export type PipelineHaltCode =
  (typeof PIPELINE_HALT_CODES)[keyof typeof PIPELINE_HALT_CODES]

/** §33.2 — the problem *and* the remedy, on every halt the customer can see. */
export interface PipelineHalt {
  readonly code: PipelineHaltCode
  readonly at: PipelineStep
  readonly problem: string
  readonly remedy: string
}

/* ========================================================================== *
 * PROGRESS
 * ========================================================================== */

export type PipelineProgress =
  | { readonly kind: 'awaiting'; readonly step: PipelineStep }
  | { readonly kind: 'halted'; readonly halt: PipelineHalt }
  | { readonly kind: 'complete' }

/**
 * Thrown when a step's result is recorded while a different step is due.
 *
 * This is the enforcement in "none skippable". It is an error rather than a
 * silently-ignored write because a driver that manages to produce a step-7
 * result for an unscanned asset has a bug that will otherwise show up as a
 * derivative of a file nobody looked at.
 */
export class PipelineOrderError extends Error {
  readonly attempted: PipelineStep
  readonly due: PipelineStep | null

  constructor(attempted: PipelineStep, due: PipelineStep | null) {
    super(
      due === null
        ? `Cannot record \`${attempted}\`: this asset's pipeline has already finished or halted.`
        : `Cannot record \`${attempted}\`: step \`${due}\` is due. §14.4's eight steps run in ` +
            'order and none is skippable — the scan in particular gates everything after it.',
    )
    this.name = 'PipelineOrderError'
    this.attempted = attempted
    this.due = due
  }
}

/**
 * What is due for this asset — or why nothing is.
 *
 * The halts are checked before the walk, so a terminal state stays terminal no
 * matter which facts were written afterwards. That ordering matters: an asset
 * marked `infected` that somehow also has a `cleanKey` must still read as
 * halted, because the safe answer to contradictory evidence about malware is
 * the pessimistic one.
 */
export function nextStep(facts: PipelineFacts): PipelineProgress {
  if (facts.scanStatus === 'infected') {
    return halted({
      code: PIPELINE_HALT_CODES.INFECTED,
      at: 'scan_for_malware',
      problem: 'This file did not pass our security scan, so we cannot use it.',
      remedy:
        'This usually means the file was damaged or came from an unsafe source rather than that ' +
        'anything is wrong with your photograph. Try uploading it again straight from your phone ' +
        "or camera roll. If it happens twice, use a different photograph and we'll look into it.",
    })
  }

  if (facts.moderationStatus === 'rejected') {
    return halted({
      code: PIPELINE_HALT_CODES.MODERATION_REJECTED,
      at: 'pre_moderate',
      problem: 'We are not able to print this image.',
      remedy:
        'Please choose a different photograph. If you believe this is a mistake, reply to your ' +
        'order email and a person will look at it.',
    })
  }

  if (facts.quarantineKey === null) return awaiting('receive_upload')
  if (facts.detectedMimeType === null) return awaiting('verify_content')
  if (facts.scanStatus !== 'clean') return awaiting('scan_for_malware')
  if (facts.cleanKey === null) return awaiting('strip_exif')
  if (facts.dimensions === null) return awaiting('measure')
  if (facts.moderationStatus === 'pending') return awaiting('pre_moderate')
  if (facts.derivatives === null) return awaiting('generate_derivatives')
  if (facts.retainUntil === null) return awaiting('schedule_retention')

  return { kind: 'complete' }
}

/**
 * Is this asset finished with the pipeline and usable?
 *
 * `flagged` counts as usable **on purpose** (C3): the customer may keep
 * configuring and may add the item to a cart, and a person decides in the
 * proofing queue before anything is printed. Blocking the cart on a classifier's
 * suspicion would let a false positive silently end a sale, and §30.4 puts the
 * decision with a human.
 */
export function isReady(facts: PipelineFacts): boolean {
  return nextStep(facts).kind === 'complete'
}

/* ========================================================================== *
 * RECORDING A STEP
 * ========================================================================== */

/**
 * One result per step, discriminated by the step it belongs to.
 *
 * The payload of each variant is precisely the fact that step establishes —
 * which is why `recordStep` below has no way to write a fact belonging to a
 * different step, even by accident.
 */
export type PipelineStepResult =
  | { readonly step: 'receive_upload'; readonly quarantineKey: string; readonly byteSize: number }
  | { readonly step: 'verify_content'; readonly declaredType: string; readonly leadingBytes: Uint8Array; readonly byteSize: number }
  | { readonly step: 'scan_for_malware'; readonly infected: boolean }
  | { readonly step: 'strip_exif'; readonly cleanKey: string }
  | { readonly step: 'measure'; readonly widthPx: number; readonly heightPx: number }
  | { readonly step: 'pre_moderate'; readonly verdict: ModerationVerdict }
  | { readonly step: 'generate_derivatives'; readonly previewKey: string; readonly printMasterKey: string }
  | { readonly step: 'schedule_retention'; readonly retainUntil: string }

/**
 * Fold a step's result into the facts.
 *
 * Returns new facts rather than mutating, so a driver that fails to persist has
 * not already changed the object it was about to write — and so a test can
 * replay a pipeline as a `reduce`.
 *
 * @throws {PipelineOrderError} when `result.step` is not the step that is due.
 */
export function recordStep(facts: PipelineFacts, result: PipelineStepResult): PipelineFacts {
  const progress = nextStep(facts)

  if (progress.kind !== 'awaiting' || progress.step !== result.step) {
    throw new PipelineOrderError(
      result.step,
      progress.kind === 'awaiting' ? progress.step : null,
    )
  }

  switch (result.step) {
    case 'receive_upload':
      return { ...facts, quarantineKey: result.quarantineKey }

    case 'verify_content': {
      /*
       * The same `decideUpload` the signing endpoint ran, and the same one the
       * browser ran before that — but this is the call that counts, because it
       * is the only one with the bytes. §14.4 step 2's "by inspecting the file"
       * is this line and nothing else.
       *
       * A refusal here is not recorded as a fact; it is thrown back to the
       * driver as a halt, because a file whose contents contradict its
       * declaration has nothing further worth doing to it.
       */
      const decision = decideUpload({
        declaredType: result.declaredType,
        byteSize: result.byteSize,
        bytes: result.leadingBytes,
      })

      if (!decision.ok) throw new ContentRefusedError(decision.refusal)

      return { ...facts, detectedMimeType: decision.mimeType }
    }

    case 'scan_for_malware':
      return { ...facts, scanStatus: result.infected ? 'infected' : 'clean' }

    case 'strip_exif':
      return { ...facts, cleanKey: result.cleanKey }

    case 'measure': {
      if (
        !Number.isInteger(result.widthPx) ||
        !Number.isInteger(result.heightPx) ||
        result.widthPx <= 0 ||
        result.heightPx <= 0
      ) {
        // Zero is not a small image; it is a decoder that gave up. Recording it
        // would put a file through moderation and derivative generation that
        // nothing can actually read, and then fail per-area resolution checks
        // with a message about print quality rather than about a broken file.
        throw new UnreadableAssetError(result.widthPx, result.heightPx)
      }
      return { ...facts, dimensions: { widthPx: result.widthPx, heightPx: result.heightPx } }
    }

    case 'pre_moderate':
      return { ...facts, moderationStatus: moderationStatusFor(result.verdict) }

    case 'generate_derivatives':
      return {
        ...facts,
        derivatives: { previewKey: result.previewKey, printMasterKey: result.printMasterKey },
      }

    case 'schedule_retention':
      return { ...facts, retainUntil: result.retainUntil }
  }
}

/**
 * Step 2 refused the stored bytes.
 *
 * Carries the full `UploadRefusal` — problem and remedy both — so the driver can
 * put §33.2's message in front of the customer without inventing one. The
 * customer is standing in the studio watching a spinner; "we could not use that
 * file" with no next action is the worst thing to show them.
 */
export class ContentRefusedError extends Error {
  readonly refusal: UploadRefusal

  constructor(refusal: UploadRefusal) {
    super(refusal.problem)
    this.name = 'ContentRefusedError'
    this.refusal = refusal
  }
}

/** Step 5 could not get dimensions out of the file. */
export class UnreadableAssetError extends Error {
  constructor(widthPx: number, heightPx: number) {
    super(
      `The image decoded to ${String(widthPx)}×${String(heightPx)}, which is not a readable size. ` +
        'The file passed content sniffing but could not be decoded.',
    )
    this.name = 'UnreadableAssetError'
  }
}

/**
 * The halt a `ContentRefusedError` becomes.
 *
 * Separate from the error so the driver decides when a thrown refusal becomes a
 * persisted terminal state — the two are not the same moment, and the write can
 * fail.
 */
export function haltForContentRefusal(refusal: UploadRefusal): PipelineHalt {
  return {
    code: PIPELINE_HALT_CODES.CONTENT_REFUSED,
    at: 'verify_content',
    problem: refusal.problem,
    remedy: refusal.remedy,
  }
}

/** The halt an `UnreadableAssetError` becomes. */
export function haltForUnreadable(): PipelineHalt {
  return {
    code: PIPELINE_HALT_CODES.UNREADABLE,
    at: 'measure',
    problem: 'We could not open this image.',
    remedy:
      'The file may have been cut short while uploading. Try again on a stronger connection, or ' +
      'send a different copy of the photograph.',
  }
}

/**
 * Step 7 needs a transcoder this deployment does not have.
 *
 * Reached only for HEIC/HEIF, and only until OQ23 is settled — the codec is a
 * dependency (`libheif`, or `sharp` built with HEIF support) and HEVC is
 * patent-encumbered, which is a licensing question worth answering before launch
 * rather than after.
 */
export function haltForMissingTranscoder(mimeType: string): PipelineHalt {
  return {
    code: PIPELINE_HALT_CODES.TRANSCODE_UNAVAILABLE,
    at: 'generate_derivatives',
    problem: 'We cannot yet read photographs saved in your phone’s HEIC format.',
    remedy:
      'On an iPhone, open Settings → Camera → Formats and choose "Most Compatible", then take or ' +
      're-save the photograph and upload it again. Sharing the photo to yourself through WhatsApp ' +
      'also converts it. ' +
      `(Detected format: ${mimeType}.)`,
  }
}

/**
 * Can step 7 run on this asset with the transcoders available?
 *
 * Asked by the driver before it calls the derivative port, so the refusal is a
 * halt with a remedy rather than an exception from a renderer that was handed
 * bytes it could not open.
 */
export function needsTranscoder(facts: PipelineFacts): boolean {
  return facts.detectedMimeType !== null && requiresTranscode(facts.detectedMimeType)
}

/* ========================================================================== *
 * REPORTING
 * ========================================================================== */

/**
 * How far along, as a fraction — for the studio's progress indicator.
 *
 * Counted from the step that is due rather than from a stored counter, for the
 * same reason the rest of this file works that way: a counter is a second
 * source of truth about progress, and it is the one that gets out of step.
 */
export function stepsCompleted(facts: PipelineFacts): number {
  const progress = nextStep(facts)
  if (progress.kind === 'complete') return PIPELINE_STEPS.length
  if (progress.kind === 'halted') return PIPELINE_STEPS.indexOf(progress.halt.at)
  return PIPELINE_STEPS.indexOf(progress.step)
}

function awaiting(step: PipelineStep): PipelineProgress {
  return { kind: 'awaiting', step }
}

function halted(halt: PipelineHalt): PipelineProgress {
  return { kind: 'halted', halt }
}
