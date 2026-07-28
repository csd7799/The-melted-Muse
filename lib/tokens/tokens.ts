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
   * Also the correct foreground on an amber fill (§5.5): espresso on amber is
   * comfortably readable; white on amber is not.
   */
  espresso: '#3D2B1F',

  /**
   * Primary accent: buttons, highlights, price tags, active states.
   *
   * ⚠ NOT USABLE FOR TEXT ON CREAM. Roughly 3:1 against `cream` (§5.5), which
   * is acceptable for large display text (24px+) and non-text UI such as
   * borders, icons and fills — and fails the 4.5:1 requirement for normal text
   * and links. Use `amberDeep` wherever amber carries text meaning.
   */
  amber: '#C97B3D',

  /**
   * Accessible variant of amber for text and links on cream (§5.5).
   * Roughly 4.8:1 against `cream`. This is the amber to reach for by default
   * whenever the colour is carrying meaning a reader must decode.
   */
  amberDeep: '#9C5A24',

  /** Secondary accent: sale tags, custom-order badges, limited editions. */
  rose: '#B85C57',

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
  /** Secondary text, captions, helper text. */
  muted: '#7A7068',
  /** Headings and brand-anchored text. */
  heading: brandColour.espresso,
  /**
   * Foreground on an amber fill. Never white (§5.5) — fixed here at the token
   * level once, rather than being re-decided per component.
   */
  onAmber: brandColour.espresso,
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
  /** In stock, order confirmed, proof approved. */
  success: '#3F6F4B',
  /** Low stock, made-to-order lead time. */
  warning: '#B8862B',
  /** Form errors, payment failure, out of stock. */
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
 * Ratios are approximate and MUST be re-verified with a contrast checker against
 * the final hex values during design QA — §5.5 says so explicitly, and these
 * values are carried from the document rather than independently measured.
 *
 * This exists so a contrast assertion can be written as a test rather than
 * living only in a comment somebody will not read.
 */
export const colourContrast = {
  amberOnCream: {
    ratio: 3.0,
    usableForBodyText: false,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: 'brand.amberDeep',
  },
  amberDeepOnCream: {
    ratio: 4.8,
    usableForBodyText: true,
    usableForLargeText: true,
    usableForNonTextUi: true,
    textSafeAlternative: null,
  },
  espressoOnAmber: {
    ratio: 4.6,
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
