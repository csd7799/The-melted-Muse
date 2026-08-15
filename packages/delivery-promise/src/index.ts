/**
 * `@tmm/delivery-promise` — public surface.
 *
 * Roadmap **E6**, gap **G3**, improvement **I8**. Pure, zero dependencies, no
 * clock. One function answers the question §12.2 says the customer is actually
 * asking: *on what date will this arrive?*
 */

export {
  addDays,
  assertIsoDate,
  dayOfWeek,
  daysBetween,
  isAfter,
  isOnOrBefore,
  isWorkingDay,
  nextWorkingDay,
} from './calendar.ts'

export { computeDeliveryPromise, deliveryCacheKey } from './promise.ts'

export {
  computeOrderPromise,
  leadTimeClass,
  type OrderLinePromise,
  type OrderPromise,
} from './order.ts'

export {
  CAPABILITIES,
  DeliveryDataError,
  type Capability,
  type CapacitySlot,
  type DeliveryPromise,
  type DeliveryPromiseInput,
  type FestiveDate,
  type IsoDate,
  type PromiseBasis,
  type Serviceability,
  type WorkingCalendar,
} from './types.ts'
