/**
 * `@tmm/checkout` — public surface.
 *
 * Roadmap **E7**. The rules of the purchase path, with nothing that performs
 * them: cart totalling (§18.1, §43.4), COD eligibility (§18.2, §20.1, §11.2),
 * the reservation TTL (§27.2, §43.3) and payment recovery (§23.1).
 *
 * Pure, zero-dependency, no clock, no environment. The atomic reservation lives
 * in `apps/backend/src/modules/catalogue/service.ts`; the Razorpay session lives
 * in `@tmm/payments`; the invoice lives in `@tmm/tax-invoice`. This package is
 * only the arithmetic and the policy, which is the part that can be tested
 * exhaustively and is the part that quietly goes wrong.
 */

export { EMPTY_TOTALS, computeCartTotals, type CartTotals, type LineTotal } from './totals.ts'

export {
  COD_REFUSALS,
  LAUNCH_COD_POLICY,
  decideCod,
  type CodCustomer,
  type CodDecision,
  type CodDestination,
  type CodPolicy,
  type CodRefusal,
} from './cod.ts'

export {
  DEFAULT_TTL_POLICY,
  isReleasable,
  ordersDueForRelease,
  reservationExpiry,
  type ExpirableReservation,
  type ReservationTtlPolicy,
} from './ttl.ts'

export {
  DEFAULT_RECOVERY_POLICY,
  RECOVERY_CHANNELS,
  checkRecoveryLink,
  planRecovery,
  type RecoveryAttempt,
  type RecoveryChannel,
  type RecoveryLinkState,
  type RecoveryPlan,
  type RecoveryPolicy,
  type RecoveryReachability,
} from './recovery.ts'

export {
  ALL_PAYMENT_METHODS,
  CheckoutDataError,
  NO_GIFT_OPTIONS,
  PAYMENT_METHODS,
  PREPAID_METHODS,
  ZERO_INR,
  assertMinor,
  hasPersonalisedLine,
  isPersonalised,
  isPrepaid,
  type CartLine,
  type DiscountApplication,
  type GiftOptions,
  type IsoDate,
  type MinorUnits,
  type Money,
  type PaymentMethod,
  type ShippingPolicy,
} from './types.ts'
