/**
 * The Melted Muse — The constraint engine (roadmap E4.2)
 *
 * One function, run in two places: in the browser as the customer types, and on
 * the server on every add-to-cart and every checkout.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE SAME CODE RUNS TWICE
 *
 * §27.2 requires the server to "validate again". Improvement I3 makes that
 * structurally true rather than a matter of discipline: there is one
 * implementation, so the two cannot drift, and a client that skips validation
 * entirely reaches exactly the same verdict.
 *
 * It also closes the half of gap G2 that is not about price. A template can
 * change while a design sits in a browser tab for an hour — a font retired, a
 * character limit tightened. Re-running this at add-to-cart is what catches it,
 * and it is why `validateDesign` takes the template as an argument rather than
 * trusting anything the design remembers about it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §14.4 The upload pipeline
 * @see §14.6 Emoji are excluded at the charset level
 * @see §27.2 Validate again on the server
 * @see §33.2 Errors state the problem AND the remedy
 * @see DECISIONS.md C2 (15 MB), C3 (moderation)
 */

import {
  CHARSETS,
  VIOLATION_CODES,
  type Charset,
  type ConstraintViolation,
  type Design,
  type ImageArea,
  type ImageValue,
  type PersonalisationArea,
  type PersonalisationTemplate,
  type TextArea,
  type TextValue,
  type ValidationResult,
} from './types.ts'

/**
 * 15 MB. Ruled in `DECISIONS.md` C2 — §14.4 says 15, §43.5 says 20, and the
 * stricter one in the pipeline spec wins. This constant is the single source
 * for the client validator, this engine and the storage bucket policy, so the
 * three cannot disagree.
 */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024

/**
 * Charsets as patterns.
 *
 * Anchored and applied to the whole string. Emoji are absent from every one of
 * them — that is what §14.6's "excluded at the charset level" means, and it is
 * why there is no emoji-stripping step anywhere in this package.
 */
const CHARSET_PATTERNS: Readonly<Record<Charset, RegExp>> = Object.freeze({
  [CHARSETS.LATIN_BASIC]: /^[A-Za-z0-9 .,'&!?()\-]*$/u,
  [CHARSETS.LATIN_EXTENDED]: /^[A-Za-z0-9À-ɏ .,'&!?()\-]*$/u,
  [CHARSETS.DEVANAGARI]: /^[ऀ-ॿ0-9 .,'&!?()\-]*$/u,
})

const CHARSET_LABELS: Readonly<Record<Charset, string>> = Object.freeze({
  [CHARSETS.LATIN_BASIC]: 'English letters, numbers and basic punctuation',
  [CHARSETS.LATIN_EXTENDED]: 'European letters, numbers and basic punctuation',
  [CHARSETS.DEVANAGARI]: 'Devanagari characters, numbers and basic punctuation',
})

const EMOJI_PATTERN = /\p{Extended_Pictographic}|️|‍/u

/**
 * Counts what a person would call characters, not UTF-16 code units.
 *
 * "मी" is one character to a customer and three to `String.length`. Charging a
 * Devanagari name against a 20-character limit by code unit would reject names
 * that fit — which is the kind of bug that only shows up after launch, and only
 * for some customers.
 */
export function countCharacters(text: string): number {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  let count = 0
  for (const _ of segmenter.segment(text)) count++
  return count
}

function isEmpty(value: { readonly type: string } | undefined): boolean {
  if (value === undefined) return true
  if (value.type === 'text') return (value as TextValue).text.trim().length === 0
  return false
}

/* ========================================================================== *
 * PER-AREA RULES
 * ========================================================================== */

function validateText(area: TextArea, value: TextValue): ConstraintViolation[] {
  const violations: ConstraintViolation[] = []

  // Emoji first. It is a charset failure, but "emoji are not supported" is a
  // remedy a customer can act on and "character not allowed" is not.
  if (EMOJI_PATTERN.test(value.text)) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.EMOJI_NOT_SUPPORTED,
      problem: 'Emoji cannot be printed or embroidered.',
      remedy: 'Remove the emoji. Words work beautifully here — try "with love" instead.',
    })
  } else if (!CHARSET_PATTERNS[area.allowedCharset].test(value.text)) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.CHARSET_NOT_ALLOWED,
      problem: `This area accepts ${CHARSET_LABELS[area.allowedCharset]}.`,
      remedy: 'Remove any special characters or symbols and try again.',
    })
  }

  const length = countCharacters(value.text)
  if (length > area.maxCharacters) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.MAX_CHARACTERS_EXCEEDED,
      problem: `${length} characters — this area holds ${area.maxCharacters}.`,
      remedy: `Shorten it by ${length - area.maxCharacters} character${length - area.maxCharacters === 1 ? '' : 's'}.`,
    })
  }

  if (!area.allowedFonts.includes(value.font)) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.FONT_NOT_ALLOWED,
      problem: `The font "${value.font}" is not available for this product.`,
      remedy: `Choose one of: ${area.allowedFonts.join(', ')}.`,
    })
  }

  if (!area.allowedColours.includes(value.colour)) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.COLOUR_NOT_ALLOWED,
      problem: 'That colour is not available for this product.',
      remedy: `Choose one of the ${area.allowedColours.length} available colours.`,
    })
  }

  return violations
}

function validateImage(area: ImageArea, value: ImageValue): ConstraintViolation[] {
  const violations: ConstraintViolation[] = []

  if (value.byteSize > MAX_UPLOAD_BYTES) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.FILE_TOO_LARGE,
      problem: `That file is ${(value.byteSize / 1024 / 1024).toFixed(1)} MB. The limit is 15 MB.`,
      remedy: 'Try a smaller version of the photo, or one exported at a lower quality.',
    })
  }

  // §14.4 step 3 is "non-negotiable": nothing unscanned reaches a cart.
  if (value.scanStatus === 'infected' || value.moderationStatus === 'rejected') {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.ASSET_REJECTED,
      problem: 'This image cannot be used.',
      remedy: 'Please upload a different photo, or contact us if you think this is a mistake.',
    })
  } else if (value.scanStatus !== 'clean') {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.ASSET_NOT_SCANNED,
      problem: 'This image is still being checked.',
      remedy: 'Give it a moment — it usually takes a few seconds.',
    })
  }

  // `flagged` deliberately does NOT block: C3 sends it to a human in the
  // proofing queue rather than refusing it in front of the customer (§30.4).

  const { width, height } = area.minResolutionPx
  if (value.widthPx < width || value.heightPx < height) {
    violations.push({
      areaId: area.id,
      code: VIOLATION_CODES.RESOLUTION_TOO_LOW,
      problem: `This photo is ${value.widthPx}×${value.heightPx}. It would print blurred at this size.`,
      remedy: `Upload a photo at least ${width}×${height} pixels — the original from your phone's camera roll usually is.`,
    })
  }

  return violations
}

/* ========================================================================== *
 * THE ENGINE
 * ========================================================================== */

export function validateDesign(
  template: PersonalisationTemplate,
  design: Design,
): ValidationResult {
  const violations: ConstraintViolation[] = []

  // A design may only be built on a template that survived the physical-sample
  // gate (I6, §32). A `draft` template on a live PDP is a configuration mistake,
  // and letting a customer buy from one is how an unverified template reaches
  // production.
  if (template.status !== 'published') {
    violations.push({
      areaId: '',
      code: VIOLATION_CODES.TEMPLATE_NOT_PUBLISHED,
      problem: 'This personalisation is not available at the moment.',
      remedy: 'Please try again shortly, or contact us and we will help.',
    })
  }

  const areasById = new Map<string, PersonalisationArea>(
    template.areas.map((area) => [area.id, area]),
  )

  // Values for areas this template does not have. Usually a stale client; the
  // interesting case is a probe for an area with a different price.
  for (const areaId of Object.keys(design.values)) {
    if (!areasById.has(areaId)) {
      violations.push({
        areaId,
        code: VIOLATION_CODES.UNKNOWN_AREA,
        problem: 'This design refers to an area that is not part of the product.',
        remedy: 'Refresh the page and configure it again — the product may have changed.',
      })
    }
  }

  for (const area of template.areas) {
    const value = design.values[area.id]

    if (isEmpty(value)) {
      if (area.optional !== true) {
        violations.push({
          areaId: area.id,
          code: VIOLATION_CODES.REQUIRED_AREA_EMPTY,
          problem: `"${area.name}" still needs to be filled in.`,
          remedy: 'Add your text or photo to continue.',
        })
      }
      continue
    }

    if (value === undefined) continue

    if (value.type !== area.type) {
      violations.push({
        areaId: area.id,
        code: VIOLATION_CODES.WRONG_VALUE_TYPE,
        problem: `"${area.name}" expects ${area.type === 'text' ? 'text' : 'a photo'}.`,
        remedy: `Provide ${area.type === 'text' ? 'text' : 'a photo'} for this area.`,
      })
      continue
    }

    violations.push(
      ...(area.type === 'text'
        ? validateText(area, value as TextValue)
        : validateImage(area, value as ImageValue)),
    )
  }

  return { valid: violations.length === 0, violations: Object.freeze(violations) }
}
