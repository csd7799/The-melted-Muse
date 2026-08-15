import { Module } from '@medusajs/framework/utils'

import ContentModuleService from './service'

/**
 * The content module — roadmap epic **E10**.
 *
 * | Table | § | Why the engine cannot hold it |
 * |---|---|---|
 * | `content_document` | §3.4, §9.2, §15.2 | Medusa has products, not policies. The cancellation policy has to state C7's rule and the proof policy C1's cut-off, and both are cited from checkout |
 * | `review` | §15.2, §30.3 | The engine has no reviews, and none of them would carry a separate photo consent |
 * | `review_invite` | §15.2 | The verified-purchase mechanism: a signed, expiring, single-use link, hashed at rest like `proof_token` |
 *
 * The **rules** live in `@tmm/seo` and `@tmm/reviews`; this module reads and
 * writes rows (§4.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * `redirect` IS NOT HERE. IT IS THE CATALOGUE MODULE'S, AND THERE IS ONLY ONE.
 *
 * This module defined a second `redirect` model — same table name, different
 * columns — because E3 and E10 were built in parallel and each built the table
 * §9.3 asks for. The E3 record already caught the duplicated *resolver* and
 * resolved it in `@tmm/seo`'s favour; it recorded the two resolvers as sitting
 * "on opposite sides of one table", which is what everybody believed. There were
 * two, and no migration had ever run to say otherwise.
 *
 * Both declared `create table if not exists "redirect"`, so the first module to
 * migrate would have won silently and the second module's `ALTER TABLE … ADD
 * CONSTRAINT` would have failed on a column that did not exist — which is how
 * this was actually found: `medusa db:migrate` could not complete.
 *
 * The catalogue's copy survives because it is the one with a consumer
 * (`GET /store/redirects` → the storefront's middleware) and the stricter
 * constraints (path shape, lower-case, non-self). What died with this copy is
 * `hit_count` / `last_hit_at` — "what makes a dead rule identifiable as dead" —
 * and that is a real loss, recorded as an open question rather than quietly
 * dropped. It belongs on the catalogue's table when E10's redirect admin screen
 * lands, which is the code that would read it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/modules/catalogue/models/redirect.ts — the surviving table
 *
 * This file is the module's ONLY public surface (§4.2).
 */
export const CONTENT_MODULE = 'content'

export default Module(CONTENT_MODULE, {
  service: ContentModuleService,
})

export { ContentDocument } from './models/content-document'
export { Review } from './models/review'
export { ReviewInvite } from './models/review-invite'
