/**
 * `@tmm/proofing` — public surface. Roadmap **E5**, all eleven tasks.
 *
 * The rules that stand between "the customer paid" and "we made the thing".
 * Pure, no clock, no I/O, no crypto — the same constraint `@tmm/order-lifecycle`
 * and `@tmm/delivery-promise` keep, and for the same reason: this is the half of
 * the pipeline that must be right, and it must be checkable in milliseconds
 * against a Diwali week that has not happened yet.
 *
 * | Task | Where |
 * |---|---|
 * | E5.1 `design_snapshot` — a frozen copy | `snapshot.ts` |
 * | E5.2 auto-flagging: resolution, characters, contrast | `flags.ts` |
 * | E5.3 typed production artefacts + manual digitising (D3) | `artefact.ts` |
 * | E5.4 ICC / CMYK / bleed / safe margin / font licences (G4) | `print-spec.ts` |
 * | E5.5 batch/grid review (§38.3) — ranking lives in `@tmm/operations` | `queue.ts` |
 * | E5.6 signed expiring approval tokens, no login | `tokens.ts` |
 * | E5.7 three rounds, then escalation (§37.3) | `rounds.ts` |
 * | E5.8 non-response, per DECISIONS.md C1 | `non-response.ts` |
 * | E5.9 print-file download, access-logged (§27.3) | `download.ts` |
 * | E5.10 `production_capacity` (§21.4) | `capacity.ts` |
 * | E5.11 the physical-sample gate (I6, G13) | `sample-gate.ts` |
 *
 * @see IMPLEMENTATION_ROADMAP.md E5
 * @see DECISIONS.md C1, D3
 */

export {
  ALL_ARTEFACT_TYPES,
  ALL_CAPABILITIES,
  ALL_PROOF_STATUSES,
  ARTEFACT_TYPES,
  CAPABILITIES,
  CAPABILITY_OF_ARTEFACT,
  CHARSETS,
  MAX_PROOF_ROUNDS,
  PROOF_STATUSES,
  ProofingDataError,
  REQUIRED_CHASE_ATTEMPTS,
  TEMPLATE_STATUSES,
  TERMINAL_PROOF_STATUSES,
  isActionableByCustomer,
  isTerminalProofStatus,
  type AreaValue,
  type ArtefactType,
  type Capability,
  type Charset,
  type Design,
  type ImageArea,
  type ImageValue,
  type IsoDate,
  type IsoInstant,
  type PersonalisationArea,
  type PersonalisationTemplate,
  type ProofStatus,
  type TemplateStatus,
  type TextArea,
  type TextValue,
} from './types.ts'

/* E5.1 */
export {
  canonicalise,
  contentHash,
  hashableContent,
  snapshotDrift,
  takeSnapshot,
  type AssetSnapshot,
  type DesignSnapshot,
  type FontSnapshot,
  type PrintSpecSnapshot,
  type SnapshotInput,
} from './snapshot.ts'

/* E5.2 */
export {
  ALL_FLAG_CODES,
  CHARACTER_COUNT_BORDERLINE_RATIO,
  CONTRAST_BORDERLINE_RATIO,
  CONTRAST_REFUSAL_RATIO,
  FLAG_CODES,
  FLAG_SEVERITIES,
  MIN_EMBROIDERY_CAP_HEIGHT_MM,
  RESOLUTION_BORDERLINE_FACTOR,
  contrastRatio,
  flagProof,
  hasBlockingFlag,
  relativeLuminance,
  type FlagCode,
  type FlagInput,
  type FlagSeverity,
  type ProofFlag,
} from './flags.ts'

/* E5.3 */
export {
  ALL_DIGITISING_STATUSES,
  ARTEFACT_FORMATS,
  ARTEFACT_REFUSAL_CODES,
  DEFAULT_ARTEFACT_FORMAT,
  DIGITISING_STATUSES,
  DIGITISING_TRANSITIONS,
  canMoveDigitising,
  decideArtefactWrite,
  isMachineGenerable,
  planArtefact,
  type ArtefactPlan,
  type ArtefactRefusalCode,
  type ArtefactWriteDecision,
  type DigitisingStatus,
  type ExistingArtefact,
  type PlanInput,
} from './artefact.ts'

/* E5.4 */
export {
  COLOUR_PROFILES,
  COLOUR_SPACES,
  FONT_RIGHTS,
  MM_PER_INCH,
  REQUIRED_OUTPUT_SPACE,
  areaEncroachment,
  assertPrintSpec,
  colourSpaceOf,
  conversionRequired,
  decideFontUsage,
  mmToPx,
  rightRequiredFor,
  sheetGeometry,
  type ColourSpace,
  type FontLicenceDecision,
  type FontRight,
  type PrintSpecInput,
  type SheetGeometry,
} from './print-spec.ts'

/* E5.5 — the review half. `@tmm/operations` owns the ranking half; see queue.ts. */
export {
  BATCH_HOLD_CODES,
  MAX_GRID_SIZE,
  buildGrids,
  planBatch,
  summariseBatch,
  type BatchHold,
  type BatchHoldCode,
  type BatchPlan,
  type QueueItem,
} from './queue.ts'

/* E5.6 */
export {
  ALL_TOKEN_PURPOSES,
  DECISION_TOKEN_TTL_HOURS,
  TOKEN_ENTROPY_BYTES,
  TOKEN_PURPOSES,
  TOKEN_REFUSAL_CODES,
  VIEW_TOKEN_TTL_HOURS,
  constantTimeEquals,
  expiryFor,
  tokenMaterial,
  ttlHoursFor,
  verifyProofToken,
  type ProofTokenRecord,
  type TokenPurpose,
  type TokenRefusalCode,
  type TokenVerification,
} from './tokens.ts'

/* E5.7 */
export {
  CHANGE_REQUEST_REFUSAL_CODES,
  ESCALATION_SLA_HOURS,
  FIRST_ROUND,
  MAX_CHANGE_REQUEST_CHARACTERS,
  buildEscalation,
  countGraphemes,
  decideChangeRequest,
  roundLabel,
  statusAfterChangeRequest,
  type ChangeRequestOutcome,
  type ChangeRequestRefusalCode,
  type ProofEscalation,
} from './rounds.ts'

/* E5.8 */
export {
  CHASE_SCHEDULE_HOURS,
  DEFAULT_CUT_OFF_HOURS,
  MIN_CHASE_GAP_HOURS,
  buildChaseSchedule,
  compressSchedule,
  nextNonResponseAction,
  nonResponsePolicyText,
  type ChaseSchedule,
  type NonResponseAction,
} from './non-response.ts'

/* E5.9 */
export {
  ALL_DOWNLOAD_PURPOSES,
  DOWNLOAD_PURPOSES,
  DOWNLOAD_REFUSAL_CODES,
  DOWNLOAD_URL_TTL_SECONDS,
  decideArtefactDownload,
  type ArtefactDownloadRecord,
  type DownloadDecision,
  type DownloadPurpose,
  type DownloadRefusalCode,
  type DownloadableArtefact,
} from './download.ts'

/* E5.10 */
export {
  CAPACITY_REFUSAL_CODES,
  assertCapacityRow,
  capabilitiesForLine,
  consumeCapacity,
  firstDateWithCapacity,
  indexCapacity,
  keyOf,
  releaseCapacity,
  remainingSlots,
  toDeliveryPromiseSlots,
  type CapacityDecision,
  type CapacityRefusalCode,
  type CapacityRow,
} from './capacity.ts'

/* E5.11 */
export {
  PUBLISH_REFUSAL_CODES,
  decideTemplatePublish,
  editVoidsSample,
  printSpecFingerprint,
  statusOnSampleRequested,
  type PublishDecision,
  type PublishRefusalCode,
  type SampleVerification,
  type VerifiablePrintSpec,
} from './sample-gate.ts'
