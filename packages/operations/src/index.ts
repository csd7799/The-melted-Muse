/**
 * `@tmm/operations` — public surface.
 *
 * The rules behind roadmap **E8**'s screens: the §36.1 exception queue, the
 * §38.3 proofing queue, the §34.3 reports, the §34.4 founder dashboard and the
 * §36.4 packing slip.
 *
 * Zero dependencies, by constraint rather than by accident
 * (TECHNICAL_ARCHITECTURE.md §1 principle 2). Nothing here imports a framework,
 * a database client, a vendor SDK or a clock. That is what lets the same rules
 * run in an admin route handler, in the alerting worker that pushes §31.3's
 * signals to a phone, and in a test that finishes in milliseconds.
 *
 * @see README.md
 * @see IMPLEMENTATION_ROADMAP.md E8
 */

export {
  ALL_REFERENCED_STATES,
  OperationsDataError,
  REFERENCED_STATES,
  hoursBetween,
  instantMs,
  type IsoDate,
  type IsoInstant,
  type LifecycleState,
  type OrderSnapshot,
  type ReferencedState,
} from './types.ts'

export {
  DEFAULT_EXCEPTION_THRESHOLDS,
  EXCEPTION_CODES,
  SEVERITIES,
  buildExceptionQueue,
  classifyOrder,
  summariseExceptions,
  type ExceptionCode,
  type ExceptionQueueEntry,
  type ExceptionThresholds,
  type OrderException,
  type Severity,
} from './exceptions.ts'

export {
  DEFAULT_PROOF_QUEUE_CONFIG,
  PROOF_WAITING_ON,
  SLA_STATUS,
  buildProofQueue,
  isInProofingLoop,
  selectReviewBatch,
  summariseProofQueue,
  type ProofQueue,
  type ProofQueueConfig,
  type ProofQueueRow,
  type ProofQueueSummary,
  type ProofWaitingOn,
  type SlaStatus,
} from './proof-queue.ts'

export {
  DEFAULT_CART_IDLE_HOURS,
  abandonedCarts,
  bestsellers,
  personalisationAttachRate,
  ratio,
  repeatRate,
  revenueByCategory,
  type AbandonedCartReport,
  type AttachRateReport,
  type BestsellerRow,
  type CartFact,
  type CategoryRevenueReport,
  type CategoryRevenueRow,
  type OrderFact,
  type Ratio,
  type RepeatRateReport,
  type SoldLine,
} from './reports.ts'

export {
  PENDING_EFFECTS_URGENT_AT,
  TILE_TONES,
  buildDashboard,
  formatBasisPoints,
  type Dashboard,
  type DashboardInput,
  type DashboardTile,
  type TileTone,
} from './dashboard.ts'

export {
  buildPackingSlip,
  type PackingSlip,
  type PackingSlipInput,
  type PackingSlipLine,
  type PackingSlipLineInput,
} from './packing-slip.ts'
