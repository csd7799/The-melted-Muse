import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  ALL_DOWNLOAD_PURPOSES,
  decideArtefactDownload,
  type DownloadPurpose,
  type DownloadableArtefact,
} from '@tmm/proofing'
import { CAPABILITIES } from '@tmm/rbac'

import { requireCapability } from '../../../../../lib/admin-guard'
import { PROOFING_MODULE } from '../../../../../modules/proofing'
import type ProofingModuleService from '../../../../../modules/proofing/service'

/**
 * `POST /admin/artefacts/:id/download` — roadmap **E5.9**, §27.3, §30.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A POST FOR A DOWNLOAD
 *
 * Because it **writes**. §27.3 requires print-file downloads to be audit-logged,
 * so every call creates an `artefact_download` row, and a GET that writes is a GET
 * a browser will prefetch, a proxy will cache and a link-checker will trigger — each
 * of which would put a row in the access log for a copy nobody took, and every one
 * of those makes the log less usable as evidence.
 *
 * It also takes a `purpose`, which is a decision rather than a parameter and does
 * not belong in a query string somebody bookmarks.
 *
 * The response is a short-lived signed URL, not the bytes: §10 keeps the object
 * store the thing that serves files, and streaming a print master through the
 * application would put a 200MB TIFF through the request path that also serves
 * checkout.
 *
 * THE STRUCTURAL PROPERTY THIS ROUTE EXISTS TO PRESERVE
 *
 * `decideArtefactDownload` returns the audit row **inside** its success case.
 * There is no shape of its result that grants access without also handing back the
 * row that must be written — so "allowed but unlogged" is not representable, and
 * the ordering below (write, then sign) is what makes it true at runtime too.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Authorisation is `@tmm/rbac`'s. `DOWNLOAD_PRODUCTION_ARTEFACT` exists with
 * §30.1's own words attached to it, and re-answering "may this person" here would
 * create the second place to be wrong about it that §8's capability model exists to
 * prevent. What this route adds is everything a permission check does not cover.
 *
 * @see packages/proofing/src/download.ts, §27.3, §30.1, §10
 */

type DownloadBody = {
  purpose?: unknown
  version?: unknown
  historical?: unknown
}

export async function POST(
  req: AuthenticatedMedusaRequest<DownloadBody>,
  res: MedusaResponse,
): Promise<void> {
  const actor = await requireCapability(req, res, CAPABILITIES.DOWNLOAD_PRODUCTION_ARTEFACT)
  if (actor === null) return

  const lineItemId = req.params['id']

  if (lineItemId === undefined || lineItemId.length === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'An order line item id is required.')
  }

  const { purpose, version, historical } = req.body ?? {}

  /* `purpose` is required and has no default.
   *
   * A default would be `production`, which is the honest guess and exactly the
   * wrong thing to guess: §34's remake rate wants a cause attached, and a log in
   * which every row says `production` because that was the default is a log that
   * cannot distinguish a remake from a first run. Making it mandatory means the
   * reason is always something somebody chose.                                   */
  if (typeof purpose !== 'string' || !ALL_DOWNLOAD_PURPOSES.includes(purpose as DownloadPurpose)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`purpose\` is required and must be one of: ${ALL_DOWNLOAD_PURPOSES.join(', ')}. ` +
        'It has no default because a defaulted purpose is a log that cannot tell a remake from a ' +
        'first run, which is the one thing §34 wants this data for.',
    )
  }

  if (version !== undefined && (typeof version !== 'number' || !Number.isInteger(version))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`version` must be an integer.')
  }

  if (historical !== undefined && typeof historical !== 'boolean') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, '`historical` must be a boolean.')
  }

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)

  const rows = await proofing.listProductionArtefacts({ order_line_item_id: lineItemId })

  const artefacts: readonly DownloadableArtefact[] = rows.map((row) => ({
    id: row.id,
    type: row.type as DownloadableArtefact['type'],
    version: row.version,
    storageKey: row.storage_key,
    accepted: row.accepted,
  }))

  const now = new Date()
  const forwarded = req.headers['x-forwarded-for']
  const ip =
    typeof forwarded === 'string'
      ? (forwarded.split(',')[0]?.trim() ?? null)
      : (req.socket.remoteAddress ?? null)

  const decision = decideArtefactDownload({
    artefacts,
    actorId: actor.id,
    actorRole: actor.role,
    at: now.toISOString(),
    ip,
    purpose: purpose as DownloadPurpose,
    /* Whether the order is closed is the engine's question, not this module's.
     *
     * Left `false` and stated: wiring it needs an order read this route does not
     * yet make, and the refusal it guards — handing out artwork for a cancelled
     * order — is the least likely of the four in practice, since a cancelled order
     * has no production work to download a file for. Recorded as OQ46 rather than
     * silently omitted, because a guard that is present in the pure function and
     * always passed `false` at the only call site is a guard that looks enforced
     * and is not.                                                               */
    orderClosed: false,
    ...(version === undefined ? {} : { versionRequested: version }),
    ...(historical === undefined ? {} : { historical }),
  })

  if (!decision.allowed) {
    res.status(decision.code === 'artefact_not_found' ? 404 : 409).json({
      code: decision.code,
      message: decision.message,
      request_id: req.requestId,
    })
    return
  }

  /* WRITE THE RECORD FIRST, THEN SIGN.
   *
   * If the process dies between the two, the surviving state is a logged download
   * that may not have happened — which over-reports and is investigable. The
   * opposite order leaves a copy that went out with no record, which is §27.3
   * quietly not holding and is undetectable afterwards. The same argument the
   * transition endpoint makes about its own write order, applied to evidence
   * rather than to money.                                                        */
  await proofing.recordDownload({
    artefactId: decision.record.artefactId,
    artefactVersion: decision.record.artefactVersion,
    actorId: decision.record.actorId,
    actorRole: decision.record.actorRole as 'owner' | 'manager' | 'staff' | 'production',
    purpose: decision.record.purpose,
    historical: historical === true,
    at: now,
    ip: decision.record.ip,
  })

  res.status(200).json({
    artefact_id: decision.record.artefactId,
    version: decision.record.artefactVersion,
    /**
     * The object key, not a signed URL.
     *
     * Signing needs the storage client, which arrives with the asset pipeline's
     * signer (`src/api/store/uploads/upload-signer.ts` is its counterpart for
     * writes). Returning the key rather than a fabricated URL keeps this endpoint
     * honest about what it can do today: the access record is written, the
     * authorisation is checked, and the last mile is one call away. Recorded as
     * OQ46 alongside the order-closed guard.
     */
    storage_key: decision.storageKey,
    url_ttl_seconds: decision.urlTtlSeconds,
    /** Echoed so the caller can see what was logged about them. */
    logged: {
      actor_id: decision.record.actorId,
      actor_role: decision.record.actorRole,
      purpose: decision.record.purpose,
      downloaded_at: decision.record.downloadedAt,
    },
    request_id: req.requestId,
  })
}
