import {
  SNIFF_BYTES,
  decideUpload,
  type UploadRefusal,
} from '@tmm/personalisation-core';

/**
 * The browser's half of §14.4 — sign, PUT, report, watch.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT SNIFFS THE FILE BEFORE IT UPLOADS IT, AND THAT IS A COURTESY, NOT A CONTROL
 *
 * `decideUpload` runs here on the first twelve bytes of the chosen file — the
 * same function the signing endpoint runs on the claim and the pipeline runs on
 * the stored object. Three calls, one implementation (**I3**).
 *
 * The point of this one is *time*. A 15 MB upload on a slow Indian mobile
 * connection is around four minutes; discovering at the end of it that the file
 * was a renamed screenshot is four minutes of a customer's evening. Refusing in
 * the file picker costs nothing and says why.
 *
 * **None of it is trusted.** §27.2's rule is unconditional and §14.4 step 2
 * re-runs the identical check against the bytes that actually landed. Anyone can
 * skip this function by calling the endpoint directly; nothing downstream cares.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE PUT GOES TO OBJECT STORAGE, NOT TO US (§14.4 step 1). "Files never pass
 * through the application server." The signed URL binds the content type and the
 * length, so this cannot upload something other than what it asked for.
 *
 * @see packages/personalisation-core/src/upload.ts — the shared policy
 * @see packages/contracts/openapi.yaml — the three endpoints
 */

/** Where the browser talks to the backend. Public by necessity — it is a browser call. */
function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['NEXT_PUBLIC_MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY'],
  };
}

function headers(): Record<string, string> {
  const { key } = backend();
  return {
    'content-type': 'application/json',
    ...(key === undefined ? {} : { 'x-publishable-api-key': key }),
  };
}

/** What the studio shows while §14.4's eight steps run. Mirrors `UploadStatus`. */
export interface UploadProgress {
  readonly assetId: string;
  readonly state: 'processing' | 'ready' | 'blocked';
  readonly stepsCompleted: number;
  readonly stepsTotal: number;
  /** §33.2 — both present on `blocked`, both null otherwise. */
  readonly problem: string | null;
  readonly remedy: string | null;
  readonly widthPx: number | null;
  readonly heightPx: number | null;
}

export type UploadOutcome =
  | { readonly kind: 'refused'; readonly refusal: UploadRefusal }
  | { readonly kind: 'settled'; readonly progress: UploadProgress; readonly objectUrl: string };

/**
 * Run one file through the pipeline and report back as it goes.
 *
 * `onProgress` is called on every poll so the studio can show a determinate bar
 * over §14.4's eight steps. A determinate bar is not decoration here: uploads on
 * a slow connection take long enough that "is this stuck?" is a real question,
 * and the honest answer decides whether the customer waits or reloads and starts
 * again.
 */
export async function uploadForArea(input: {
  readonly file: File;
  readonly onProgress: (progress: UploadProgress) => void;
  readonly signal?: AbortSignal;
}): Promise<UploadOutcome> {
  const { file, onProgress, signal } = input;

  /* ── The courtesy check ─────────────────────────────────────────────────── */

  const leading = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());

  const decision = decideUpload({
    declaredType: file.type,
    byteSize: file.size,
    bytes: leading,
  });

  if (!decision.ok) {
    return { kind: 'refused', refusal: decision.refusal };
  }

  /* ── Step 1: a signature ────────────────────────────────────────────────── */

  const { url } = backend();

  const signResponse = await fetch(`${url}/store/uploads/sign`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ content_type: decision.mimeType, byte_size: file.size }),
    ...(signal === undefined ? {} : { signal }),
  });

  if (signResponse.status === 422) {
    // The server refused for a reason the browser's copy of the policy did not
    // catch — a stale bundle, or a rule tightened since this page loaded. Its
    // answer wins, and it already carries §33.2's pair.
    const body = (await signResponse.json()) as {
      code: string;
      message: string;
      remedy: string;
    };
    return {
      kind: 'refused',
      refusal: {
        code: body.code as UploadRefusal['code'],
        problem: body.message,
        remedy: body.remedy,
      },
    };
  }

  if (!signResponse.ok) {
    throw new UploadTransportError(`Could not start the upload (${String(signResponse.status)}).`);
  }

  const signed = (await signResponse.json()) as { upload_url: string; asset_id: string };

  /* ── The PUT, straight to storage ───────────────────────────────────────── */

  const put = await fetch(signed.upload_url, {
    method: 'PUT',
    // The signature binds this exact type. Sending anything else fails at the
    // provider rather than storing a mislabelled object.
    headers: { 'content-type': decision.mimeType },
    body: file,
    ...(signal === undefined ? {} : { signal }),
  });

  if (!put.ok) {
    throw new UploadTransportError(
      `The upload did not complete (${String(put.status)}). The signed link may have expired.`,
    );
  }

  /* ── Tell the server, then watch ────────────────────────────────────────── */

  /*
   * A hint, not evidence — the endpoint says so and the pipeline confirms the
   * object with storage itself. A failure here is therefore not fatal: the
   * scheduled drainer picks the asset up within a minute regardless, so this is
   * swallowed rather than surfaced as an error the customer can do nothing about.
   */
  const complete = await fetch(
    `${url}/store/uploads/${encodeURIComponent(signed.asset_id)}/complete`,
    { method: 'POST', headers: headers(), ...(signal === undefined ? {} : { signal }) },
  ).catch(() => null);

  if (complete !== null && complete.ok) {
    onProgress(toProgress(signed.asset_id, await complete.json()));
  }

  const progress = await pollUntilSettled({
    assetId: signed.asset_id,
    onProgress,
    ...(signal === undefined ? {} : { signal }),
  });

  return {
    kind: 'settled',
    progress,
    // Held by the caller for the preview, and revoked when the area changes.
    // See `Preview`'s `imagePreviews` for why the customer's own copy is the
    // right thing to show.
    objectUrl: URL.createObjectURL(file),
  };
}

/**
 * Poll `/status` until the pipeline settles.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CEILING ON THE WAIT, NOT AN UNBOUNDED LOOP
 *
 * The pipeline can legitimately take a while — a ClamAV round trip and a vendor
 * moderation call — but it can also stall on a transient failure and sit on a
 * backoff. A loop with no ceiling leaves the customer watching a bar that never
 * moves, with no way to tell the difference.
 *
 * At the ceiling this stops polling and returns the last known progress. The
 * studio then says the photograph is still being checked and that they can carry
 * on — which is true: the asset is still in the drainer's queue, the design can
 * be saved without it, and the constraint engine's `ASSET_NOT_SCANNED` is what
 * stops an unfinished one reaching a cart.
 * ─────────────────────────────────────────────────────────────────────────────
 */
async function pollUntilSettled(input: {
  readonly assetId: string;
  readonly onProgress: (progress: UploadProgress) => void;
  readonly signal?: AbortSignal;
}): Promise<UploadProgress> {
  const { url } = backend();
  let last: UploadProgress = {
    assetId: input.assetId,
    state: 'processing',
    stepsCompleted: 0,
    stepsTotal: PIPELINE_STEP_COUNT,
    problem: null,
    remedy: null,
    widthPx: null,
    heightPx: null,
  };

  for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
    await delay(POLL_INTERVAL_MS, input.signal);

    const response = await fetch(
      `${url}/store/uploads/${encodeURIComponent(input.assetId)}/status`,
      { headers: headers(), ...(input.signal === undefined ? {} : { signal: input.signal }) },
    );

    if (!response.ok) continue;

    last = toProgress(input.assetId, await response.json());
    input.onProgress(last);

    if (last.state !== 'processing') return last;
  }

  return last;
}

/**
 * Two seconds, sixty times — two minutes.
 *
 * The interval is the studio's rate-limit budget divided by a comfortable margin
 * (`/store/uploads/:id/status` allows 180 a minute), and two minutes is well past
 * any healthy run of the pipeline. Both are stated here rather than inlined so
 * the relationship to the limit is visible from one place.
 */
const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 60;

/** §14.4 has eight steps. Published by the contract; mirrored for the initial state only. */
const PIPELINE_STEP_COUNT = 8;

function toProgress(assetId: string, body: unknown): UploadProgress {
  const raw = body as {
    state?: string;
    steps_completed?: number;
    steps_total?: number;
    problem?: string | null;
    remedy?: string | null;
    width_px?: number | null;
    height_px?: number | null;
  };

  return {
    assetId,
    state:
      raw.state === 'ready' || raw.state === 'blocked'
        ? raw.state
        : // Anything unrecognised reads as still working, never as ready. A
          // future state this bundle does not know about must not be able to
          // unlock the cart.
          'processing',
    stepsCompleted: raw.steps_completed ?? 0,
    stepsTotal: raw.steps_total ?? PIPELINE_STEP_COUNT,
    problem: raw.problem ?? null,
    remedy: raw.remedy ?? null,
    widthPx: raw.width_px ?? null,
    heightPx: raw.height_px ?? null,
  };
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

/**
 * The upload failed for a reason that is ours, not the customer's.
 *
 * Distinct from an `UploadRefusal`, which is a fact about their file and carries
 * a remedy they can act on. This one carries an apology and a retry, and the two
 * must not be shown in the same voice — telling someone their photograph is
 * unsuitable because our storage returned a 503 is both wrong and unfixable
 * from their side.
 */
export class UploadTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadTransportError';
  }
}
