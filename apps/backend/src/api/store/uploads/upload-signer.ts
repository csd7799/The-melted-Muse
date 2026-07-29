import { MedusaError } from '@medusajs/framework/utils'
import { UPLOAD_URL_TTL_SECONDS, type AcceptedMimeType } from '@tmm/personalisation-core'

/**
 * The port `POST /store/uploads/sign` signs through.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A PORT AND NOT A CALL TO AN SDK
 *
 * §14.4 step 1: "the browser uploads to object storage using a short-lived
 * signed URL. **Files never pass through the application server.**" That rules
 * out Medusa's own File Module for this path — it takes the bytes through the
 * API, which is exactly the shape the step exists to avoid, and at 15 MB a file
 * (C2) on a festive evening it is also a memory profile nobody wants.
 *
 * So the signature has to come from the storage provider directly, and no
 * storage provider is installed in this repository yet — `DECISIONS.md` makes
 * adding a dependency an explicit, approved decision rather than something a
 * scaffold does quietly.
 *
 * The precedent for this shape is already here: `apps/workers/src/queue`
 * declares a driver port, ships an in-memory driver, and **refuses to start in
 * production** rather than silently holding queued work in a heap. Same posture:
 * a named port, an honest refusal, and one file to write when the provider is
 * approved.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT A REAL ADAPTER MUST DO, so the next person does not have to re-derive it:
 *
 *   - Sign a PUT for exactly `key`, with `Content-Type` **and `Content-Length`
 *     bound into the signature**. Binding the length is what stops a signed URL
 *     for a 2 MB upload being reused for a 2 GB one, which is a storage bill
 *     rather than a vulnerability, but it is the customer's URL doing it.
 *   - Expire in `UPLOAD_URL_TTL_SECONDS`.
 *   - Write into the `quarantine/` prefix, which must not be publicly readable:
 *     step 3 scans before anything is "ever served or opened by staff".
 *   - Return no credentials of any kind in the response body (§43.4).
 */
export type SignedUpload = {
  readonly uploadUrl: string
  readonly expiresAt: Date
}

export type UploadSigner = {
  sign(input: {
    readonly key: string
    readonly contentType: AcceptedMimeType
    readonly byteSize: number
  }): Promise<SignedUpload>
}

/** Registration key, so an approved adapter can be bound in `medusa-config.ts`. */
export const UPLOAD_SIGNER = 'tmm_upload_signer'

/**
 * Resolve the configured signer, or refuse.
 *
 * Returns `null` rather than throwing so the caller can answer 503 with a
 * message naming what is missing — a `TypeError` from an unresolved container
 * key would surface as a 500 that reads like a bug in the request.
 */
export function resolveUploadSigner(scope: {
  resolve: <T>(key: string) => T
}): UploadSigner | null {
  try {
    return scope.resolve<UploadSigner>(UPLOAD_SIGNER) ?? null
  } catch {
    return null
  }
}

/**
 * The message returned when nothing is bound.
 *
 * Deliberately specific. A generic "storage unavailable" trains whoever reads it
 * to retry; this names the decision that has not been taken.
 */
export function noSignerConfigured(): MedusaError {
  return new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    'No upload signer is configured, so direct-to-storage uploads cannot be issued. ' +
      '§14.4 step 1 requires the browser to upload straight to object storage with a short-lived ' +
      'signed URL — files must never pass through this server — and no storage provider has been ' +
      'approved yet (see DECISIONS.md). Bind an adapter under `tmm_upload_signer` to enable this ' +
      `endpoint; the URL it returns must expire in ${UPLOAD_URL_TTL_SECONDS}s and must write into ` +
      'the non-public `quarantine/` prefix.',
  )
}
