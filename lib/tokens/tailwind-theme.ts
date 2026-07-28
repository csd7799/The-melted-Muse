/**
 * The Melted Muse — Tailwind Theme Generator
 *
 * Projects the design tokens onto Tailwind CSS v4's `@theme` namespaces, so
 * every utility class in the codebase resolves to the same token a TypeScript
 * consumer and a raw stylesheet do.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *   tokens.ts          — DATA.       The §5 values. The only file with hex.
 *   index.ts           — DERIVATION. Pure helpers over those values.
 *   css-variables.ts   — EMISSION.   Those values as `--tmm-*` properties.
 *   globals.css.ts     — OUTPUT.     Those properties as a stylesheet.
 *   tailwind-theme.ts  — MAPPING.    Those properties as Tailwind utilities.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY THIS IS CSS AND NOT A `tailwind.config.ts` PRESET
 *
 * Tailwind v4 is configured in CSS through `@theme`; the JavaScript preset
 * object is v3's mechanism and is not how v4 reads a theme. §3.1 of the
 * technical architecture chooses v4, so this file emits an `@theme` block.
 *
 * WHY EVERY VALUE IS A `var()` REFERENCE, NEVER A LITERAL
 *
 * A theme compiled against `#C97B3D` is frozen at build time: dark mode,
 * theme switching and any runtime rebrand become impossible without a rebuild,
 * because the hex is baked into every generated utility. A theme compiled
 * against `var(--tmm-colour-brand-amber)` re-resolves whenever that variable
 * changes — which is the entire reason `css-variables.ts` exists.
 *
 * Opacity modifiers still work: v4 implements `bg-brand-amber/50` with
 * `color-mix()`, which operates on the resolved value of a custom property, so
 * referencing rather than inlining costs nothing.
 *
 * NAMING IS §5's NAMING, UNCHANGED — INCLUDING WHERE IT READS AWKWARDLY
 *
 * §5.1 names the text group `text.*`, so the Tailwind colour is
 * `--color-text-body` and the utility is `text-text-body`. That doubling is
 * ugly. It is kept anyway: renaming the group to something that reads better in
 * a class name would create a second vocabulary, and a developer reading §5
 * would no longer be able to find the token by its documented name. The
 * awkwardness is visible; a vocabulary mismatch would not be.
 *
 * @see §5.1  Colour tokens
 * @see §5.2  Typography
 * @see §5.3  Spacing, radius, elevation, motion
 * @see §5.6  Imagery direction — fixed aspect ratios
 */

import {
  aspectRatio,
  borderColour,
  brandColour,
  breakpoint,
  elevation,
  motionEasing,
  radius,
  spacing,
  stateColour,
  surfaceColour,
  textColour,
  typeScale,
} from './index.ts';

import type { BreakpointToken, TypeScaleToken } from './index.ts';

import {
  cssVar,
  serialiseDeclarations,
  toKebabSegment,
  type CssVariableMap,
  type SerialiseOptions,
} from './css-variables.ts';

/* ========================================================================== *
 * TAILWIND v4 THEME NAMESPACES
 *
 * v4 derives utilities from the namespace a theme variable is declared in:
 * `--color-*` produces `bg-*`/`text-*`/`border-*`, `--text-*` produces font
 * sizes, `--breakpoint-*` produces responsive variants, and so on. These are
 * Tailwind's names, not ours — declared once so they cannot be mistyped.
 * ========================================================================== */

const NAMESPACE = {
  colour: 'color',
  font: 'font',
  text: 'text',
  leading: 'leading',
  spacing: 'spacing',
  radius: 'radius',
  shadow: 'shadow',
  ease: 'ease',
  breakpoint: 'breakpoint',
  aspect: 'aspect',
} as const;

/** Build a Tailwind theme variable name. @internal */
function themeVariable(namespace: string, ...segments: readonly string[]): `--${string}` {
  return `--${namespace}-${segments.map(toKebabSegment).join('-')}`;
}

/* ========================================================================== *
 * COLOUR
 *
 * Groups are preserved from §5.1 — brand, surface, text, border, state — for
 * the same reason `css-variables.ts` preserves them: §5.1 requires semantic
 * tokens to stay separate from brand tokens so that "error states never
 * accidentally become part of the brand palette".
 * ========================================================================== */

/** Map one colour group onto `--color-<group>-<token>`. @internal */
function colourGroup(
  group: string,
  groupTokens: Readonly<Record<string, string>>,
): CssVariableMap {
  return Object.fromEntries(
    Object.keys(groupTokens).map((key) => [
      themeVariable(NAMESPACE.colour, group, key),
      cssVar('colour', group, key),
    ]),
  );
}

/**
 * The palette as Tailwind colours (§5.1).
 *
 * Produces `bg-brand-amber`, `text-text-muted`, `border-border-subtle`,
 * `bg-state-error`, and so on.
 *
 * §5.5 is inherited rather than restated: `text-text-on-amber` resolves through
 * `--tmm-colour-text-on-amber` to espresso, so a button built with Tailwind
 * utilities cannot reach white-on-amber any more than a shadcn one can.
 */
export const colourTheme: CssVariableMap = {
  ...colourGroup('brand', brandColour),
  ...colourGroup('surface', surfaceColour),
  ...colourGroup('text', textColour),
  ...colourGroup('border', borderColour),
  ...colourGroup('state', stateColour),
};

/* ========================================================================== *
 * TYPOGRAPHY (§5.2)
 * ========================================================================== */

const typeScaleTokens = Object.keys(typeScale) as readonly TypeScaleToken[];

/**
 * Font families, sizes and line heights.
 *
 * Each `--text-*` carries its paired `--text-*--line-height`, which is v4's
 * mechanism for a size that brings its leading with it. That pairing is what
 * makes `text-body-lg` apply 17px AND 1.6 — the scale in §5.2 defines them
 * together, and splitting them is how a page ends up with the right size and
 * the wrong leading.
 *
 * The `-mobile` step-downs (§5.2, display sizes only) are emitted as their own
 * sizes rather than as a responsive variant, because choosing between them is a
 * media query and belongs in the component.
 *
 * Absent by design: `--font-weight-*` and `--tracking-*`. §5.2 specifies no
 * font weights and no letter spacing, and `tokens.ts` holds neither. Tailwind's
 * defaults remain in place for both.
 */
export const typographyTheme: CssVariableMap = {
  [themeVariable(NAMESPACE.font, 'display')]: cssVar('font', 'family', 'display'),
  [themeVariable(NAMESPACE.font, 'body')]: cssVar('font', 'family', 'body'),

  ...Object.fromEntries(
    typeScaleTokens.flatMap((token) => {
      const sizeVariable = themeVariable(NAMESPACE.text, token);
      const declarations: (readonly [string, string])[] = [
        [sizeVariable, cssVar('font', 'size', token)],
        [`${sizeVariable}--line-height`, cssVar('line', 'height', token)],
        [themeVariable(NAMESPACE.leading, token), cssVar('line', 'height', token)],
      ];

      if (typeScale[token].mobileSize !== null) {
        const mobileVariable = themeVariable(NAMESPACE.text, token, 'mobile');
        declarations.push(
          [mobileVariable, cssVar('font', 'size', token, 'mobile')],
          [`${mobileVariable}--line-height`, cssVar('line', 'height', token)],
        );
      }

      return declarations;
    }),
  ),
};

/* ========================================================================== *
 * SPACING, RADIUS, SHADOW, ASPECT RATIO
 * ========================================================================== */

/**
 * The §5.3 spacing scale — "4, 8, 12, 16, 24, 32, 48, 64, 96px, nothing in
 * between".
 *
 * THIS IS THE ONE PLACE THE SCALE'S GAPS ARE AT RISK. Tailwind v4 ships a
 * `--spacing` multiplier that generates EVERY step arithmetically, so `p-5`
 * and `p-40` resolve happily even though §5.3 forbids them. Declaring explicit
 * `--spacing-*` values does not by itself remove the multiplier.
 *
 * To make the gaps real, the consuming stylesheet must disable the default
 * first — see `TAILWIND_SPACING_RESET` below and the note in `createThemeBlock`.
 */
export const spacingTheme: CssVariableMap = Object.fromEntries(
  Object.keys(spacing).map((key) => [
    themeVariable(NAMESPACE.spacing, key),
    cssVar('space', key),
  ]),
);

/** Corner radii (§5.3). Produces `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-full`. */
export const radiusTheme: CssVariableMap = Object.fromEntries(
  Object.keys(radius).map((key) => [
    themeVariable(NAMESPACE.radius, key),
    cssVar('radius', key),
  ]),
);

/**
 * Elevation (§5.3, §5.3a). Produces `shadow-rest`, `shadow-raised`, `shadow-glow`.
 *
 * `shadow-glow` is §5.3a's amber product-card hover — the documented exception
 * to §5.3's "two shadow levels only".
 */
export const shadowTheme: CssVariableMap = Object.fromEntries(
  Object.keys(elevation).map((key) => [
    themeVariable(NAMESPACE.shadow, key),
    cssVar('shadow', key),
  ]),
);

/** Fixed image aspect ratios (§5.6) — how the §29.1 CLS budget is met. */
export const aspectRatioTheme: CssVariableMap = Object.fromEntries(
  Object.keys(aspectRatio).map((key) => [
    themeVariable(NAMESPACE.aspect, key),
    cssVar('aspect', key),
  ]),
);

/* ========================================================================== *
 * MOTION (§5.3, §5.3a)
 * ========================================================================== */

/**
 * Easing curves. Produces `ease-entrance`, `ease-movement`, `ease-settle`.
 *
 * DURATIONS ARE NOT MAPPED, AND CANNOT BE. Tailwind v4 has no `--duration-*`
 * theme namespace — durations are arbitrary values. Use the token variable
 * directly: `duration-[var(--tmm-duration-micro)]`.
 *
 * This is not a gap being papered over. Inventing a `--duration-*` namespace
 * would emit variables Tailwind ignores, producing a `duration-micro` class
 * that does not exist and fails silently at the point of use.
 */
export const motionTheme: CssVariableMap = Object.fromEntries(
  Object.keys(motionEasing).map((key) => [
    themeVariable(NAMESPACE.ease, key),
    cssVar('easing', key),
  ]),
);

/* ========================================================================== *
 * BREAKPOINTS
 *
 * The one namespace where the value must be a LITERAL, not a var().
 *
 * Tailwind compiles `--breakpoint-*` into `@media` conditions, and CSS does not
 * permit `var()` inside a media query condition — the rule is dropped silently.
 * `css-variables.ts` declines to emit breakpoints for exactly this reason.
 *
 * So these resolve at build time from `breakpoint` in `tokens.ts`, which is the
 * same source; what is lost is only runtime re-theming, and a breakpoint is not
 * something a theme switch changes.
 *
 * `base` (0) is skipped: mobile-first means it is the default, and a `base:`
 * variant gated on `min-width: 0rem` would always match (§19).
 * ========================================================================== */

const responsiveBreakpoints = (Object.keys(breakpoint) as readonly BreakpointToken[]).filter(
  (token): token is Exclude<BreakpointToken, 'base'> => token !== 'base',
);

export const breakpointTheme: CssVariableMap = Object.fromEntries(
  responsiveBreakpoints.map((token) => [
    themeVariable(NAMESPACE.breakpoint, String(token)),
    // Literal, by necessity — see the section note above.
    cssVarFreeBreakpointValue(token),
  ]),
);

/** Resolve a breakpoint to a literal rem string. @internal */
function cssVarFreeBreakpointValue(token: Exclude<BreakpointToken, 'base'>): string {
  return remFromPx(breakpoint[token]);
}

/**
 * Local px→rem conversion, matching `rem()` in `index.ts`.
 *
 * Duplicated arithmetic is not duplicated DATA: the value still comes from
 * `breakpoint` in `tokens.ts`. `rem()` is re-implemented here only because
 * importing it alongside `cssVar` would be the sole reason this module needs a
 * second import style, and the conversion is one division.
 *
 * @internal
 */
function remFromPx(value: number): string {
  return `${parseFloat((value / 16).toFixed(6))}rem`;
}

/* ========================================================================== *
 * THE COMPLETE THEME
 * ========================================================================== */

/** Every Tailwind theme variable this design system defines. */
export const tailwindTheme: CssVariableMap = {
  ...colourTheme,
  ...typographyTheme,
  ...spacingTheme,
  ...radiusTheme,
  ...shadowTheme,
  ...aspectRatioTheme,
  ...motionTheme,
  ...breakpointTheme,
};

/**
 * Declarations that clear Tailwind's defaults before ours are declared.
 *
 * `--*: initial` removes the entire default theme. That is deliberate and it is
 * the strongest available enforcement of §5.1 and §5.3: with the defaults gone,
 * `bg-slate-500` and `p-5` do not exist, and reaching for a value outside the
 * design system is a class that produces nothing rather than a colour nobody
 * approved. It converts the "no raw hex" rule and the "nothing in between"
 * spacing rule from conventions into build-time facts.
 *
 * The cost is real and should be understood before this is switched on: every
 * Tailwind default disappears, including ones a component may reasonably want
 * (`z-*`, `opacity-*`, the default font stack). Anything still needed must be
 * declared as a token first — which is the point, but it is work.
 */
export const TAILWIND_THEME_RESET: CssVariableMap = {
  '--*': 'initial',
};

/** Options for the generated `@theme` block. */
export interface TailwindThemeOptions extends SerialiseOptions {
  /**
   * Whether to clear Tailwind's default theme first. Defaults to `false`.
   *
   * Left off by default because switching it on is a project-wide decision
   * with real consequences (see `TAILWIND_THEME_RESET`), not a formatting
   * choice this generator should make on anyone's behalf.
   */
  readonly resetDefaults?: boolean;
}

/**
 * Build the `@theme` block for the project's Tailwind stylesheet.
 *
 * Uses `@theme` rather than `@theme inline` so the emitted values stay live
 * `var()` references. `inline` would substitute the resolved value at build
 * time and re-freeze the palette — the exact thing this file exists to avoid.
 */
export function createThemeBlock(options: TailwindThemeOptions = {}): string {
  const { resetDefaults = false, ...serialiseOptions } = options;

  const variables: CssVariableMap = resetDefaults
    ? { ...TAILWIND_THEME_RESET, ...tailwindTheme }
    : tailwindTheme;

  return `@theme {\n${serialiseDeclarations(variables, serialiseOptions)}\n}`;
}

export default tailwindTheme;
