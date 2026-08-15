import { Module } from '@medusajs/framework/utils'

import DeliveryModuleService from './service'

/**
 * The delivery module — roadmap epic **E6**, gap **G3**.
 *
 * G3's finding was blunt: the delivery promise "is a real service with real
 * caching. Unowned." `@tmm/delivery-promise` answered the first half of that —
 * the logic, pure and covered — and this module answers the second: **where its
 * inputs come from**.
 *
 * | Table | § | Why the engine cannot hold it |
 * |---|---|---|
 * | `pincode_serviceability` | §5.4 | Courier coverage and COD, per pincode — the promise's first input |
 * | `courier_transit` | E6 | Dispatch → doorstep, per courier per zone |
 * | `production_capacity` | §5.3, §21.4 | The daily pool a made-to-order line consumes |
 * | `delivery_cutoff` | §5.4, §36.1, §38.2 | Closures, cut-off overrides, and the festive dates customers buy for |
 * | `delivery_setting` | §36.1, §37.1 | Weekly offs, the default cut-off, the proof allowance, the horizon |
 *
 * Until this existed, every one of those was a `PROVISIONAL` constant in
 * `apps/storefront/lib/delivery/get-promise.ts` — a six-entry pincode table, an
 * empty capacity array and a hard-coded 14:00 — which meant the number that
 * decided a customer's delivery date lived in a client bundle and changing it
 * required a deploy. §38.3's warning is precisely that these are the numbers
 * somebody changes in a hurry during a festive week.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY `production_capacity` IS HERE AND NOT IN A PRODUCTION MODULE
 *
 * The roadmap files capacity as **E5.10**, inside the proofing and production
 * pipeline, and its dependency graph reads `E5.10 capacity ──► E6 delivery
 * promise`. E5 is not built. A table owned only by its future writer is a table
 * the promise cannot read, and the promise is what the table exists for.
 *
 * So the rows live here and E5's pipeline will decrement them through this
 * module's service when the transition to `in_production` lands (§21.4). That
 * crossing is a service call, not a foreign key — §4.2's boundary holds either
 * way, and a `CHECK` on the table makes overbooking impossible regardless of
 * which module gets the arithmetic wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * This file is the module's ONLY public surface (§4.2). Cross-module callers
 * reach the service through this export; nothing imports a model directly.
 */
export const DELIVERY_MODULE = 'delivery'

export default Module(DELIVERY_MODULE, {
  service: DeliveryModuleService,
})

export { CourierTransit } from './models/courier-transit'
export { DeliveryCutoff } from './models/delivery-cutoff'
export { DeliverySetting } from './models/delivery-setting'
export { PincodeServiceability } from './models/pincode-serviceability'
export { ProductionCapacity } from './models/production-capacity'
