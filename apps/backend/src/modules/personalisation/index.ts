import { Module } from '@medusajs/framework/utils'

import PersonalisationModuleService from './service'

/**
 * The personalisation module — roadmap **E4.1**, §28.2.
 *
 * Owns the four tables §28.2 names:
 *
 * | Table | Purpose |
 * |---|---|
 * | `personalisation_template` | What can be personalised on a product, and how it will be printed |
 * | `personalisation_area` | One editable region with its constraints and its price |
 * | `design` | The customer's configuration — **the source of truth for what gets printed** |
 * | `design_asset` | An uploaded image and every derivative made from it |
 *
 * §41.1 calls the personalisation studio "the most likely source of overrun in
 * this project" and §43.6 asks for it to be estimated separately. This module is
 * only its persistence: the constraint engine, the pricing and the print
 * geometry are all in `@tmm/personalisation-core`, pure and tested without a
 * database, because that is the half that must be right.
 *
 * **Two more arrived with E5**, as this note used to promise they would:
 *
 * | Table | Purpose |
 * |---|---|
 * | `template_sample_verification` | E5.11 / I6 / G13 — §32's physical sample, bound to the specification it proves |
 * | `font_asset` | E5.4 / G4 — commercial print and embroidery rights, tracked as data because they are a purchase |
 *
 * `personalisation_template.status` already carried the `sample_pending` state
 * the first of those moves, and a trigger in `Migration20260808130000` now
 * enforces §5.2's stated invariant — a template **cannot** reach `published`
 * without a *passed* verification whose fingerprint matches its current print
 * specification. `decideTemplatePublish` in `@tmm/proofing` is the same rule with
 * a readable message; the trigger is the guarantee.
 *
 * `proof` and the rest of §5.3 live in the **proofing** module, which owns the
 * pipeline that runs after an order exists.
 *
 * This file is the module's ONLY public surface (§4.2). Nothing outside this
 * folder imports a model or a repository directly.
 */
export const PERSONALISATION_MODULE = 'personalisation'

export default Module(PERSONALISATION_MODULE, {
  service: PersonalisationModuleService,
})

export { Design } from './models/design'
export { DesignAsset } from './models/design-asset'
export { FontAsset } from './models/font-asset'
export { PersonalisationArea } from './models/personalisation-area'
export { PersonalisationTemplate } from './models/personalisation-template'
export { TemplateSampleVerification } from './models/template-sample-verification'

export type { NewAreaInput } from './service'
