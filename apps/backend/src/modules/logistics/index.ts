import { Module } from '@medusajs/framework/utils'

import LogisticsModuleService from './service'

/**
 * The logistics module — roadmap epic **E11**, the Shiprocket half.
 *
 * | Table | § | Why the engine cannot hold it |
 * |---|---|---|
 * | `shipment` | §26.4, §12.2, §36.1 | Medusa's `fulfillment` records *that* an order shipped. It has no AWB, no quoted-versus-billed freight, no billable weight, and no notion that a booking **compromised the promised date** |
 * | `shipment_tracking_event` | §27.2 | The feed arrives out of order and repeats itself, so the whole feed has to survive for `reduceTrackingFeed` to be able to answer correctly |
 *
 * The **rules** live in `@tmm/shipping`: billable weight, rate selection against
 * the promised date, the provider status map, and the monotonic tracking rule that
 * stops a replayed `in_transit` from un-delivering a delivered order.
 *
 * This module writes **no lifecycle state**. `applyCourierUpdate` returns the name
 * of the §43.3 event a courier update owes; D4 makes
 * `/admin/orders/:id/transition` the only writer, and the outbox (I4) is how the
 * name becomes a transition.
 *
 * This file is the module's ONLY public surface (§4.2).
 */
export const LOGISTICS_MODULE = 'logistics'

export default Module(LOGISTICS_MODULE, {
  service: LogisticsModuleService,
})

export { Shipment } from './models/shipment'
export { ShipmentTrackingEvent } from './models/shipment-tracking-event'
