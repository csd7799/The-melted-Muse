/**
 * `@tmm/shipping` — public surface.
 *
 * Roadmap **E11**, §26.4, §27.2, §36.1. Pure, no clock, no network, no
 * environment. `node:crypto` is a built-in, not a dependency.
 *
 * The Shiprocket adapter in `apps/backend` performs the HTTP; this decides. In
 * particular it **names** the lifecycle event a tracking update owes and does not
 * write it — D4 makes `/admin/orders/:id/transition` the only writer of
 * `lifecycle_state`, and `@tmm/order-lifecycle` sets the precedent by naming
 * effects it never performs.
 */

export {
  VOLUMETRIC_DIVISOR,
  WEIGHT_SLAB_GRAMS,
  billableWeightGrams,
  chooseRate,
  volumetricWeightGrams,
  type RateRequirement,
  type RateSelection,
} from './rates.ts'

export {
  SHIPROCKET_STATUS_MAP,
  applyTrackingEvent,
  isTerminal,
  mapProviderStatus,
  reduceTrackingFeed,
  type TrackingApplication,
} from './tracking.ts'

export {
  CREDENTIAL_SCHEMES,
  WEBHOOK_SCOPE,
  verifyWebhookCredential,
  webhookIdempotencyKey,
  type CredentialScheme,
} from './webhook.ts'

export {
  SHIPMENT_STATES,
  ShippingInputError,
  type CourierRate,
  type Dimensions,
  type Grams,
  type MinorUnits,
  type ShipmentState,
  type TrackingEvent,
} from './types.ts'
