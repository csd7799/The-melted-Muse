import { MedusaError } from '@medusajs/framework/utils'
import type {
  AcceptedMimeType,
  DerivativeKind,
  ModerationVerdict,
} from '@tmm/personalisation-core'

/**
 * The four things §14.4's pipeline needs from the outside world.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY FOUR PORTS AND NOT FOUR SDK CALLS
 *
 * Every one of these is a dependency this repository does not have, and
 * `DECISIONS.md` makes adding one an explicit, approved decision rather than
 * something a scaffold does quietly. The specific gaps:
 *
 *   - **The malware scanner is G11**, an open gap: §14.4 step 3 calls the scan
 *     non-negotiable and §3.4 names ClamAV, but nothing is provisioned.
 *   - **The moderation classifier has no vendor** — I5 costs money per image,
 *     which is a decision with a bill attached.
 *   - **The image processor needs `sharp`**, and for HEIC it needs `sharp` built
 *     with HEIF support, which is patent-encumbered (OQ23).
 *   - **The object store has no provider** — the same gap `upload-signer.ts`
 *     already refuses on.
 *
 * The precedent is set twice over in this repository: `apps/workers/src/queue`
 * declares a driver port and refuses to run in production without a durable
 * one, and `apps/backend/src/api/store/uploads/upload-signer.ts` returns `null`
 * so its route can answer 503 naming the decision that has not been taken.
 * Same posture here.
 *
 * WHAT THAT BUYS, concretely: the pipeline in `@tmm/personalisation-core` is
 * fully implemented and fully tested today, the driver in `run.ts` is real, and
 * the day a provider is approved this is the file that changes. Nothing is
 * stubbed *in the middle* — the missing pieces are all at the edge, named, and
 * refused loudly.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A NOTE ON WHAT THESE PORTS ARE NOT ALLOWED TO DECIDE. None of them returns a
 * status, a verdict interpretation, or a "should we continue". They return
 * facts: bytes, dimensions, a boolean from the scanner, raw category scores from
 * the classifier. Every judgement made on those facts lives in the pure package,
 * where it is tested without a network. An adapter that decided things would be
 * an adapter that could be swapped for one that decided differently.
 *
 * @see packages/personalisation-core/src/pipeline.ts — the machine these feed
 * @see apps/backend/src/lib/asset-pipeline/run.ts — the driver that calls them
 */

/* ========================================================================== *
 * OBJECT STORE
 * ========================================================================== */

/**
 * The four buckets of §10, behind one interface.
 *
 * Keys carry their bucket as a prefix (`quarantine/`, `originals/`, `previews/`,
 * `artefacts/`) — `storageKeyFor` and `derivativeKeyFor` in
 * `@tmm/personalisation-core` are the only places those prefixes are minted, so
 * an adapter maps prefix → bucket in one function and the rest of the system
 * never names a bucket.
 */
export type ObjectStore = {
  /**
   * Does this object exist, and how large is it?
   *
   * Step 1 does not take the client's word that the upload completed. A HEAD is
   * cheap, and a `POST /complete` for an object that never arrived is otherwise
   * a pipeline run against nothing — which surfaces four steps later as an
   * unreadable file rather than as "your upload did not finish".
   */
  head(key: string): Promise<{ readonly byteSize: number } | null>

  /**
   * The first `count` bytes. **A range request, not a download.**
   *
   * `SNIFF_BYTES` is twelve. Fetching 15 MB to look at twelve of them is a
   * memory profile nobody wants on a festive evening, and it is also the shape
   * §14.4 step 1 exists to avoid — bytes flowing through the application server.
   */
  readRange(key: string, count: number): Promise<Uint8Array>

  /**
   * Delete an object.
   *
   * Called on an infected file and on a moderation rejection. Both are cases
   * where keeping the bytes is a liability rather than an asset, and §10 gives
   * the quarantine bucket a 24h lifecycle for the ones that slip through.
   */
  remove(key: string): Promise<void>
}

export const OBJECT_STORE = 'tmm_object_store'

/* ========================================================================== *
 * MALWARE SCANNER — §14.4 step 3, gap G11
 * ========================================================================== */

export type ScanResult = {
  readonly infected: boolean
  /** The signature name, when the scanner gives one. Recorded for the audit row, never shown to the customer. */
  readonly signature: string | null
}

/**
 * ClamAV, or whatever G11 settles on.
 *
 * **Must throw rather than return `{ infected: false }` when it cannot scan.**
 * That is the entire contract of this port and it is worth stating as loudly as
 * possible: a scanner that reports "clean" on a timeout converts an outage into
 * a period during which §14.4 step 3 did not happen, silently, on every upload —
 * and there is no column that would later show it. A throw is retried by the
 * driver and the asset stays `pending`, which is unusable by
 * `validateDesign`'s `ASSET_NOT_SCANNED` rule. Unavailable must look like
 * unavailable.
 */
export type MalwareScanner = {
  scan(key: string): Promise<ScanResult>
}

export const MALWARE_SCANNER = 'tmm_malware_scanner'

/* ========================================================================== *
 * IMAGE PROCESSOR — §14.4 steps 4, 5 and 7
 * ========================================================================== */

export type ImageProcessor = {
  /**
   * Step 4 — copy `from` to `to` with **all** metadata removed, GPS included.
   *
   * Two keys rather than one, because the original is never overwritten (§43.5:
   * "a remake never depends on a derived asset"). `from` is in quarantine and
   * `to` is in `originals`; the promotion out of the non-readable bucket and the
   * strip are the same operation on purpose, so there is no window in which a
   * readable copy still carries the customer's home address.
   */
  stripExif(input: { readonly from: string; readonly to: string }): Promise<void>

  /**
   * Step 5 — the real pixel dimensions, read from the file.
   *
   * Separate from `stripExif` even though a single `sharp` pipeline could do
   * both, because they answer to different steps and the machine records them
   * separately. Merging them would mean a failure in one is indistinguishable
   * from a failure in the other on retry.
   */
  measure(key: string): Promise<{ readonly widthPx: number; readonly heightPx: number }>

  /**
   * Step 7 — one derivative.
   *
   * `kind: 'preview'` is the web-sized WebP the studio and the proof render
   * from. `kind: 'print_master'` is full resolution converted to
   * `colourProfile`, and it is the only file production may consume.
   *
   * `sourceType` is the **detected** type, so an adapter knows whether it must
   * transcode first (HEIC). The driver refuses before calling this when no
   * transcoder is available — see `haltForMissingTranscoder`.
   */
  derive(input: {
    readonly from: string
    readonly to: string
    readonly kind: DerivativeKind
    readonly sourceType: AcceptedMimeType
    /** ICC profile name for the print master; ignored for the preview, which is sRGB. */
    readonly colourProfile: string
  }): Promise<void>
}

export const IMAGE_PROCESSOR = 'tmm_image_processor'

/* ========================================================================== *
 * MODERATION CLASSIFIER — §14.4 step 6, improvement I5
 * ========================================================================== */

/**
 * The vendor call behind step 6.
 *
 * Returns raw category scores and **makes no decision** — `moderationStatusFor`
 * in `@tmm/personalisation-core` owns every threshold, so changing vendors
 * cannot move one. See that file's header for why the policy is asymmetric.
 *
 * Unlike the scanner, this one is allowed to *report* failure rather than throw:
 * `classifierUnavailable(provider)` is a first-class verdict that resolves to
 * `flagged`, and a person then looks. The difference is deliberate — an
 * unscanned file must not be usable at all, whereas an unscreened one is exactly
 * what the human queue is for.
 */
export type ModerationClassifier = {
  classify(key: string): Promise<ModerationVerdict>
}

export const MODERATION_CLASSIFIER = 'tmm_moderation_classifier'

/* ========================================================================== *
 * RESOLUTION
 * ========================================================================== */

export type AssetPipelinePorts = {
  readonly store: ObjectStore
  readonly scanner: MalwareScanner
  readonly processor: ImageProcessor
  readonly classifier: ModerationClassifier
}

/** Registration key → the roadmap item or gap that has to be settled first. */
const PORT_REGISTRY = {
  [OBJECT_STORE]: 'an object storage provider (the same gap `upload-signer.ts` refuses on)',
  [MALWARE_SCANNER]: 'gap G11 — §14.4 step 3 names the scan non-negotiable; §3.4 suggests ClamAV',
  [IMAGE_PROCESSOR]: '`sharp` (with HEIF support for HEIC — OQ23, patent-encumbered)',
  [MODERATION_CLASSIFIER]: 'improvement I5 — a moderation vendor, priced per image',
} as const

/**
 * Which of the four are not bound.
 *
 * Returns names rather than throwing so the drainer can log a single accurate
 * line at boot — "the pipeline cannot run, here is what is missing" — instead of
 * failing once per asset per minute with the same message.
 */
export function missingPorts(scope: { resolve: <T>(key: string) => T }): readonly string[] {
  return Object.keys(PORT_REGISTRY).filter((key) => tryResolve(scope, key) === null)
}

/**
 * All four, or `null`.
 *
 * All-or-nothing on purpose. A pipeline with a store and a scanner but no
 * classifier could technically run five steps and stop, and that is the worst
 * available outcome: assets accumulate half-processed, in a state no queue
 * reports on, and the partial success looks like progress. Refusing the whole
 * run keeps every asset at step 1 with an obvious reason.
 */
export function resolveAssetPipelinePorts(scope: {
  resolve: <T>(key: string) => T
}): AssetPipelinePorts | null {
  const store = tryResolve<ObjectStore>(scope, OBJECT_STORE)
  const scanner = tryResolve<MalwareScanner>(scope, MALWARE_SCANNER)
  const processor = tryResolve<ImageProcessor>(scope, IMAGE_PROCESSOR)
  const classifier = tryResolve<ModerationClassifier>(scope, MODERATION_CLASSIFIER)

  if (store === null || scanner === null || processor === null || classifier === null) {
    return null
  }

  return { store, scanner, processor, classifier }
}

/**
 * The message returned when the pipeline cannot run.
 *
 * Names each missing piece and what has to be decided for it, because "storage
 * unavailable" trains whoever reads it to retry, and none of these is fixed by
 * retrying.
 */
export function pipelineNotConfigured(missing: readonly string[]): MedusaError {
  const reasons = missing
    .map((key) => `  · \`${key}\` — ${PORT_REGISTRY[key as keyof typeof PORT_REGISTRY]}`)
    .join('\n')

  return new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    '§14.4\'s upload pipeline cannot run: no adapter is bound for the following, so uploads stay ' +
      'in quarantine and unscanned (which is what keeps them unusable — see `ASSET_NOT_SCANNED`).\n' +
      `${reasons}\n` +
      'Bind adapters in `medusa-config.ts` under those keys. The pipeline itself is implemented ' +
      'and tested in `@tmm/personalisation-core`; only the edges are missing.',
  )
}

function tryResolve<T>(scope: { resolve: <U>(key: string) => U }, key: string): T | null {
  try {
    return scope.resolve<T>(key) ?? null
  } catch {
    return null
  }
}
