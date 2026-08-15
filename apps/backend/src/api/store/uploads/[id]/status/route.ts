import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'

import { PERSONALISATION_MODULE } from '../../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../../modules/personalisation/service'
import { factsFromRow, type AssetRow } from '../../../../../lib/asset-pipeline/facts'
import { uploadStatusBody } from '../../asset-status'

/**
 * `GET /store/uploads/{id}/status` — how far through §14.4's eight steps.
 *
 * The studio polls this while the customer waits. What it returns is built by
 * allow-list and deliberately narrow — see `asset-status.ts` for what is left
 * out and why, because on a public endpoint keyed only by an asset id that list
 * is the security posture.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SEPARATE PATH SEGMENT AND NOT `GET /store/uploads/{id}`
 *
 * Because `/store/uploads/sign` already exists, and `{id}` would match it. That
 * is not a routing curiosity — the rate limits in `lib/rate-limit.ts` are keyed
 * by matcher, so an `{id}` route would have every signature request also consume
 * the polling budget, and the two have limits that differ by an order of
 * magnitude on purpose: signing mints a storage credential and is limited hard,
 * polling is a read the studio performs every couple of seconds.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO CACHING. `Cache-Control: no-store`, because the entire value of this
 * response is that it is current — a cached "processing" is a studio that never
 * notices the upload finished, and §15's CDN sits in front of everything.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const assetId = req.params['id']

  if (typeof assetId !== 'string' || assetId === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'An asset id is required.')
  }

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)
  const [asset] = await personalisation.listDesignAssets({ id: [assetId] })

  if (asset === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Upload \`${assetId}\` does not exist.`)
  }

  const row = asset as unknown as AssetRow

  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json(
    uploadStatusBody({
      assetId,
      facts: factsFromRow(row),
      haltProblem: row.halt_problem,
      haltRemedy: row.halt_remedy,
    }),
  )
}
