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
  RECOGNISED_BUT_REJECTED,
  SNIFF_BYTES,
  TRANSCODE_REQUIRED_TYPES,
  UPLOAD_REFUSAL_CODES,
  UPLOAD_URL_TTL_SECONDS,
  decideUpload,
  requiresTranscode,
  sniffMimeType,
  storageKeyFor,
  type AcceptedMimeType,
  type UploadDecision,
  type UploadRefusal,
  type UploadRefusalCode,
} from './upload.ts'

/**
 * §14.3's print specification, as arithmetic. `minResolutionForArea` is what
 * computes the `ImageArea.minResolutionPx` that `validateDesign` then checks —
 * the two halves of §14.4 step 5, which previously only had the second.
 */
export {
  MM_PER_INCH,
  PrintGeometryError,
  areaFitsTemplate,
  dpiAtPrintSize,
  minResolutionForArea,
  mmToPx,
  pxToMm,
} from './print-geometry.ts'
