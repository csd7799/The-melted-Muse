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
