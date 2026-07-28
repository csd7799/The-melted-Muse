/**
 * The Melted Muse — Design Tokens
 *
 * The single source of truth for every design value in the project.
 * Derived from Website Planning Document v6.0, §5 (Brand Identity & Design System).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE (§5.1)
 *
 *   "No colour appears anywhere in the codebase as a raw hex value.
 *    Every colour is referenced through a token."
 *
 * This file is the only place a hex value may appear. Everywhere else — Tailwind
 * config, CSS variables, components, email templates — consumes these constants.
 * The rule is enforced by the `no-raw-hex` lint rule, not by convention.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * This module has ZERO dependencies by design. It imports nothing — not React,
 * not Tailwind, not a CSS-in-JS runtime. That constraint is what allows the same
 * values to drive the storefront, the admin panel, transactional email templates,
 * and any future surface, without one of them drifting from the others.
 *
 * @see §5.1 Colour tokens
 * @see §5.2 Typography
 * @see §5.3 Spacing, radius, elevation, motion
 * @see §5.3a Signature motion vocabulary
 * @see §5.5 Accessibility constraints on the palette
 * @see §5.6 Imagery direction
 * @see §43.6 "Design tokens from §5 exist in code, not only in Figma"
 */

/* ========================================================================== *
 * COLOUR — BRAND (§5.1)
 *
 * Brand tokens describe the brand's own palette. They are kept separate from
 * the semantic tokens below because §5.1 requires it: keeping `brand.rose` and
 * `state.error` in one object is how a sale badge eventually renders in the
 * error colour.
 * ========================================================================== */

export const brandColour = {
  /**
   * Primary text, headings, brand anchor — evokes wax and wood.
   *
   * On an amber fill it measures 4.08:1 — large text only (24px+), not a
   * normal-size button label. See `amberDeep` for where the primary button went.
   */
  espresso: '#3D2B1F',

  /**
   * Decorative accent: highlights, price tags, active states, the §5.3a glow.
   *
   * ⚠ MEASURES 2.93:1 AGAINST `cream` — computed by `contrast.test.ts`, not
   * carried from §5.5, which records "roughly 3:1". The difference decides
   * something: 2.93 is BELOW the 3:1 WCAG floor, so amber on cream fails normal
   * text (4.5:1), large text AND non-text UI such as borders, icons and focus
   * indicators. §5.5 believed it cleared the last of those. It does not.
   *
   * Still correct as a FILL beneath sufficiently contrasting content, and as
   * decoration carrying no meaning. Anywhere the colour must be PERCEIVED —
   * text, a border, an icon, a focus ring — use `amberDeep`.
   */
  amber: '#C97B3D',

  /**
   * Accessible amber: primary buttons, text, links, borders, focus rings.
   *
   * 4.79:1 against `cream` — clears normal text, and clears the 3:1 non-text
   * floor as a fill, so a primary button is perceivable against the page
   * without a border.
   *
   * THIS IS THE PRIMARY BUTTON FILL (§5.4), not `amber`. §5.5 assumed espresso
   * on an amber fill was "comfortably readable"; measurement puts that pairing
   * at 4.08:1, below the 4.5:1 floor for a normal-size label. The fill moved
   * here and the label is `text.onAmberDeep`.
   */
  amberDeep: '#9C5A24',

  /**
   * Secondary accent: sale tags, custom-order badges, limited editions.
   *
   * 4.56:1 against `cream`. Darkened from §5.1's `#B85C57`, which measured
   * 3.97:1 — below the 4.5:1 floor.
   *
   * §5.1 does not say whether rose is the badge's FILL or its TEXT, and the two
   * readings have different requirements. This value satisfies both, because
   * they are the same comparison: rose-text-on-cream and cream-text-on-rose
   * both measure 4.56:1. The ambiguity no longer has to be resolved.
   */
  rose: '#A95550',

  /**
   * Page background — keeps the site soft and premium instead of stark white.
   * Every contrast ratio noted in this file is measured against this value.
   */
  cream: '#F7F1E8',
} as const;

/* ========================================================================== *
 * COLOUR — SURFACE, TEXT, BORDER (§5.1)
 * ========================================================================== */

export const surfaceColour = {
  /** Product cards and panels, lifted off the cream background. */
  card: '#FFFFFF',
  /** The page canvas. Aliased from brand.cream so pages never reach for white. */
  page: brandColour.cream,
} as const;

export const textColour = {
  /** Body copy. */
  body: '#3A3A3A',
  /**
   * Secondary text, captions, helper text.
   *
   * 4.51:1 against the page background. Darkened from §5.1's `#7A7068`, which
   * measured 4.30:1 — below the 4.5:1 floor for the normal-size text this token
   * exists to colour. The change is three percent and is not perceptible;
   * the failure it fixes was not perceptible either, which is the point.
   */
  muted: '#766D65',
  /** Headings and brand-anchored text. */
  heading: brandColour.espresso,
  /**
   * Foreground on an `amber` fill. Never white (§5.5) — fixed here at the token
   * level once, rather than being re-decided per component.
   *
   * ⚠ 4.08:1. LARGE TEXT ONLY (24px+). Legal for a display-size label on an
   * amber panel; not legal for a normal-size button label, which is why the
   * primary button uses `onAmberDeep` on an `amberDeep` fill instead.
   */
  onAmber: brandColour.espresso,

  /**
   * Foreground on an `amberDeep` fill — the primary button label (§5.4).
   *
   * 4.79:1. Cream rather than pure white: §5.5's ruling is "buttons need dark
   * text, not white", and its reasoning was that white on the LIGHT amber is
   * uncomfortable. On the dark `amberDeep` fill a dark label is impossible
   * (espresso measures 2.49:1), so the label must be light — and `cream` is the
   * brand's own light, consistent with §5.1 keeping the site "soft and premium
   * instead of stark white". Pure white would also pass, at 5.38:1, if a future
   * ruling prefers it.
   */
  onAmberDeep: brandColour.cream,
} as const;

export const borderColour = {
  /** Card borders, dividers, input outlines. */
  subtle: '#E4DACC',
} as const;

/* ========================================================================== *
 * COLOUR — SEMANTIC STATE (§5.1)
 *
 * Deliberately a separate object from `brandColour`. These communicate status,
 * never brand identity.
 *
 * §5.5: "Never signal with colour alone. Sale, low stock, and out of stock must
 * each carry a label or icon as well as a colour." That is a component
 * obligation; these tokens only supply the colour half of the signal.
 * ========================================================================== */

export const stateColour = {
  /** In stock, order confirmed, proof approved. 5.21:1 on the page background. */
  success: '#3F6F4B',

  /**
   * Low stock, made-to-order lead time — AS A FILL OR TINT ONLY.
   *
   * ⚠ 2.88:1 against `cream`, which is below even the 3:1 non-text floor. This
   * colour cannot carry meaning on its own: not as text, not as a lone icon,
   * not as a status dot. Use `warningDeep` for anything a reader must decode.
   *
   * Kept at §5.1's value rather than darkened because it is the golden tone the
   * made-to-order messaging is built around, and because the palette already
   * has a pattern for this exact problem — see `brand.amber` / `brand.amberDeep`.
   */
  warning: '#B8862B',

  /**
   * The readable variant of `warning`, for text and meaning-bearing icons.
   *
   * 4.55:1 against the page background. Same relationship to `warning` that
   * `brand.amberDeep` has to `brand.amber`, for the same reason (§5.5).
   */
  warningDeep: '#8E6721',

  /** Form errors, payment failure, out of stock. 5.79:1 on the page background. */
  error: '#A33B32',
} as const;

/**
 * The complete palette, grouped as it is referenced.
 * Consumers should prefer this over the individual exports above.
 */
export const colour = {
  brand: brandColour,
  surface: surfaceColour,
  text: textColour,
  border: borderColour,
  state: stateColour,
} as const;

/**
 * Machine-readable accessibility metadata for the palette (§5.5).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THESE ARE MEASURED VALUES, NOT THE DOCUMENT'S.
 *
 * §5.5 closes with "all ratios above are approximate and must be verified with
 * a contrast checker against the final hex values during design QA". That was
 * done — by `contrast.test.ts`, which recomputes every ratio from the hex on
 * every commit — and three of the document's figures were wrong in a way that
 * changed a decision:
 *
 *   amber on cream       §5.5 said ~3.0   → measured 2.93   (below the 3:1 floor)
 *   amberDeep on cream   §5.5 said ~4.8   → measured 4.79   (correct)
 *   espresso on amber    §5.5 said ~4.6   → measured 4.08   (below the 4.5 floor)
 *
 * The last of those is why the primary button moved to an `amberDeep` fill.
 *
 * Values here are rounded to two decimals, the convention for quoting contrast.
 * `contrast.test.ts` asserts each against the hex within a tenth, so this block
 * cannot drift from the palette it describes.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const colourContrast = {
  amberOnCream: {
    ratio: 2.93,
    usableForBodyText: false,
    /** 2.93 < 3.0. §5.5 believed this passed; it does not. */
    usableForLargeText: false,
    /** 2.93 < 3.0 — so not legal for borders, icons or focus indicators either. */
    usableForNonTextUi: false,
    textSafeAlternative: 'brand.amberDeep',
  },
  amberDeepOnCream: {
    ratio: 4.79,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
  espressoOnAmber: {
    ratio: 4.08,
    /** 4.08 < 4.5. The reason the primary button is not an amber fill. */
    usableForBodyText: false,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: 'text.onAmberDeep',
  },
  creamOnAmberDeep: {
    ratio: 4.79,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
  mutedOnCream: {
    ratio: 4.51,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
  roseOnCream: {
    ratio: 4.56,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
  warningOnCream: {
    ratio: 2.88,
    usableForBodyText: false,
    usableForLargeText: false,
    /** Below 3:1 — not legal as a status dot or a lone icon either. */
    usableForNonTextUi: false,
    textSafeAlternative: 'state.warningDeep',
  },
  warningDeepOnCream: {
    ratio: 4.55,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
} as const;

/* ========================================================================== *
 * TYPOGRAPHY (§5.2)
 *
 * Two families only. A decorative face carries the artisanal feel; a highly
 * legible sans-serif carries every piece of information the customer must act on.
 * ========================================================================== */

export const fontFamily = {
  /**
   * Display / headings: page titles, section headings, hero copy, product names.
   *
   * @pending §42.1 #10 — the owner has not yet ruled between Playfair Display
   * and Fraunces (§5.2 offers both). Fraunces is the default here because it is
   * a variable font: one file covers every weight, it subsets cleanly, and it
   * has a workable metric-matched fallback — all three required by §29.3.
   * Changing this choice is a one-line edit in this file and nowhere else.
   */
  display: ['Fraunces', 'Georgia', 'Times New Roman', 'serif'],

  /**
   * Body / UI: descriptions, prices, buttons, forms, checkout, admin.
   * Everything the customer must read quickly or type into.
   *
   * @pending §42.1 #10 — §5.2 offers Inter or Poppins. Inter is the default for
   * the same variable-font and metric-matching reasons as above.
   */
  body: ['Inter', 'system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
} as const;

/**
 * Minimum permitted size for the display face, in pixels (§5.2).
 *
 * "Never below 20px — at small sizes the character that makes it feel artisanal
 * becomes noise."
 */
export const minDisplayFontSize = 20;

/**
 * Type scale (§5.2).
 *
 * A fixed scale prevents the drift where every page invents its own heading size.
 * `size` and `lineHeight` are desktop values. Where `mobileSize` is present, the
 * step-down applies — §5.2 steps mobile down one level for DISPLAY SIZES ONLY;
 * headings and body text are identical across breakpoints, which is why only the
 * two display entries carry a mobile value.
 */
export const typeScale = {
  'display.xl': {
    size: 48,
    lineHeight: 1.15,
    mobileSize: 36,
    family: 'display',
    appliedTo: 'Homepage hero heading',
  },
  'display.lg': {
    size: 36,
    lineHeight: 1.2,
    mobileSize: 28,
    family: 'display',
    appliedTo: 'Page titles, category banners',
  },
  'heading.md': {
    size: 28,
    lineHeight: 1.3,
    mobileSize: null,
    family: 'display',
    appliedTo: 'Section headings',
  },
  'heading.sm': {
    size: 20,
    lineHeight: 1.4,
    mobileSize: null,
    family: 'display',
    appliedTo: 'Card titles, product names, accordion headers',
  },
  'body.lg': {
    size: 17,
    lineHeight: 1.6,
    mobileSize: null,
    family: 'body',
    appliedTo: 'Product descriptions, story copy',
  },
  'body.md': {
    size: 15,
    lineHeight: 1.6,
    mobileSize: null,
    family: 'body',
    appliedTo: 'Default UI text, forms, table content',
  },
  'body.sm': {
    size: 13,
    lineHeight: 1.5,
    mobileSize: null,
    family: 'body',
    appliedTo: 'Captions, helper text, legal, badges',
  },
} as const;

/**
 * Numerals (§5.2).
 *
 * "Prices, quantities, order numbers, countdowns — so digits do not shift width
 * as they change." Applied via font-feature-settings on the body family.
 */
export const numerals = {
  fontFeatureSettings: "'tnum' 1",
  fontVariantNumeric: 'tabular-nums',
} as const;

/* ========================================================================== *
 * SPACING (§5.3)
 *
 * "Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96 px. Nothing in between."
 *
 * The keys are the pixel values themselves rather than t-shirt sizes, because
 * a scale with gaps in it (there is no 20, no 40) is clearer when named by what
 * it is. An arbitrary value in a component is a review failure.
 * ========================================================================== */

export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  6: 24,
  8: 32,
  12: 48,
  16: 64,
  24: 96,
} as const;

/* ========================================================================== *
 * RADIUS (§5.3)
 *
 * "Rounded corners throughout to match the cozy feeling rather than sharp
 * corporate edges."
 * ========================================================================== */

export const radius = {
  /** Inputs, badges. */
  sm: 6,
  /** Cards, buttons. */
  md: 12,
  /** Images, modals, hero panels. */
  lg: 20,
  /** Pills and fully-rounded controls. Not from §5.3; see `full` note below. */
  full: 9999,
} as const;

/* ========================================================================== *
 * ELEVATION (§5.3, §5.3a)
 *
 * "Two shadow levels only. Rest and raised. Warm shadows: use a brown-black
 * rather than pure black, so cards do not look cold against cream."
 *
 * The brown-black is derived from brand.espresso (61, 43, 31) rather than being
 * a new invented colour — which is why these are rgba() strings and not hex.
 * ========================================================================== */

export const elevation = {
  /** Resting state for cards and panels. Subtle, warm-tinted. */
  rest: '0 1px 2px rgba(61, 43, 31, 0.06), 0 2px 8px rgba(61, 43, 31, 0.04)',

  /** Hover and modals. */
  raised: '0 4px 12px rgba(61, 43, 31, 0.10), 0 12px 28px rgba(61, 43, 31, 0.08)',

  /**
   * The "warm glow" from §5.3a's signature motion vocabulary: product cards gain
   * a soft AMBER shadow on hover rather than a grey one.
   *
   * This is a third level, which sits in tension with §5.3's "two shadow levels
   * only". It is included because §5.3a adds it explicitly and describes it as
   * "cheap, brand-specific, and applies everywhere the catalogue appears" —
   * a later section overriding an earlier one. Flagged here so the exception is
   * visible rather than looking like drift.
   */
  glow: '0 2px 4px rgba(61, 43, 31, 0.06), 0 8px 24px rgba(201, 123, 61, 0.18)',
} as const;

/* ========================================================================== *
 * MOTION (§5.3, §5.3a)
 * ========================================================================== */

export const motionDuration = {
  /** Micro-interactions: hover, focus, small state changes. */
  micro: 150,
  /** Standard transitions. */
  standard: 250,
  /** Page or panel transitions. */
  panel: 400,
  /** The "wick catch" — hero unlit → lit, once per session (§5.3a). */
  wickCatch: 800,
} as const;

export const motionEasing = {
  /** Entrances. */
  entrance: 'cubic-bezier(0.16, 1, 0.3, 1)',
  /** Movement between two states. */
  movement: 'cubic-bezier(0.4, 0, 0.2, 1)',
  /**
   * "Wax settle" on add-to-cart and proof-approved confirmations (§5.3a).
   * Motion is most valuable where the customer is anxious about whether
   * something worked.
   */
  settle: 'cubic-bezier(0.34, 1.2, 0.64, 1)',
} as const;

/**
 * The motion budget from §5.3a, described there as non-negotiable.
 *
 * Encoded as data so the CI bundle-size check asserts against the same number
 * the designer was given, rather than against a number someone remembered.
 */
export const motionBudget = {
  /** Total animation JavaScript, gzipped. */
  maxJsKb: 15,
  /** No motion on the LCP element — it is measured (§0.5, §29.1). */
  allowedOnLcpElement: false,
  /** Nothing animates on a loop. */
  allowLooping: false,
  /**
   * prefers-reduced-motion is honoured by REMOVING the animation, not by
   * shortening it (§5.3a).
   */
  reducedMotionStrategy: 'remove',
  /**
   * Only transform and opacity animate without forcing layout. Any effect that
   * cannot be built from these two is out of scope (§5.3a).
   */
  animatableProperties: ['transform', 'opacity'],
} as const;

/* ========================================================================== *
 * IMAGERY (§5.6)
 *
 * "Every image slot in every component has a fixed aspect ratio and a defined
 * role, so that swapping a photograph never changes a layout."
 *
 * Fixed ratios are also how §29.1's CLS budget (under 0.1) is met.
 * ========================================================================== */

export const aspectRatio = {
  /** Product card. */
  productCard: '4 / 5',
  /** Gallery primary image. */
  galleryPrimary: '4 / 5',
  /** Gallery secondary image. */
  gallerySecondary: '1 / 1',
  /** Collection banner. */
  collectionBanner: '16 / 9',
  /** Editorial hero. */
  editorialHero: '3 / 2',
} as const;

/* ========================================================================== *
 * INTERACTION TARGETS (§5.4, §19, §33.1)
 *
 * Two numbers, because the document gives two and they are not in conflict:
 *   - §33.1 sets the WCAG 2.2 AA floor at 24×24 CSS pixels.
 *   - §5.4 and §19 set the house standard at 44×44 for primary actions.
 *
 * The house standard is the default; the floor is what an automated check
 * asserts. Recorded here once so the difference is never re-litigated per
 * component.
 * ========================================================================== */

export const target = {
  /** House standard for primary actions and any control on a product page. */
  recommended: 44,
  /** WCAG 2.2 AA minimum. Nothing may be smaller than this. */
  minimum: 24,
  /** Minimum gap between adjacent targets (§19). */
  minimumGap: 8,
} as const;

/* ========================================================================== *
 * BREAKPOINTS
 *
 * @addition — §5 does not specify breakpoints. §19 requires mobile-first, so
 * they are needed and are proposed here rather than invented separately in each
 * consuming app. Marked as an addition so it is never mistaken for a value
 * carried from the planning document.
 *
 * `sm` is 375 rather than a rounder number because §19 targets "a mid-range
 * Android phone", which is the device class these layouts must hold at.
 * ========================================================================== */

export const breakpoint = {
  /** Baseline. No media query — mobile-first means this is the default. */
  base: 0,
  /** Large phones. */
  sm: 375,
  /** Tablets. */
  md: 768,
  /** Small laptops. */
  lg: 1024,
  /** Desktop. */
  xl: 1280,
  /** Wide desktop. Content max-width caps below this. */
  '2xl': 1536,
} as const;

/* ========================================================================== *
 * THE COMPLETE TOKEN SET
 * ========================================================================== */

/**
 * Every token, in one object.
 *
 * Prefer importing this over the individual exports — a single import keeps the
 * dependency direction obvious and makes the token set trivially mockable in
 * a visual-regression test.
 */
export const tokens = {
  colour,
  colourContrast,
  fontFamily,
  minDisplayFontSize,
  typeScale,
  numerals,
  spacing,
  radius,
  elevation,
  motionDuration,
  motionEasing,
  motionBudget,
  aspectRatio,
  target,
  breakpoint,
} as const;

/* ========================================================================== *
 * TYPES
 *
 * Derived from the data above rather than declared alongside it, so a new token
 * cannot be added without its type following automatically.
 * ========================================================================== */

export type Tokens = typeof tokens;

export type BrandColourToken = keyof typeof brandColour;
export type SurfaceColourToken = keyof typeof surfaceColour;
export type TextColourToken = keyof typeof textColour;
export type BorderColourToken = keyof typeof borderColour;
export type StateColourToken = keyof typeof stateColour;

export type TypeScaleToken = keyof typeof typeScale;
export type SpacingToken = keyof typeof spacing;
export type RadiusToken = keyof typeof radius;
export type ElevationToken = keyof typeof elevation;
export type MotionDurationToken = keyof typeof motionDuration;
export type MotionEasingToken = keyof typeof motionEasing;
export type AspectRatioToken = keyof typeof aspectRatio;
export type BreakpointToken = keyof typeof breakpoint;

/** A dotted path into the palette, e.g. `brand.amberDeep` or `state.error`. */
export type ColourPath =
  | `brand.${BrandColourToken}`
  | `surface.${SurfaceColourToken}`
  | `text.${TextColourToken}`
  | `border.${BorderColourToken}`
  | `state.${StateColourToken}`;

export default tokens;
