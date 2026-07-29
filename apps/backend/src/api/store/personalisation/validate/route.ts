import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { validateDesign } from '@tmm/personalisation-core'

import { PERSONALISATION_MODULE } from '../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../modules/personalisation/service'
import { readDesignInput, toDomainValues, type DesignInputBody } from '../design-input'

/**
 * `POST /store/personalisation/validate`
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §27.2's "VALIDATE AGAIN ON THE SERVER", AS A ROUTE
 *
 * > "Personalisation validity is re-checked on the server. Character limits,
 * >  allowed fonts, upload resolution, and permitted option combinations are all
 * >  enforced again before an order is accepted, **regardless of what the browser
 * >  allowed**."
 *
 * The engine this calls — `validateDesign` in `@tmm/personalisation-core` — is
 * the *same code* the studio runs as the customer types. That is improvement
 * **I3**, and it is what makes the guarantee structural rather than
 * disciplinary: there is no second implementation to drift.
 *
 * This endpoint exists so the studio can ask before committing. It is **not**
 * the enforcement point. Enforcement happens again on add-to-cart and again at
 * checkout, because a template may have changed while a design sat in an open
 * tab — and because an endpoint a client chooses to call is not a gate.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A CONSTRAINT VIOLATION IS A 200, NOT A 4xx. The contract says so in as many
 * words, and the reason is that "your message is 3 characters too long" is a
 * *result* the studio renders inline next to the field — not a transport
 * failure. Reserving 4xx for malformed requests keeps the two distinguishable
 * in logs, in retries, and in the client's error handling.
 *
 * @see packages/contracts/openapi.yaml — the published contract
 * @see packages/personalisation-core/src/validate.ts — the engine, with the R7 attack suite
 */
export async function POST(
  req: MedusaRequest<DesignInputBody>,
  res: MedusaResponse,
): Promise<void> {
  const { templateId, values } = readDesignInput(req.body)

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  // `toDomain` is the only row→domain mapping in the system (I3). The object it
  // returns is the one the browser was given and the one the engine now checks.
  const template = await personalisation.toDomain(templateId)

  // §14.3 / I6: a template that is not published must not accept designs. Its
  // areas may still be moving, and a design validated against a draft is a
  // design validated against something that will not exist.
  //
  // The engine carries a `TEMPLATE_NOT_PUBLISHED` violation code for this, so it
  // arrives as a violation with a remedy rather than as a 409 — the customer's
  // remedy is "this product is not ready yet", which is a sentence, not a status.
  const result = validateDesign(template, {
    id: 'unsaved',
    templateId,
    values: await toDomainValues(values, personalisation),
  })

  res.status(200).json({ valid: result.valid, violations: result.violations })
}

/**
 * Everything else on this path is a 405, explicitly.
 *
 * Medusa would otherwise answer a GET with a 404, which reads as "this endpoint
 * does not exist" — and a published contract endpoint answering 404 is the one
 * thing §43.4's divergence rule exists to prevent someone concluding.
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader('Allow', 'POST')
  res.status(405).json({
    code: 'method_not_allowed',
    message: 'Validation takes a design in the request body; use POST.',
  })
}
