import { Module } from '@medusajs/framework/utils'

import OrderLifecycleModuleService from './service'

/**
 * The order lifecycle module — `DECISIONS.md` **D4**.
 *
 * Owns `order.lifecycle_state` and its audit trail. The engine keeps
 * `payment_status` and `fulfillment_status`; operations live here.
 */
export const ORDER_LIFECYCLE_MODULE = 'order_lifecycle'

export default Module(ORDER_LIFECYCLE_MODULE, {
  service: OrderLifecycleModuleService,
})
