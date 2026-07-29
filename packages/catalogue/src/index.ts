/**
 * `@tmm/catalogue` — public surface.
 *
 * Roadmap **E2**. Pure, zero dependencies, no clock, no database. Every
 * catalogue *decision* lives here — what may be published, what belongs in a
 * collection, whether a bundle can be sold and for how long its lead time runs,
 * and exactly how much stock an order claims.
 *
 * The Medusa module in `apps/backend/src/modules/catalogue` holds no rules. It
 * reads rows, calls this, and writes what it is told — the same division
 * `@tmm/order-lifecycle` and the order-lifecycle module already use, and for the
 * same reason: a rule with two implementations has two behaviours.
 */

export {
  BLOCKER_CODES,
  MANDATORY_SHOTS,
  MIN_SHORT_EDGE_PX,
  evaluatePublishGate,
  type BlockerCode,
  type PublishBlocker,
  type PublishCandidate,
  type PublishGateResult,
} from './publish-gate.ts'

export {
  TAG_VOCABULARY,
  assertKnownTag,
  hasTag,
  isKnownTag,
  tagsInDimension,
  type TagValue,
} from './tags.ts'

export {
  LAUNCH_COLLECTIONS,
  defaultCollectionSort,
  evaluateCollectionRule,
  membersOf,
  rankBestsellers,
  type AttributeRule,
  type AutomaticCollection,
  type BestsellersRule,
  type CollectionRule,
  type NewArrivalsRule,
  type PriceBandRule,
  type TagRule,
} from './collections.ts'

export {
  BUNDLE_KINDS,
  bundleAsCatalogueProduct,
  bundleLeadTimeDays,
  bundleOmitsHero,
  deriveBundleAvailability,
  type BundleAvailability,
  type BundleKind,
} from './bundles.ts'

export {
  checkReservationFeasible,
  ledgerEntriesForRelease,
  ledgerEntriesForReservation,
  planReservation,
  type ReservationFeasibility,
  type ReservationPlan,
  type Shortfall,
  type VariantDemand,
} from './reservation.ts'

export {
  CatalogueDataError,
  LEDGER_REASONS,
  SHOT_TYPES,
  TAG_DIMENSIONS,
  daysSince,
  type AspectRatio,
  type BundleComponent,
  type CatalogueProduct,
  type IsoDate,
  type LedgerEntry,
  type LedgerReason,
  type MinorUnits,
  type MinorUnits as Paise,
  type OrderLine,
  type ProductShot,
  type ShotType,
  type StockLevel,
  type Tag,
  type TagDimension,
} from './types.ts'
