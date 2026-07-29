import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { DRAFT_DESIGN_TTL_DAYS, validateDesign } from '@tmm/personalisation-core'

import { PERSONALISATION_MODULE } from '../../../../modules/personalisation'
import type PersonalisationModuleService from '../../../../modules/personalisation/service'
import { readDesignInput, toDomainValues, type DesignInputBody } from '../design-input'

/**
 * `POST /store/personalisation/designs` — persist a design, return its id.
 *
 * The id this returns is what the cart carries (roadmap gap **G2**, the
 * cart↔design contract). §27.3: "persist a design document; returns an ID used
 * by the cart."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ROUTE VALIDATES BEFORE IT WRITES, AND THAT IS NOT BELT-AND-BRACES
 *
 * `/validate` is advisory — a client may skip it. This one may not, because the
 * row it writes is the one §14.3 calls "the source of truth for what gets
 * printed", and a stored design that violates its own template is a design that
 * will reach the proofing queue, waste a staff member's review, and produce a
 * change-request round the customer did not cause.
 *
 * An invalid design is a **422 with the violations**, which the contract
 * specifies. That differs from `/validate`'s 200-with-violations on purpose: on
 * that endpoint a violation is the answer to a question, here it is the reason a
 * write did not happen.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO PRICE IS RETURNED, AND NONE IS ACCEPTED. §27.2, risk R7. The surcharge is
 * computed from `personalisation_area.price_delta_minor` when the design is
 * added to a cart and again at checkout, by `priceDesign`. A price on this
 * response would be a number the client could cache and then submit.
 *
 * GUESTS ARE FIRST-CLASS. §14.2 allows designing before signing in, and
 * `customer_id` is nullable for that reason: putting a sign-up wall in front of
 * the studio would gate the single interaction that sells the product.
 *
 * @see packages/contracts/openapi.yaml — the published contract
 */
export async function POST(
  req: MedusaRequest<DesignInputBody>,
  res: MedusaResponse,
): Promise<void> {
  const { templateId, values } = readDesignInput(req.body)

  const personalisation: PersonalisationModuleService = req.scope.resolve(PERSONALISATION_MODULE)

  const template = await personalisation.toDomain(templateId)
  const domainValues = await toDomainValues(values, personalisation)

  const result = validateDesign(template, {
    id: 'unsaved',
    templateId,
    values: domainValues,
  })

  if (!result.valid) {
    res.status(422).json({
      code: 'design_invalid',
      message: `This design does not satisfy its template: ${result.violations.length} item(s) to resolve.`,
      violations: result.violations,
      request_id: req.requestId,
    })
    return
  }

  /*
   * §14.4 step 8 — "uploads for abandoned carts are deleted after 30 days".
   *
   * The deadline is set here, at creation, rather than by the sweeper computing
   * it from `created_at`: a design the customer comes back and edits should get
   * a fresh window, and that is an update to this column rather than a special
   * case in the purge job. One column, one meaning — the row says when it dies.
   */
  const expiresAt = new Date(Date.now() + DRAFT_DESIGN_TTL_DAYS * 24 * 60 * 60 * 1000)

  const [created] = await personalisation.createDesigns([
    {
      template_id: templateId,
      // Stored as the domain shape, not the wire shape. It is what the engine
      // validated and what the renderer will read, and keeping the wire form
      // would mean re-deriving image facts from `design_asset` on every read —
      // including after the asset row has been purged.
      values: domainValues as unknown as Record<string, unknown>,
      customer_id: customerIdOf(req),
      status: 'draft' as const,
      expires_at: expiresAt,
    },
  ])

  if (created === undefined) {
    res.status(500).json({ code: 'design_not_created', request_id: req.requestId })
    return
  }

  res.status(201).json({
    id: created.id,
    template_id: templateId,
    values,
    status: created.status,
    expires_at: expiresAt.toISOString(),
  })
}

/**
 * The signed-in customer, or `null` for a guest (§14.2).
 *
 * Read from the authenticated context and never from the request body. A
 * `customer_id` a client could send would let one customer write a design onto
 * another's account — which then appears in their order history and their
 * reorder list.
 */
function customerIdOf(req: MedusaRequest): string | null {
  const context = (req as { auth_context?: { actor_id?: string; actor_type?: string } })
    .auth_context

  return context?.actor_type === 'customer' && typeof context.actor_id === 'string'
    ? context.actor_id
    : null
}
