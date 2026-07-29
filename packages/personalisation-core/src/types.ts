/**
 * The Melted Muse — Personalisation domain types
 *
 * The template, area and design model from §28.2, as the pure domain sees it.
 * These are **not** the database rows and **not** the API shapes — they are the
 * subset of both that the constraint engine and the pricing function need. The
 * repository layer maps rows onto these; the route layer maps these onto the
 * contract.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE THIS WHOLE PACKAGE EXISTS TO ENFORCE (§27.2)
 *
 *   "The server owns every number that becomes money."
 *
 * §27.2 calls a client-supplied price "the single most commonly exploited
 * weakness in custom e-commerce builds", and the roadmap carries it as risk R7.
 * So there is no `price` field on `Design` below. Not ignored — absent. A type
 * that cannot represent a client-supplied price cannot be used to accept one,
 * and the compiler enforces that everywhere, forever, for free.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14 Personalisation
 * @see §27.2 Server-side validation and pricing
 * @see §28.2 personalisation_template, personalisation_area, design
 * @see DECISIONS.md C2 (15 MB cap), C3 (moderation)
 */

/* ========================================================================== *
 * MONEY (§43.4)
 * ========================================================================== */

/**
 * Integer minor units with an explicit currency. No floating point at any
 * layer — including analytics payloads. ₹1,499.00 is `{ amountMinor: 149900 }`.
 */
export interface Money {
  readonly amountMinor: number
  readonly currency: 'INR'
}

export const ZERO_INR: Money = Object.freeze({ amountMinor: 0, currency: 'INR' })

/* ========================================================================== *
 * RETENTION (§14.4 step 8, §30.3)
 * ========================================================================== */

/**
 * 30 days. §14.4 step 8: "uploads for abandoned carts are deleted after 30
 * days; uploads attached to orders are retained for the reorder window, then
 * purged on schedule (§30)."
 *
 * Only the first clause is this constant. The reorder window is a different
 * policy on a different clock, and collapsing the two into one number is how a
 * customer's reorder link stops working a month after they bought.
 *
 * Lives here rather than in the route that sets `expires_at` because the
 * retention sweeper needs the same figure, and two copies of a deletion deadline
 * is one copy too many.
 */
export const DRAFT_DESIGN_TTL_DAYS = 30

/* ========================================================================== *
 * TEMPLATE AND AREAS (§28.2)
 * ========================================================================== */

export const ARTEFACT_TYPES = {
  /** T-shirt DTF/DTG and anything else that consumes a raster at a stated DPI. */
  PRINT_RASTER: 'print_raster',
  /** Candle label, box sleeve — vector, cut paths, spot colours. */
  PRINT_VECTOR: 'print_vector',
  /** Teddy bears. Produced by manual digitising, never by a renderer (D3). */
  EMBROIDERY_STITCH: 'embroidery_stitch',
} as const

export type ArtefactType = (typeof ARTEFACT_TYPES)[keyof typeof ARTEFACT_TYPES]

export const TEMPLATE_STATUSES = {
  DRAFT: 'draft',
  /** A physical sample has been requested but not yet verified (I6, §32). */
  SAMPLE_PENDING: 'sample_pending',
  PUBLISHED: 'published',
  RETIRED: 'retired',
} as const

export type TemplateStatus =
  (typeof TEMPLATE_STATUSES)[keyof typeof TEMPLATE_STATUSES]

/**
 * Character sets an area may accept.
 *
 * §14.6 excludes emoji **at the charset level** rather than by filtering them
 * out afterwards. The distinction matters: a filter silently changes what the
 * customer typed and prints something they did not approve. A charset rejects
 * it, says so, and offers a remedy — which is also what §33.2 requires.
 */
export const CHARSETS = {
  LATIN_BASIC: 'latin_basic',
  LATIN_EXTENDED: 'latin_extended',
  DEVANAGARI: 'devanagari',
} as const

export type Charset = (typeof CHARSETS)[keyof typeof CHARSETS]

interface AreaBase {
  readonly id: string
  readonly name: string
  /** Surcharge added when this area carries content. Integer paise, never negative (§43.4). */
  readonly priceDeltaMinor: number
  /** An area the customer may leave empty — e.g. an optional second line. */
  readonly optional?: boolean
}

export interface TextArea extends AreaBase {
  readonly type: 'text'
  readonly maxCharacters: number
  readonly allowedCharset: Charset
  readonly allowedFonts: readonly string[]
  readonly allowedColours: readonly string[]
}

export interface ImageArea extends AreaBase {
  readonly type: 'image'
  /**
   * Minimum pixel dimensions for this area to print at the template's required
   * DPI at its physical size. Computed when the template is created, stored, and
   * checked here — §14.4 step 5.
   */
  readonly minResolutionPx: { readonly width: number; readonly height: number }
}

export type PersonalisationArea = TextArea | ImageArea

export interface PersonalisationTemplate {
  readonly id: string
  readonly productId: string
  readonly artefactType: ArtefactType
  readonly status: TemplateStatus
  readonly requiredDpi: number
  readonly areas: readonly PersonalisationArea[]
}

/* ========================================================================== *
 * DESIGN — what the customer configured
 * ========================================================================== */

export interface TextValue {
  readonly type: 'text'
  readonly text: string
  readonly font: string
  readonly colour: string
}

export interface ImageValue {
  readonly type: 'image'
  readonly assetId: string
  readonly widthPx: number
  readonly heightPx: number
  readonly byteSize: number
  /** §14.4 step 3 — an asset may not attach to a cart until it is clean. */
  readonly scanStatus: 'pending' | 'clean' | 'infected'
  /** C3 / I5 — automated pre-screening ahead of human review. `flagged` still reaches a person. */
  readonly moderationStatus: 'pending' | 'passed' | 'flagged' | 'rejected'
}

export type AreaValue = TextValue | ImageValue

export interface Design {
  readonly id: string
  readonly templateId: string
  /** Area id → what the customer put there. Areas absent from this map are empty. */
  readonly values: Readonly<Record<string, AreaValue>>
  // NOTE: there is deliberately no `price` here. See the header of this file.
}

/* ========================================================================== *
 * VIOLATIONS (§33.2)
 * ========================================================================== */

/**
 * Codes are contract — they appear in `packages/contracts/openapi.yaml` as
 * `ConstraintViolation.code`, and a parity test asserts the two lists agree.
 */
export const VIOLATION_CODES = {
  MAX_CHARACTERS_EXCEEDED: 'max_characters_exceeded',
  CHARSET_NOT_ALLOWED: 'charset_not_allowed',
  FONT_NOT_ALLOWED: 'font_not_allowed',
  COLOUR_NOT_ALLOWED: 'colour_not_allowed',
  RESOLUTION_TOO_LOW: 'resolution_too_low',
  FILE_TOO_LARGE: 'file_too_large',
  EMOJI_NOT_SUPPORTED: 'emoji_not_supported',
  REQUIRED_AREA_EMPTY: 'required_area_empty',
  UNKNOWN_AREA: 'unknown_area',
  WRONG_VALUE_TYPE: 'wrong_value_type',
  ASSET_NOT_SCANNED: 'asset_not_scanned',
  ASSET_REJECTED: 'asset_rejected',
  TEMPLATE_NOT_PUBLISHED: 'template_not_published',
} as const

export type ViolationCode = (typeof VIOLATION_CODES)[keyof typeof VIOLATION_CODES]

/**
 * §33.2: an upload or constraint error states **the problem and the remedy**.
 * A message that only says "invalid" is a support ticket, and on the studio —
 * the hardest surface on the site for accessibility (§33.2, risk R10) — it is
 * also a dead end for a screen-reader user.
 */
export interface ConstraintViolation {
  readonly areaId: string
  readonly code: ViolationCode
  readonly problem: string
  readonly remedy: string
}

export interface ValidationResult {
  readonly valid: boolean
  readonly violations: readonly ConstraintViolation[]
}
