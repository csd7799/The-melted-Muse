/**
 * `@tmm/personalisation-core` — public surface.
 *
 * Zero dependencies, enforced rather than hoped for
 * (TECHNICAL_ARCHITECTURE.md §1: "packages/personalisation-core has zero
 * dependencies — that constraint is enforced by a lint rule, not by good
 * intentions"). The same code runs in the browser as the customer types and on
 * the server on every add-to-cart, which is what makes §27.2's "validate again
 * on the server" structurally true rather than disciplinary (I3).
 *
 * @see §14, §27.2, §33.2
 * @see DECISIONS.md C2, C3
 */

export {
  ARTEFACT_TYPES,
  CHARSETS,
  DRAFT_DESIGN_TTL_DAYS,
  TEMPLATE_STATUSES,
  VIOLATION_CODES,
  ZERO_INR,
  type AreaValue,
  type ArtefactType,
  type Charset,
  type ConstraintViolation,
  type Design,
  type ImageArea,
  type ImageValue,
  type Money,
  type PersonalisationArea,
  type PersonalisationTemplate,
  type TemplateStatus,
  type TextArea,
  type TextValue,
  type ValidationResult,
  type ViolationCode,
} from './types.ts'

export {
  MAX_UPLOAD_BYTES,
  countCharacters,
  validateDesign,
} from './validate.ts'

export {
  PricingDataError,
  noSurcharge,
  priceDesign,
  priceLine,
} from './pricing.ts'

/**
 * §14.4 step 2 — the upload allow-list, the size cap and the content sniffer.
 * Runs in the browser before the upload and again on the server against the
 * stored bytes, because the browser's answer is a courtesy and not evidence.
 */
export {
  ACCEPTED_MIME_TYPES,
  DERIVATIVE_KINDS,
  RECOGNISED_BUT_REJECTED,
  SNIFF_BYTES,
  TRANSCODE_REQUIRED_TYPES,
  UPLOAD_REFUSAL_CODES,
  UPLOAD_URL_TTL_SECONDS,
  decideUpload,
  derivativeKeyFor,
  requiresTranscode,
  sniffMimeType,
  storageKeyFor,
  type AcceptedMimeType,
  type DerivativeKind,
  type UploadDecision,
  type UploadRefusal,
  type UploadRefusalCode,
} from './upload.ts'

/**
 * §14.4's eight steps as a machine that cannot run them out of order (E4.3).
 *
 * The order lives in data rather than in a call stack, because these steps
 * resume from persisted state across processes and deploys — and once that is
 * true, "in order" stops being something the code's shape guarantees.
 */
export {
  NO_FACTS_YET,
  PIPELINE_HALT_CODES,
  PIPELINE_STEPS,
  ContentRefusedError,
  PipelineOrderError,
  UnreadableAssetError,
  haltForContentRefusal,
  haltForMissingTranscoder,
  haltForUnreadable,
  isReady,
  needsTranscoder,
  nextStep,
  recordStep,
  stepsCompleted,
  type PipelineFacts,
  type PipelineHalt,
  type PipelineHaltCode,
  type PipelineProgress,
  type PipelineStep,
  type PipelineStepResult,
} from './pipeline.ts'

/**
 * Step 6's policy — automated pre-moderation ahead of human review (I5, C3).
 *
 * Asymmetric on purpose: almost everything flags for a person, one combination
 * is refused without anyone opening it, and a classifier that does not answer
 * fails closed to `flagged` rather than to `passed`.
 */
export {
  ALL_MODERATION_CATEGORIES,
  ILLEGAL_COMBINATION,
  MODERATION_CATEGORIES,
  MODERATION_THRESHOLDS,
  classifierUnavailable,
  explainVerdict,
  moderationStatusFor,
  requiresEscalation,
  type ModerationCategory,
  type ModerationScores,
  type ModerationStatus,
  type ModerationVerdict,
} from './moderation.ts'

/**
 * §14.3's print specification, as arithmetic. `minResolutionForArea` is what
 * computes the `ImageArea.minResolutionPx` that `validateDesign` then checks —
 * the two halves of §14.4 step 5, which previously only had the second.
 */
/**
 * §19 / E4.5 — where an area lands on the product photograph.
 *
 * The composition of two coordinate systems the schema keeps apart: an area's
 * millimetres within the print, and the print's placement on the shot. Shared
 * by the studio preview, the proof render and the print artefact, because a
 * customer who approves a proof has approved a position (§14.3).
 */
export {
  PreviewGeometryError,
  TEXT_HEIGHT_FRACTION,
  areaWithinPrint,
  previewBoxFor,
  textHeightPct,
  type AreaGeometryMm,
  type PreviewBox,
  type PrintAreaPlacement,
  type PrintSizeMm,
} from './preview-geometry.ts'

export {
  MM_PER_INCH,
  PrintGeometryError,
  areaFitsTemplate,
  dpiAtPrintSize,
  minResolutionForArea,
  mmToPx,
  pxToMm,
} from './print-geometry.ts'
