import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  UPLOAD_URL_TTL_SECONDS,
  decideUpload,
  storageKeyFor,
  type AcceptedMimeType,
} from '@tmm/personalisation-core'

import { PERSONALISATION_MODULE } from '../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../modules/personalisation/service'
import { noSignerConfigured, resolveUploadSigner } from '../upload-signer'

/**
 * `POST /store/uploads/sign` — §14.4 step 1.
 *
 * > "The browser uploads to object storage using a short-lived signed URL.
 * >  **Files never pass through the application server.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ENDPOINT IS A GATE, AND IT IS NOT THE ONLY ONE
 *
 * It refuses a file that is too large or of the wrong type **before** the
 * customer spends four minutes uploading it on a mobile connection. That is the
 * courtesy half.
 *
 * The enforcement half happens after the bytes land: step 2 re-runs
 * `decideUpload` against the **actual first bytes** of the stored object, and
 * that is the check that counts. Everything this endpoint is told —
 * `content_type`, `byte_size` — is supplied by the client and is therefore a
 * claim, not a fact. §14.4 says it in as many words: "content type verified by
 * inspecting the file, not by trusting the extension."
 *
 * So the row this creates starts at `scan_status: 'pending'`, and nothing may
 * use it until the pipeline has looked at it. The constraint engine's
 * `ASSET_NOT_SCANNED` violation is what enforces that downstream.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * RATE LIMITING IS NOT IMPLEMENTED HERE. The contract marks this endpoint
 * "Public, rate-limited" and publishes a 429, and §30.1 requires it. There is no
 * rate limiter in this repository yet — it needs Redis and a dependency, which
 * `DECISIONS.md` makes an approved decision. Recorded as **OQ22** rather than
 * left to be discovered: an unauthenticated endpoint that mints storage
 * signatures is the one on this surface that most wants a limit, because each
 * call costs a database row and a signature whether or not a file follows.
 *
 * @see packages/contracts/openapi.yaml — the published contract
 * @see packages/personalisation-core/src/upload.ts — the policy, tested as an attack list
 */

type SignBody = {
  content_type?: unknown
  byte_size?: unknown
}

export async function POST(req: MedusaRequest<SignBody>, res: MedusaResponse): Promise<void> {
  const contentType = req.body?.content_type
  const byteSize = req.body?.byte_size

  if (typeof contentType !== 'string') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`content_type` is required.')
  }
  if (typeof byteSize !== 'number') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`byte_size` is required.')
  }

  /* ── §14.4 step 2, the early half ──────────────────────────────────────── */

  const decision = decideUpload({ declaredType: contentType, byteSize })

  if (!decision.ok) {
    // 422 with the problem and the remedy, per the contract and §33.2. The
    // studio renders `remedy` next to the file picker — "your iPhone is saving
    // HEIC, here is the setting" is thirty seconds of work for the customer,
    // where "unsupported file" is a support ticket.
    res.status(422).json({
      code: decision.refusal.code,
      message: decision.refusal.problem,
      remedy: decision.refusal.remedy,
      request_id: req.requestId,
    })
    return
  }

  /* ── The signer ────────────────────────────────────────────────────────── */

  const signer = resolveUploadSigner(req.scope)

  if (signer === null) {
    // 503, not 500: nothing is broken, a decision has not been taken. The
    // message names it. See `noSignerConfigured`.
    const error = noSignerConfigured()
    res.status(503).json({
      code: 'upload_signer_not_configured',
      message: error.message,
      request_id: req.requestId,
    })
    return
  }

  /* ── The asset row, created before the file exists ─────────────────────── */

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  /*
   * Created now, deliberately, rather than after the upload completes.
   *
   * The id has to be in the signed key — §14.4's storage keys carry nothing the
   * customer supplied — so it must exist before the URL is signed. The cost is
   * that an abandoned upload leaves a row with no object behind it; the benefit
   * is that every signed URL is traceable to a row from the moment it is issued,
   * which is what makes "what did we hand out, and did anything arrive?"
   * answerable at all.
   *
   * `width_px`/`height_px` are 1 rather than 0 because the column refuses
   * non-positive dimensions, and that constraint is right — a zero would mean
   * the pipeline read the file and found nothing. These are placeholders
   * overwritten by step 5 with the real dimensions read from the bytes; until
   * then `scan_status: 'pending'` is what keeps the row unusable.
   */
  const [asset] = await personalisation.createDesignAssets([
    {
      design_id: null,
      original_url: '',
      width_px: 1,
      height_px: 1,
      byte_size: byteSize,
      // Kept so §14.4 step 2 can *contradict* it against the stored bytes. The
      // declaration and the file disagreeing is the interesting half of that
      // step — it is the renamed-file case, and it is the stored-XSS one.
      declared_mime_type: decision.mimeType,
      detected_mime_type: null,
      scan_status: 'pending' as const,
      moderation_status: 'pending' as const,
      exif_stripped: false,
    },
  ])

  if (asset === undefined) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      'The asset insert returned no row.',
    )
  }

  // `quarantine/`, never `originals/`. §14.4 step 3 scans "before it is ever
  // served or opened by staff", and the prefix is what makes that enforceable
  // by bucket policy rather than by remembering.
  const key = storageKeyFor({
    assetId: asset.id,
    mimeType: decision.mimeType as AcceptedMimeType,
    prefix: 'quarantine',
  })

  /*
   * The key is written back, and it has to be.
   *
   * It was previously computed here, handed to the signer, and dropped — the
   * row kept `original_url: ''`. That reads as a cosmetic omission and is not:
   * the storage key is built from this row's id, so it cannot be known before
   * the insert, and if it is not written after the insert then **nothing in the
   * system can find the object the URL was signed for.** §14.4's remaining seven
   * steps all operate on that key. So does the retention sweep, and so does the
   * question "we handed out a signature — did anything arrive?"
   *
   * `received_at` stays null. A key means a URL was issued; step 1 is the
   * arrival, confirmed by a HEAD against the store rather than by the client.
   */
  await personalisation.updateDesignAssets({ id: asset.id, original_url: key })

  const signed = await signer.sign({
    key,
    contentType: decision.mimeType as AcceptedMimeType,
    byteSize,
  })

  res.status(200).json({
    upload_url: signed.uploadUrl,
    asset_id: asset.id,
    expires_at: signed.expiresAt.toISOString(),
  })
}

/**
 * Anything else on this path is a 405 rather than a 404.
 *
 * A published contract endpoint answering 404 is precisely the conclusion
 * §43.4's divergence rule exists to prevent someone drawing.
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader('Allow', 'POST')
  res.status(405).json({
    code: 'method_not_allowed',
    message: `Request a signed upload with POST. URLs expire after ${UPLOAD_URL_TTL_SECONDS}s.`,
  })
}
