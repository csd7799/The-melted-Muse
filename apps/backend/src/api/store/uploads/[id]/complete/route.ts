import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'

import { PERSONALISATION_MODULE } from '../../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../../modules/personalisation/service'
import { factsFromRow, type AssetRow } from '../../../../../lib/asset-pipeline/facts'
import { uploadStatusBody } from '../../asset-status'

/**
 * `POST /store/uploads/{id}/complete` — the browser says the upload finished.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS ENDPOINT EXISTS AT ALL, GIVEN THAT IT IS NOT BELIEVED
 *
 * §14.4 step 1 has the browser PUT straight to object storage, so the
 * application server never sees the bytes and never sees the upload complete.
 * Something has to start the remaining seven steps.
 *
 * The alternatives are worse. A storage event notification is a provider
 * binding this repository does not have and cannot have until one is approved.
 * Polling every quarantine object is a bucket listing on a timer. A call from
 * the party that just finished the PUT is the cheapest signal available, and it
 * arrives at exactly the right moment.
 *
 * **It is a hint, not evidence.** Nothing here trusts it: the endpoint marks the
 * asset due and returns, and step 1 in the pipeline then asks *storage* whether
 * an object exists. A `/complete` for a file that never arrived costs one HEAD
 * and a retry, and the asset is swept by retention if nothing ever shows up.
 * A `/complete` that never comes is caught by the drainer, which picks up any
 * asset whose signature was issued and whose pipeline has not finished.
 *
 * So this endpoint's honest description is: it makes the common case fast. The
 * correctness comes from the two mechanisms behind it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * 202, NOT 200. The work has been accepted, not done — the scan alone is a
 * ClamAV round trip and moderation is a vendor call. The studio polls
 * `GET /store/uploads/{id}/status` and shows a determinate progress bar over
 * §14.4's eight steps while it waits.
 *
 * @see packages/contracts/openapi.yaml
 * @see apps/backend/src/jobs/asset-pipeline.ts — the drainer that actually runs it
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const assetId = req.params['id']

  if (typeof assetId !== 'string' || assetId === '') {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'An asset id is required.')
  }

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)
  const [asset] = await personalisation.listDesignAssets({ id: [assetId] })

  if (asset === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Upload \`${assetId}\` does not exist. Request a signed URL from /store/uploads/sign first.`,
    )
  }

  const row = asset as unknown as AssetRow

  /*
   * Due now, and the backoff is cleared.
   *
   * Clearing `pipeline_next_attempt_at` rather than leaving it is the point of
   * writing anything here: an asset that failed a step half an hour ago is
   * sitting on a backoff, and a customer who just re-uploaded should not wait
   * out a delay earned by the previous attempt. The attempt *count* is not
   * reset — a file that has failed six times has still failed six times, and
   * losing that would let a genuinely broken asset retry forever.
   *
   * A halted asset is left alone. `halt_code` is terminal by design, and a
   * `/complete` cannot un-refuse an infected file.
   */
  if (row.halt_code === null) {
    await personalisation.updateDesignAssets({
      id: assetId,
      pipeline_next_attempt_at: null,
    })
  }

  res.status(202).json(
    uploadStatusBody({
      assetId,
      facts: factsFromRow(row),
      haltProblem: row.halt_problem,
      haltRemedy: row.halt_remedy,
    }),
  )
}

/**
 * Anything else here is a 405 rather than a 404.
 *
 * A published contract endpoint answering 404 is precisely the conclusion
 * §43.4's divergence rule exists to prevent someone drawing.
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader('Allow', 'POST')
  res.status(405).json({
    code: 'method_not_allowed',
    message: 'Report a finished upload with POST. Poll /store/uploads/{id}/status for progress.',
  })
}
