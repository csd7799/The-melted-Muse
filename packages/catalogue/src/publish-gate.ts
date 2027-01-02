/**
 * §7.1 — the five-shot publish gate.
 *
 * > "No product goes live without the first five. This is a gate, enforced in
 * >  the admin panel by requiring the slots to be filled before a product can be
 * >  published."
 *
 * The specification's own framing is why this is code rather than a checklist:
 * §7 opens with "photography is the highest-leverage spend in this entire
 * project and the most common thing to under-budget", and §11.2a adds that when
 * the shoot budget is constrained — "and it will be" — the failure mode is
 * half-shooting four categories. A gate that can be talked past during a festive
 * rush is not a gate. This one returns blockers, and the route refuses.
 *
 * WHAT THIS IS NOT: a quality judgement. It cannot tell a beautiful hero shot
 * from an ugly one. It asserts the five slots exist, at the ratio §7.1 specifies,
 * at a resolution that will survive the PDP's zoom, with alt text. Everything
 * else is the owner's eye.
 */

import {
  CatalogueDataError,
  SHOT_TYPES,
  type AspectRatio,
  type ProductShot,
  type ShotType,
} from './types.ts'

/**
 * The five mandatory shots with the spec each must satisfy, in §7.1's order.
 *
 * `purpose` is carried through into the blocker message on purpose. An owner
 * looking at "scale_reference is missing" learns what to upload; an owner looking
 * at "scale reference — answers 'how big is it', the single most common
 * pre-purchase question and a major returns driver" learns why to bother, which
 * is the difference between a gate that gets satisfied and one that gets
 * resented.
 */
export const MANDATORY_SHOTS: readonly {
  readonly shot_type: ShotType
  readonly aspect_ratio: AspectRatio
  readonly purpose: string
}[] = [
  {
    shot_type: SHOT_TYPES.HERO_LIFESTYLE,
    aspect_ratio: '4:5',
    purpose:
      'the image that sells the feeling — styled in a real setting, lit as if at the time of day the product belongs to',
  },
  {
    shot_type: SHOT_TYPES.CLEAN_PRODUCT,
    aspect_ratio: '1:1',
    purpose:
      'detail and honesty — cream or neutral background, not stark white, which breaks the palette',
  },
  {
    shot_type: SHOT_TYPES.SCALE_REFERENCE,
    aspect_ratio: '4:5',
    purpose:
      'answers "how big is it" — the most common pre-purchase question and a major returns driver',
  },
  {
    shot_type: SHOT_TYPES.TEXTURE_CLOSEUP,
    aspect_ratio: '1:1',
    purpose: 'proof of quality — the wax surface, the embroidery stitch, the print edge',
  },
  {
    shot_type: SHOT_TYPES.PACKAGING_GIFT,
    aspect_ratio: '4:5',
    purpose: 'answers "will it look like a gift when it arrives" (§8)',
  },
] as const

/**
 * §7.1's resolution floor, in pixels on the short edge.
 *
 * **A deliberate reading, flagged rather than assumed.** §7.1 prints
 * "min 2000px on the short edge" against shot 1 only; shots 2–5 carry a ratio
 * and a composition note but no pixel figure. Two readings are available: the
 * floor is a hero-only requirement, or it is the studio standard stated once and
 * inherited.
 *
 * This takes the second, because the first produces an absurdity — a 900px
 * texture macro is precisely the shot where resolution is the entire point, and
 * §12.1's PDP zooms it. Applying the floor to all five costs nothing at shoot
 * time (no camera worth using produces less) and prevents a launch-day gallery
 * where one image is visibly soft.
 *
 * Tracked in `docs/archive/OPEN_QUESTIONS.md` as OQ17. If the owner rules the other way,
 * change this constant to a per-shot field on `MANDATORY_SHOTS` — the gate
 * already reads it per shot.
 */
export const MIN_SHORT_EDGE_PX = 2000

/** Machine-readable causes. A client switches on these; it never parses `message`. */
export const BLOCKER_CODES = {
  SHOT_MISSING: 'shot_missing',
  WRONG_ASPECT_RATIO: 'wrong_aspect_ratio',
  BELOW_MINIMUM_RESOLUTION: 'below_minimum_resolution',
  ALT_TEXT_MISSING: 'alt_text_missing',
  BUNDLE_WITHOUT_COMPONENTS: 'bundle_without_components',
  BUNDLE_WITHOUT_HERO: 'bundle_without_hero',
} as const

export type BlockerCode = (typeof BLOCKER_CODES)[keyof typeof BLOCKER_CODES]

/**
 * One reason a product may not go live.
 *
 * `problem` and `remedy` are separate fields because §33.2 requires errors to
 * state "the problem *and* the remedy". It says that about the personalisation
 * studio; it is just as true of an admin screen, where the person reading it is
 * the one who has to fix it.
 */
export type PublishBlocker = {
  readonly code: BlockerCode
  readonly shot_type: ShotType | null
  readonly problem: string
  readonly remedy: string
}

export type PublishGateResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly blockers: readonly PublishBlocker[] }

/** What the gate needs to know about the product beyond its shots. */
export type PublishCandidate = {
  readonly shots: readonly ProductShot[]
  /**
   * Present only for bundles (§21.3). A bundle with no components has no
   * derivable availability and no inheritable lead time, so it would publish as a
   * page that can be added to a cart and never fulfilled.
   */
  readonly bundle_component_count?: number
  readonly is_bundle?: boolean

  /**
   * Does the bundle contain at least one hero-collection product? §11.2a's
   * "what it must not do" column for bundles: they must not "exist as a bundle
   * of supporting items with no hero in them".
   *
   * Optional, and its absence is not a blocker — a caller that has not resolved
   * the components cannot assert this either way, and a gate that fails on
   * missing information rather than on bad information is a gate people route
   * around.
   */
  readonly bundle_contains_hero?: boolean
}

/** Reduce a pixel size to §7.1's ratio vocabulary, or `null` if it is neither. */
function aspectRatioOf(width: number, height: number): AspectRatio | null {
  if (width <= 0 || height <= 0) {
    throw new CatalogueDataError(
      `A shot has a non-positive dimension (${width}×${height}). ` +
        `Dimensions come from the file itself; a zero here means the upload pipeline did not read it.`,
    )
  }
  // Compared as a cross-multiplication rather than a division: 4/5 and 1/1 are
  // both exact in binary floating point, but 1600/2000 is not obliged to be, and
  // an epsilon comparison invites a "close enough" ratio that is visibly wrong
  // in a fixed aspect-ratio slot (§5.6).
  if (width * 5 === height * 4) return '4:5'
  if (width === height) return '1:1'
  return null
}

/**
 * Evaluate §7.1's gate.
 *
 * Returns **every** blocker rather than the first. An owner uploading a gallery
 * should learn all four things that are wrong in one pass; a gate that reveals
 * them one at a time turns a five-minute fix into five round trips, and that is
 * how a gate acquires a "just publish it anyway" override.
 */
export function evaluatePublishGate(candidate: PublishCandidate): PublishGateResult {
  const blockers: PublishBlocker[] = []

  for (const required of MANDATORY_SHOTS) {
    const supplied = candidate.shots.filter((shot) => shot.shot_type === required.shot_type)

    if (supplied.length === 0) {
      blockers.push({
        code: BLOCKER_CODES.SHOT_MISSING,
        shot_type: required.shot_type,
        problem: `The mandatory shot \`${required.shot_type}\` has not been uploaded.`,
        remedy:
          `Upload a ${required.aspect_ratio} image of at least ${MIN_SHORT_EDGE_PX}px on the short edge — ` +
          `${required.purpose}.`,
      })
      continue
    }

    // Every supplied shot in a mandatory slot is checked, not just the first.
    // An owner who uploads two hero shots and publishes gets both on the PDP;
    // validating one and ignoring the other means the gate passes and the page
    // still shows a soft image.
    for (const shot of supplied) {
      if (shot.alt_text.trim() === '') {
        blockers.push({
          code: BLOCKER_CODES.ALT_TEXT_MISSING,
          shot_type: shot.shot_type,
          problem: `\`${shot.shot_type}\` has no alt text.`,
          remedy:
            'Describe what the photograph shows, for a customer using a screen reader (§33.1). ' +
            'Alt text is also what the image contributes to search (§25.2).',
        })
      }

      const actual = aspectRatioOf(shot.width_px, shot.height_px)
      if (actual !== required.aspect_ratio) {
        blockers.push({
          code: BLOCKER_CODES.WRONG_ASPECT_RATIO,
          shot_type: shot.shot_type,
          problem:
            `\`${shot.shot_type}\` is ${shot.width_px}×${shot.height_px}` +
            `${actual === null ? '' : ` (${actual})`}, but §7.1 specifies ${required.aspect_ratio}.`,
          remedy:
            `Re-crop to ${required.aspect_ratio}. The storefront renders this slot at a fixed ratio (§5.6), ` +
            'so an off-ratio file is letterboxed or cropped by the browser rather than by you.',
        })
      }

      const shortEdge = Math.min(shot.width_px, shot.height_px)
      if (shortEdge < MIN_SHORT_EDGE_PX) {
        blockers.push({
          code: BLOCKER_CODES.BELOW_MINIMUM_RESOLUTION,
          shot_type: shot.shot_type,
          problem: `\`${shot.shot_type}\` is ${shortEdge}px on the short edge; §7.1 requires ${MIN_SHORT_EDGE_PX}px.`,
          remedy:
            'Re-export from the original capture rather than upscaling — an upscaled file passes this check ' +
            'and still looks soft when the PDP zooms it.',
        })
      }
    }
  }

  // §21.3: a bundle "draws stock from its component variants so inventory stays
  // accurate", and its lead time is "the longest lead time of its components".
  // With no components, both of those are undefined — the page would be
  // purchasable with an availability nothing computes.
  if (candidate.is_bundle === true && (candidate.bundle_component_count ?? 0) === 0) {
    blockers.push({
      code: BLOCKER_CODES.BUNDLE_WITHOUT_COMPONENTS,
      shot_type: null,
      problem: 'This product is a bundle but has no components.',
      remedy:
        'Add the component variants and their per-bundle quantities. A bundle derives both its availability ' +
        'and its lead time from them (§21.3); with none, it would sell with neither.',
    })
  }

  // §11.2a, the bundles row of "what it must not do": a bundle must not "exist
  // as a bundle of supporting items with no hero in them". §11.2a's stated job
  // for bundles is to "raise average order value by pairing the hero with a
  // supporting item" — a teddy-and-t-shirt box is a general gift shop's
  // product, which is the outcome §4.3 exists to prevent.
  if (candidate.is_bundle === true && candidate.bundle_contains_hero === false) {
    blockers.push({
      code: BLOCKER_CODES.BUNDLE_WITHOUT_HERO,
      shot_type: null,
      problem: 'This bundle contains no product from the hero collection.',
      remedy:
        'Add the personalised candle, or a variant of it, as a component. §11.2a gives bundles one ' +
        'job — pairing the hero with a supporting item — and a bundle of supporting items only ' +
        'competes with the hero for the same order.',
    })
  }

  return blockers.length === 0 ? { ok: true } : { ok: false, blockers }
}
