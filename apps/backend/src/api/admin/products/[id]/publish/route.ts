import { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'
import type { IProductModuleService } from '@medusajs/framework/types'
import {
  evaluatePublishGate,
  type ProductShot,
  type PublishCandidate,
  type PublishGateResult,
  type ShotType,
} from '@tmm/catalogue'

import { CATALOGUE_MODULE } from '../../../../../modules/catalogue'
import { COMPLIANCE_MODULE } from '../../../../../modules/compliance'
import type CatalogueModuleService from '../../../../../modules/catalogue/service'
import type ComplianceModuleService from '../../../../../modules/compliance/service'

/**
 * `GET  /admin/products/:id/publish` — would this product pass the gate?
 * `POST /admin/products/:id/publish` — publish it, if it passes.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §7.1's GATE, AS A GATE
 *
 * > "No product goes live without the first five. This is a gate, enforced in the
 * >  admin panel by requiring the slots to be filled before a product can be
 * >  published."
 *
 * THE ONLY LEGAL PATH FROM `draft` TO `published`. No other route, script or
 * admin screen sets `product.status = 'published'`. That constraint is the whole
 * value of the gate — a second writer is a way around it, and §7 opens by saying
 * photography is "the most common thing to under-budget", which is precisely the
 * pressure a bypass exists to relieve.
 *
 * `GET` is here so the admin UI can show the blockers **before** the owner
 * clicks publish. A gate that only speaks at the moment of refusal teaches people
 * to fear the button.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Everything decided here is decided by `evaluatePublishGate` in
 * `@tmm/catalogue`. This route reads rows, asks, and writes what it is told —
 * including on a refusal, which is audited, because §27.2's "every state change
 * is auditable" covers the change that did not happen for a stated reason just
 * as §43.3's refusals do.
 *
 * @see packages/catalogue/src/publish-gate.ts — the gate, exhaustively tested
 */

/**
 * The handle of the collection §11.2a calls "the hero".
 *
 * §11.2a gives bundles one job — "pairing the hero with a supporting item" — and
 * the gate enforces it. Resolving membership needs a durable way to say which
 * products *are* the hero, and a collection handle is the least invented one
 * available: §11.2a already describes the hero as a collection, and §9.3 makes
 * handles immutable.
 *
 * If the collection does not exist yet, the check is **skipped rather than
 * failed** — the gate treats an absent `bundle_contains_hero` as "unknown", and
 * a gate that fails on missing information rather than on bad information is a
 * gate people route around.
 */
const HERO_COLLECTION_HANDLE = 'hero-collection'

/** Gather everything the gate needs. Shared by GET and POST so they cannot diverge. */
async function loadCandidate(
  req: AuthenticatedMedusaRequest,
  productId: string,
): Promise<PublishCandidate> {
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)
  const products: IProductModuleService = req.scope.resolve(Modules.PRODUCT)

  const [product] = await products.listProducts({ id: productId }, { take: 1 })
  if (product === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Product \`${productId}\` does not exist.`)
  }

  const shotRows = await catalogue.listProductShots({ product_id: productId })
  const shots: ProductShot[] = shotRows.map((row) => ({
    shot_type: row.shot_type as ShotType,
    width_px: row.width_px,
    height_px: row.height_px,
    alt_text: row.alt_text,
  }))

  const [bundle] = await catalogue.listBundles({ product_id: productId }, { take: 1 })

  if (bundle === undefined) {
    return { shots }
  }

  const components = await catalogue.listBundleComponents({ bundle_id: bundle.id })

  return {
    shots,
    is_bundle: true,
    bundle_component_count: components.length,
    ...(await heroMembership(
      req,
      components.map((component) => component.variant_id),
    )),
  }
}

/**
 * Does any component belong to the hero collection?
 *
 * Returns an empty object — not `false` — when the hero collection has not been
 * created. Unknown and absent are different, and only one of them should stop a
 * publish.
 */
async function heroMembership(
  req: AuthenticatedMedusaRequest,
  variantIds: readonly string[],
): Promise<{ bundle_contains_hero?: boolean }> {
  if (variantIds.length === 0) return {}

  const products: IProductModuleService = req.scope.resolve(Modules.PRODUCT)

  const [heroCollection] = await products.listProductCollections(
    { handle: HERO_COLLECTION_HANDLE },
    { take: 1 },
  )
  if (heroCollection === undefined) return {}

  const variants = await products.listProductVariants(
    { id: [...variantIds] },
    { relations: ['product'] },
  )

  const heroProducts = await products.listProducts({
    id: variants.map((variant) => variant.product_id).filter((id): id is string => id !== null),
    collection_id: [heroCollection.id],
  })

  return { bundle_contains_hero: heroProducts.length > 0 }
}

function actorOf(req: AuthenticatedMedusaRequest): { id: string; role: 'owner' | 'staff' } {
  // Same default as the lifecycle transition route and for the same reason (D6,
  // OQ12): until role claims are wired in E8, an unclaimed user should be able to
  // do the least, not the most. Publishing is a merchandising action, so `staff`
  // is the right floor — the gate, not the role, is what protects §7.1.
  const claimed = (req.auth_context.app_metadata as Record<string, unknown> | undefined)?.['role']
  return {
    id: req.auth_context?.actor_id ?? 'unknown',
    role: claimed === 'owner' ? 'owner' : 'staff',
  }
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const productId = req.params['id']
  if (productId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Product id is required.')
  }

  const result: PublishGateResult = evaluatePublishGate(await loadCandidate(req, productId))

  // 200 either way. This endpoint reports; it does not refuse. A dry run that
  // returns 409 would be indistinguishable from a failed publish in every client
  // log, and the admin UI calls this on page load.
  res.status(200).json(
    result.ok ? { ok: true, blockers: [] } : { ok: false, blockers: result.blockers },
  )
}

export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
): Promise<void> {
  const productId = req.params['id']
  if (productId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Product id is required.')
  }

  const products: IProductModuleService = req.scope.resolve(Modules.PRODUCT)
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)

  const candidate = await loadCandidate(req, productId)
  const result = evaluatePublishGate(candidate)

  const actor = actorOf(req)
  const occurredAt = new Date()
  const ip = req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? null

  if (!result.ok) {
    // The refusal is audited, not just returned. §27.2 requires every state
    // change be auditable; a *refused* publish is the evidence that the gate
    // held, and three weeks later "why was this not live for the Diwali push"
    // has an answer with a timestamp on it.
    await compliance.createAuditLogs({
      actor_id: actor.id,
      actor_role: actor.role,
      action: 'product_publish_refused',
      entity_type: 'product',
      entity_id: productId,
      before: { status: 'draft' },
      after: {
        status: 'draft',
        refused: true,
        blocker_codes: result.blockers.map((blocker) => blocker.code),
      },
      ip: typeof ip === 'string' ? ip : null,
      occurred_at: occurredAt,
    })

    // 409, not 403. The caller is permitted to publish; the product is not ready.
    res.status(409).json({
      code: 'publish_gate_failed',
      message:
        `This product does not yet satisfy §7.1's mandatory shot list. ` +
        `${result.blockers.length} item(s) to resolve.`,
      blockers: result.blockers,
      request_id: req.requestId,
    })
    return
  }

  await products.updateProducts(productId, { status: 'published' })

  await compliance.createAuditLogs({
    actor_id: actor.id,
    actor_role: actor.role,
    action: 'product_published',
    entity_type: 'product',
    entity_id: productId,
    before: { status: 'draft' },
    after: { status: 'published', shot_count: candidate.shots.length },
    ip: typeof ip === 'string' ? ip : null,
    occurred_at: occurredAt,
  })

  res.status(200).json({ id: productId, status: 'published' })
}
