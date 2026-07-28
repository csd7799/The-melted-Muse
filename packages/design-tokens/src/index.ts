/**
 * The Melted Muse — Design Token Public Surface
 *
 * The typed access and derivation layer over `tokens.ts`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SEPARATION OF CONCERNS
 *
 *   tokens.ts   — DATA. The values from §5. Knows nothing about consumers.
 *   index.ts    — DERIVATION. Pure functions that turn those values into
 *                 something a component, stylesheet or test can use.
 *
 * Everything in this file is a pure function or a constant. No side effects,
 * no I/O, no framework imports. That is what allows the same helpers to run in
 * a React Server Component, a client island, a Tailwind config, an email
 * template, and a unit test.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §5   Brand Identity & Design System
 * @see §5.5 Accessibility constraints on the palette
 * @see §19  Mobile Experience
 * @see §33  Accessibility
 */

import {
  aspectRatio,
  borderColour,
  brandColour,
  breakpoint,
  colour,
  colourContrast,
  elevation,
  fontFamily,
  minDisplayFontSize,
  motionBudget,
  motionDuration,
  motionEasing,
  numerals,
  radius,
  spacing,
  stateColour,
  surfaceColour,
  target,
  textColour,
  tokens,
  typeScale,
} from './tokens.ts';

import type {
  AspectRatioToken,
  BreakpointToken,
  ColourPath,
  ElevationToken,
  MotionDurationToken,
  MotionEasingToken,
  RadiusToken,
  SpacingToken,
  Tokens,
  TypeScaleToken,
} from './tokens.ts';

/* ========================================================================== *
 * RE-EXPORTS
 *
 * The raw data remains available for consumers that need it verbatim — chiefly
 * the Tailwind theme and the CSS-variable generator.
 * ========================================================================== */

export {
  aspectRatio,
  borderColour,
  brandColour,
  breakpoint,
  colour,
  colourContrast,
  elevation,
  fontFamily,
  minDisplayFontSize,
  motionBudget,
  motionDuration,
  motionEasing,
  numerals,
  radius,
  spacing,
  stateColour,
  surfaceColour,
  target,
  textColour,
  tokens,
  typeScale,
};

export type {
  AspectRatioToken,
  BorderColourToken,
  BrandColourToken,
  BreakpointToken,
  ColourPath,
  ElevationToken,
  MotionDurationToken,
  MotionEasingToken,
  RadiusToken,
  SpacingToken,
  StateColourToken,
  SurfaceColourToken,
  TextColourToken,
  Tokens,
  TypeScaleToken,
} from './tokens.ts';

/* ========================================================================== *
 * UNIT CONVERSION
 *
 * §5 specifies every size in pixels, so pixels are how they are STORED.
 * Typography and most spacing are EMITTED in rem, because a px font size
 * ignores a user who has raised their browser's default font size — an
 * accessibility failure that browser zoom does not reveal, since zoom scales
 * px and rem alike.
 *
 * The deliberate exception is interaction targets: §33.1 specifies
 * "24×24 CSS pixels", and WCAG means CSS pixels literally. Converting that
 * threshold to rem would make the assertion mean something different at a
 * different root font size, so `target` values stay in px throughout.
 * ========================================================================== */

/** The assumed root font size, in CSS pixels. Never overridden in this project. */
export const ROOT_FONT_SIZE_PX = 16;

/**
 * Convert a pixel value to a rem number.
 *
 * @example remValue(24) // 1.5
 */
export function remValue(px: number): number {
  return px / ROOT_FONT_SIZE_PX;
}

/**
 * Convert a pixel value to a rem CSS string, trimmed of trailing zeroes.
 *
 * @example rem(24) // "1.5rem"
 * @example rem(15) // "0.9375rem"
 */
export function rem(px: number): string {
  const value = remValue(px);
  return `${parseFloat(value.toFixed(6))}rem`;
}

/**
 * Convert a pixel value to a px CSS string.
 *
 * Reserved for the cases where CSS pixels are the specified unit — interaction
 * targets (§33.1), border widths, and shadow offsets.
 */
export function px(value: number): string {
  return `${value}px`;
}

/* ========================================================================== *
 * COLOUR
 * ========================================================================== */

/**
 * Resolve a dotted colour path to its hex value.
 *
 * The `ColourPath` type means an unknown token is a compile error rather than
 * an `undefined` that renders as transparent at runtime.
 *
 * @example resolveColour('brand.amberDeep') // "#9C5A24"
 * @example resolveColour('state.error')     // "#A33B32"
 */
export function resolveColour(path: ColourPath): string {
  const [group, key] = path.split('.') as [keyof typeof colour, string];
  const groupTokens = colour[group] as Readonly<Record<string, string | undefined>>;
  const value = groupTokens[key];

  /**
   * Unreachable through the type system — `ColourPath` enumerates every group
   * and key, so a caller cannot construct a path that misses. The guard exists
   * because `noUncheckedIndexedAccess` is correct that a lookup returns
   * `string | undefined`, and because the alternative — asserting the type away
   * — would let a genuine miss return `undefined` from a function declared to
   * return `string`, which renders as transparent and is invisible in review.
   */
  if (value === undefined) {
    throw new Error(`Unknown colour token: ${path}`);
  }

  return value;
}

/**
 * Whether a colour is safe to use for normal-size body text on the cream page
 * background (§5.5).
 *
 * Exists so the palette rule — "amber on cream fails for body text" — can be
 * asserted by a unit test rather than caught by a reviewer who happens to
 * remember §5.5.
 *
 * Colours with no recorded measurement return `false`: unverified is treated as
 * unsafe, which is the correct default for an accessibility guard.
 */
export function isTextSafeOnCream(path: ColourPath): boolean {
  switch (path) {
    case 'brand.amber':
      return colourContrast.amberOnCream.usableForBodyText;
    case 'brand.amberDeep':
      return colourContrast.amberDeepOnCream.usableForBodyText;
    default:
      return false;
  }
}

/**
 * The text-safe substitute for a colour that fails body-text contrast on cream,
 * or `null` if the colour is already safe or has no recorded alternative.
 *
 * @example textSafeAlternative('brand.amber') // "brand.amberDeep"
 */
export function textSafeAlternative(path: ColourPath): ColourPath | null {
  if (path === 'brand.amber') {
    return colourContrast.amberOnCream.textSafeAlternative as ColourPath;
  }
  return null;
}

/* ========================================================================== *
 * TYPOGRAPHY
 * ========================================================================== */

/** A resolved, ready-to-apply set of typographic properties. */
export interface ResolvedTypeStyle {
  /** Desktop font size, as a rem string. */
  fontSize: string;
  /**
   * Mobile font size, as a rem string — present only for display tokens.
   *
   * §5.2 steps mobile down one level for DISPLAY SIZES ONLY. Headings and body
   * text are identical across breakpoints, so this is `null` for those tokens
   * rather than being invented.
   */
  mobileFontSize: string | null;
  /** Unitless line height. */
  lineHeight: number;
  /** The font stack for this token's family. */
  fontFamily: string;
}

/**
 * Resolve a type-scale token to its applied properties.
 *
 * @example
 *   typeStyle('display.xl')
 *   // { fontSize: "3rem", mobileFontSize: "2.25rem", lineHeight: 1.15, ... }
 */
export function typeStyle(token: TypeScaleToken): ResolvedTypeStyle {
  const scale = typeScale[token];
  return {
    fontSize: rem(scale.size),
    mobileFontSize: scale.mobileSize === null ? null : rem(scale.mobileSize),
    lineHeight: scale.lineHeight,
    fontFamily: fontStack(scale.family),
  };
}

/**
 * Build a CSS font-family stack string from a token family.
 *
 * Family names containing a space are quoted, so the output is valid CSS
 * regardless of which face is chosen when §42.1 #10 is settled.
 */
export function fontStack(family: keyof typeof fontFamily): string {
  return fontFamily[family]
    .map((name) => (name.includes(' ') ? `"${name}"` : name))
    .join(', ');
}

/**
 * Whether a proposed size is legal for the display face (§5.2).
 *
 * "Never below 20px — at small sizes the character that makes it feel artisanal
 * becomes noise."
 */
export function isDisplaySizeLegal(sizePx: number): boolean {
  return sizePx >= minDisplayFontSize;
}

/* ========================================================================== *
 * SPACING, RADIUS, ELEVATION
 * ========================================================================== */

/**
 * Resolve a spacing token to a rem string.
 *
 * The scale has deliberate gaps (§5.3: "Nothing in between") — there is no 20px
 * and no 40px. Reaching for an arbitrary value is a review failure, and the
 * `SpacingToken` type makes it a compile failure first.
 */
export function space(token: SpacingToken): string {
  return rem(spacing[token]);
}

/** Resolve a radius token to a px string. */
export function corner(token: RadiusToken): string {
  return token === 'full' ? px(radius.full) : px(radius[token]);
}

/** Resolve an elevation token to its box-shadow value. */
export function shadow(token: ElevationToken): string {
  return elevation[token];
}

/** Resolve an aspect-ratio token to its CSS `aspect-ratio` value. */
export function ratio(token: AspectRatioToken): string {
  return aspectRatio[token];
}

/* ========================================================================== *
 * MOTION
 * ========================================================================== */

/** Resolve a motion duration token to a CSS time string. */
export function duration(token: MotionDurationToken): string {
  return `${motionDuration[token]}ms`;
}

/** Resolve a motion easing token to its cubic-bezier value. */
export function easing(token: MotionEasingToken): string {
  return motionEasing[token];
}

/**
 * The media query under which all decorative motion must be REMOVED — not
 * shortened (§5.3a).
 *
 * Exported as a constant rather than typed by hand in each stylesheet, because
 * a typo here fails silently and the failure is invisible to everyone who does
 * not use the setting.
 */
export const PREFERS_REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * The §5.3a motion JavaScript budget, in bytes gzipped.
 *
 * Derived from the token rather than restated, so the CI bundle check asserts
 * against the same number the designer was given.
 */
export const MOTION_JS_BUDGET_BYTES = motionBudget.maxJsKb * 1024;

/* ========================================================================== *
 * BREAKPOINTS
 *
 * MIN-WIDTH ONLY, AND DELIBERATELY SO.
 *
 * §19: "Mobile is the default, not a variant." No max-width helper exists in
 * this module. Making the descending direction unavailable is what turns
 * mobile-first from an intention into a property of the code — a developer who
 * genuinely needs a max-width query has to add the helper and justify it in
 * review, which is the correct amount of friction.
 * ========================================================================== */

/**
 * A min-width media query for a breakpoint.
 *
 * @example up('md') // "(min-width: 48rem)"
 */
export function up(token: Exclude<BreakpointToken, 'base'>): string {
  return `(min-width: ${rem(breakpoint[token])})`;
}

/** Pre-built min-width queries, for consumers that prefer a lookup. */
export const media = {
  sm: up('sm'),
  md: up('md'),
  lg: up('lg'),
  xl: up('xl'),
  '2xl': up('2xl'),
} as const;

/* ========================================================================== *
 * INTERACTION TARGETS
 *
 * Values stay in CSS pixels — see the unit-conversion note above.
 * ========================================================================== */

/** House standard for primary actions, as a px string (§5.4, §19). */
export const TARGET_RECOMMENDED = px(target.recommended);

/** WCAG 2.2 AA floor, as a px string (§33.1). Nothing may be smaller. */
export const TARGET_MINIMUM = px(target.minimum);

/** Minimum gap between adjacent interactive targets, as a px string (§19). */
export const TARGET_MIN_GAP = px(target.minimumGap);

/**
 * Whether a proposed interaction target meets the WCAG 2.2 AA floor.
 *
 * Checks the floor, not the house standard, because that is what an automated
 * accessibility assertion should enforce — the 44px recommendation is a design
 * default, and there are legitimate exceptions (inline text links, dense admin
 * tables) that §33.1 itself permits.
 */
export function meetsMinimumTargetSize(widthPx: number, heightPx: number): boolean {
  return widthPx >= target.minimum && heightPx >= target.minimum;
}

export default tokens;
