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
 * **The rest of §28.2's personalisation block arrives with its own epics** —
 * `proof` and `print_file` with E5, `font_asset` with E5.4's colour-managed
 * output, `template_sample_verification` with E5.11's physical-sample gate
 * (I6/G13). `personalisation_template.status` already carries the
 * `sample_pending` state that last one moves.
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
export { PersonalisationArea } from './models/personalisation-area'
export { PersonalisationTemplate } from './models/personalisation-template'

export type { NewAreaInput } from './service'
