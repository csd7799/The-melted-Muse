/**
 * The Melted Muse — CSS Custom Property Generator
 *
 * The bridge between the TypeScript design tokens and the browser.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SEPARATION OF CONCERNS
 *
 *   tokens.ts        — DATA.       The §5 values. The only file containing hex.
 *   index.ts         — DERIVATION. Pure helpers over those values.
 *   css-variables.ts — EMISSION.   Those values as CSS custom properties.
 *
 * This module contains no hex literal, no duplicated token value, and no
 * hard-coded size. Every string it produces is a transformation of `tokens.ts`.
 * Change a token there and the emitted CSS follows by construction — which is
 * the entire reason the variables are generated rather than hand-written into a
 * stylesheet that can silently drift.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS FILE DOES NOT DO
 *
 * It emits data and strings. It writes no file, imports no framework, touches no
 * DOM, and has no side effects — the same zero-dependency constraint as the two
 * files before it. Consuming it (a global stylesheet, a theme provider, a
 * Tailwind theme) is a separate, later concern.
 *
 * @see §5.1  "No colour appears anywhere in the codebase as a raw hex value."
 * @see §5.5  Accessibility constraints on the palette
 * @see §5.3a Motion, and prefers-reduced-motion
 * @see §43.6 "Design tokens from §5 exist in code, not only in Figma"
 */

import {
  aspectRatio,
  borderColour,
  brandColour,
  colour,
  corner,
  duration,
  easing,
  elevation,
  fontStack,
  motionDuration,
  motionEasing,
  numerals,
  radius,
  ratio,
  rem,
  space,
  spacing,
  stateColour,
  surfaceColour,
  target,
  textColour,
  typeScale,
} from './index.ts';

import type {
  AspectRatioToken,
  ElevationToken,
  MotionDurationToken,
  MotionEasingToken,
  RadiusToken,
  SpacingToken,
  TypeScaleToken,
} from './index.ts';

/* ========================================================================== *
 * NAMING
 *
 * Every variable this project owns is prefixed. The prefix is what keeps our
 * token layer from colliding with shadcn/ui's unprefixed contract (--background,
 * --primary, --ring) — the two coexist in :root and must never overwrite one
 * another. The alias layer further down maps ours onto theirs deliberately,
 * rather than by accidental name collision.
 * ========================================================================== */

/** Namespace prefix for every custom property this design system owns. */
export const VARIABLE_PREFIX = 'tmm' as const;

/** A namespaced custom property belonging to this design system. */
export type TmmVariableName = `--${typeof VARIABLE_PREFIX}-${string}`;

/**
 * An unprefixed custom property required by a third party — currently only
 * shadcn/ui, whose components are hard-coded against fixed names.
 */
export type ContractVariableName = `--${string}`;

/** An ordered set of custom property declarations. */
export type CssVariableMap = Readonly<Record<ContractVariableName, string>>;

/** A set of declarations together with the selector they apply under. */
export interface ThemeScopedVariables {
  /** The CSS selector the declarations are scoped to, e.g. `:root`. */
  readonly selector: string;
  /** The declarations themselves. */
  readonly variables: CssVariableMap;
}

/**
 * Convert a camelCase or dotted token key into a kebab-case CSS segment.
 *
 * Token keys are written the way TypeScript reads best (`amberDeep`,
 * `productCard`, `display.xl`); CSS custom properties read best in kebab-case.
 * Doing the conversion here means neither file has to compromise for the other.
 *
 * @example toKebabSegment('amberDeep')   // "amber-deep"
 * @example toKebabSegment('display.xl')  // "display-xl"
 */
export function toKebabSegment(key: string): string {
  return key
    .replace(/\./g, '-')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
}

/**
 * Build a namespaced custom property name from ordered segments.
 *
 * @example variableName('colour', 'brand', 'amberDeep') // "--tmm-colour-brand-amber-deep"
 */
export function variableName(...segments: readonly string[]): TmmVariableName {
  const path = segments.map(toKebabSegment).join('-');
  return `--${VARIABLE_PREFIX}-${path}`;
}

/**
 * Reference a custom property from another declaration.
 *
 * Used so that aliased tokens point at their source variable instead of
 * restating its value — see the alias note in the colour section below.
 *
 * @example reference('--tmm-colour-brand-cream') // "var(--tmm-colour-brand-cream)"
 */
export function reference(name: ContractVariableName, fallback?: string): string {
  return fallback === undefined ? `var(${name})` : `var(${name}, ${fallback})`;
}

/* ========================================================================== *
 * COLOUR
 *
 * ALIASES STAY ALIASES.
 *
 * §5.1 makes brand.cream the page background and brand.espresso the heading
 * colour — `surfaceColour.page` and `textColour.heading` are aliases of those
 * brand tokens, not independent values that happen to match today.
 *
 * Emitting the resolved hex for both would quietly break that relationship: a
 * rebrand that changed cream would leave the page background behind, and the
 * failure is invisible until someone notices the site looks wrong. So a semantic
 * colour whose value matches a brand colour is emitted as a var() reference to
 * that brand variable. One variable changes; every alias follows.
 *
 * This is also what makes dark mode a small diff rather than a second palette —
 * override the handful of brand variables and the semantic layer re-resolves.
 * ========================================================================== */

/**
 * Reverse lookup from a colour value to the brand variable that owns it.
 *
 * Built from `brandColour` rather than hand-listed, so a new brand token
 * participates in aliasing automatically.
 */
const brandVariableByValue: ReadonlyMap<string, TmmVariableName> = new Map(
  Object.entries(brandColour).map(([key, value]) => [
    value,
    variableName('colour', 'brand', key),
  ]),
);

/**
 * The value to emit for a colour: a reference to its brand variable when the
 * colour is an alias, otherwise the literal value.
 */
function colourValue(value: string, ownName: TmmVariableName): string {
  const brandVariable = brandVariableByValue.get(value);
  if (brandVariable !== undefined && brandVariable !== ownName) {
    return reference(brandVariable);
  }
  return value;
}

/** Emit one colour group as `--tmm-colour-<group>-<token>` declarations. */
function colourGroupVariables(
  group: string,
  groupTokens: Readonly<Record<string, string>>,
): CssVariableMap {
  const entries = Object.entries(groupTokens).map(([key, value]) => {
    const name = variableName('colour', group, key);
    return [name, colourValue(value, name)] as const;
  });
  return Object.fromEntries(entries);
}

/**
 * The complete palette as custom properties (§5.1).
 *
 * Groups are emitted separately and in the order §5.1 defines them — brand
 * first, because every alias below resolves against it.
 */
export const colourVariables: CssVariableMap = {
  ...colourGroupVariables('brand', brandColour),
  ...colourGroupVariables('surface', surfaceColour),
  ...colourGroupVariables('text', textColour),
  ...colourGroupVariables('border', borderColour),
  ...colourGroupVariables('state', stateColour),
};

/* ========================================================================== *
 * TYPOGRAPHY (§5.2)
 * ========================================================================== */

const typeScaleTokens = Object.keys(typeScale) as readonly TypeScaleToken[];

/**
 * Font families, type scale, line heights, and numeral settings.
 *
 * Sizes are emitted in rem, not px: a px font size ignores a reader who has
 * raised their browser's default font size, and browser zoom does not reveal the
 * failure because it scales both units alike. See the unit note in `index.ts`.
 *
 * Where §5.2 defines a mobile step-down (display sizes only), a companion
 * `-mobile` variable is emitted alongside. Choosing between them is a media
 * query, which belongs in the stylesheet that consumes this file — not here.
 * Tokens with no mobile step deliberately emit no `-mobile` variable, so a
 * component cannot invent one for a heading §5.2 says must not change.
 */
export const typographyVariables: CssVariableMap = {
  [variableName('font', 'family', 'display')]: fontStack('display'),
  [variableName('font', 'family', 'body')]: fontStack('body'),

  ...Object.fromEntries(
    typeScaleTokens.flatMap((token) => {
      const scale = typeScale[token];
      const declarations: (readonly [TmmVariableName, string])[] = [
        [variableName('font', 'size', token), rem(scale.size)],
        [variableName('line', 'height', token), String(scale.lineHeight)],
      ];

      if (scale.mobileSize !== null) {
        declarations.push([
          variableName('font', 'size', token, 'mobile'),
          rem(scale.mobileSize),
        ]);
      }

      return declarations;
    }),
  ),

  /** Tabular figures for prices, quantities and order numbers (§5.2). */
  [variableName('numerals', 'feature', 'settings')]: numerals.fontFeatureSettings,
  [variableName('numerals', 'variant')]: numerals.fontVariantNumeric,
};

/* ========================================================================== *
 * SPACING, RADIUS, ELEVATION, IMAGERY
 * ========================================================================== */

/**
 * `Object.keys` widens to `string[]`, but the spacing scale is keyed by number.
 * Reading the entries instead keeps the token type intact and keeps the emitted
 * set exhaustive by construction.
 */
const spacingTokens = Object.keys(spacing).map(
  (key) => Number(key) as SpacingToken,
);
const radiusTokens = Object.keys(radius) as readonly RadiusToken[];
const elevationTokens = Object.keys(elevation) as readonly ElevationToken[];
const aspectRatioTokens = Object.keys(aspectRatio) as readonly AspectRatioToken[];

/**
 * The §5.3 spacing scale — 4, 8, 12, 16, 24, 32, 48, 64, 96px, "nothing in
 * between". The gaps are intentional and are preserved here: there is no
 * `--tmm-space-5`, so an arbitrary value cannot be reached for through a
 * variable any more than it can through the TypeScript helper.
 */
export const spacingVariables: CssVariableMap = Object.fromEntries(
  spacingTokens.map((token) => [
    variableName('space', String(token)),
    space(token),
  ]),
);

/** Corner radii (§5.3). Emitted in px — a radius is a shape, not a text metric. */
export const radiusVariables: CssVariableMap = Object.fromEntries(
  radiusTokens.map((token) => [variableName('radius', token), corner(token)]),
);

/**
 * Shadows (§5.3, §5.3a).
 *
 * Warm brown-black rather than pure black, plus the amber `glow` §5.3a adds for
 * product-card hover. The exception to "two shadow levels only" is documented at
 * the token, not re-argued here.
 */
export const elevationVariables: CssVariableMap = Object.fromEntries(
  elevationTokens.map((token) => [variableName('shadow', token), elevation[token]]),
);

/**
 * Fixed image aspect ratios (§5.6).
 *
 * Emitted as variables so that a component reserves layout space through the
 * design system rather than through a locally chosen number — which is how the
 * §29.1 CLS budget is met in practice.
 */
export const aspectRatioVariables: CssVariableMap = Object.fromEntries(
  aspectRatioTokens.map((token) => [variableName('aspect', token), ratio(token)]),
);

/* ========================================================================== *
 * MOTION (§5.3, §5.3a)
 * ========================================================================== */

const motionDurationTokens = Object.keys(motionDuration) as readonly MotionDurationToken[];
const motionEasingTokens = Object.keys(motionEasing) as readonly MotionEasingToken[];

/** Durations and easing curves as custom properties. */
export const motionVariables: CssVariableMap = {
  ...Object.fromEntries(
    motionDurationTokens.map((token) => [
      variableName('duration', token),
      duration(token),
    ]),
  ),
  ...Object.fromEntries(
    motionEasingTokens.map((token) => [variableName('easing', token), easing(token)]),
  ),
};

/**
 * Duration overrides for `prefers-reduced-motion: reduce`.
 *
 * A SAFETY NET, NOT THE POLICY. §5.3a is explicit that reduced motion is honoured
 * by REMOVING an animation, not by shortening it — that removal is the
 * component's and the animation layer's obligation, and zeroing a duration does
 * not discharge it. What this map does is guarantee that any CSS transition
 * which slips through still resolves instantly rather than merely quickly, so a
 * missed case degrades to "no motion" instead of "some motion".
 *
 * Easing is deliberately not overridden: with a zero duration it has no effect,
 * and overriding it would imply the curve is what mattered.
 */
export const reducedMotionVariables: CssVariableMap = Object.fromEntries(
  motionDurationTokens.map((token) => [variableName('duration', token), '0ms']),
);

/* ========================================================================== *
 * INTERACTION TARGETS (§5.4, §19, §33.1)
 *
 * These stay in CSS pixels. §33.1 specifies "24×24 CSS pixels" and WCAG means
 * that literally — converting the threshold to rem would make it mean something
 * different at a different root font size, which is exactly the guarantee the
 * criterion exists to provide.
 * ========================================================================== */

/** Minimum sizes and spacing for interactive controls. */
export const targetVariables: CssVariableMap = {
  [variableName('target', 'recommended')]: `${target.recommended}px`,
  [variableName('target', 'minimum')]: `${target.minimum}px`,
  [variableName('target', 'min', 'gap')]: `${target.minimumGap}px`,
};

/* ========================================================================== *
 * BREAKPOINTS ARE DELIBERATELY NOT EMITTED
 *
 * CSS does not permit var() inside a media query condition:
 *
 *   @media (min-width: var(--tmm-breakpoint-md)) { }   ← never matches
 *
 * The rule is dropped silently — no console warning, no build error, and the
 * layout is simply wrong at that breakpoint. Emitting the variable would create
 * something that looks usable and is not, so breakpoints stay in `index.ts`
 * (`up()` and `media`), where they are consumed at build time by Tailwind and by
 * any CSS-in-JS surface. This omission is intentional; please do not "fix" it.
 * ========================================================================== */

/* ========================================================================== *
 * THE COMPLETE NAMESPACED SET
 * ========================================================================== */

/**
 * Every `--tmm-*` custom property, in one map.
 *
 * This is the design system's own layer. The shadcn/ui contract below is an
 * alias layer over it, never a parallel definition.
 */
export const tmmVariables: CssVariableMap = {
  ...colourVariables,
  ...typographyVariables,
  ...spacingVariables,
  ...radiusVariables,
  ...elevationVariables,
  ...aspectRatioVariables,
  ...motionVariables,
  ...targetVariables,
};

/* ========================================================================== *
 * COLOUR FORMAT CONVERSION — FOR THE shadcn/ui CONTRACT ONLY
 *
 * shadcn components are generated against `hsl(var(--primary))`, meaning the
 * variable must hold bare HSL CHANNELS ("30 32% 18%") rather than a colour. That
 * convention exists so a component can write `hsl(var(--primary) / 0.5)` and get
 * an alpha variant without a second token.
 *
 * The conversion lives here rather than in `tokens.ts` because it is a
 * requirement of one consumer, not a property of the brand. `tokens.ts` stays
 * the single source of truth in the format §5 specifies.
 * ========================================================================== */

/** The colour notation the shadcn alias layer is emitted in. */
export type ShadcnColourFormat =
  /** Bare HSL channels — `hsl(var(--primary))`. The shadcn/ui default. */
  | 'hsl-channels'
  /** The literal token value — Tailwind v4 / direct-colour setups. */
  | 'value';

/** Parsed 8-bit RGB channels. */
interface RgbChannels {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Parse a 3- or 6-digit hex colour into 8-bit channels. */
function parseHex(hex: string): RgbChannels {
  const digits = hex.replace('#', '');
  const expanded =
    digits.length === 3
      ? digits
          .split('')
          .map((character) => character + character)
          .join('')
      : digits;

  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    throw new Error(
      `Cannot convert "${hex}" to HSL: expected a 3- or 6-digit hex colour.`,
    );
  }

  return {
    r: parseInt(expanded.slice(0, 2), 16),
    g: parseInt(expanded.slice(2, 4), 16),
    b: parseInt(expanded.slice(4, 6), 16),
  };
}

/** Round to at most one decimal place, without a trailing `.0`. */
function round(value: number): number {
  return parseFloat(value.toFixed(1));
}

/**
 * Convert a hex colour to bare HSL channels in shadcn/ui's notation.
 *
 * @example toHslChannels('#F7F1E8') // "34 46.2% 93.5%"
 */
export function toHslChannels(hex: string): string {
  const { r, g, b } = parseHex(hex);

  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;

  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const lightness = (max + min) / 2;

  if (delta === 0) {
    return `0 0% ${round(lightness * 100)}%`;
  }

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));

  let hue: number;
  if (max === red) {
    hue = ((green - blue) / delta) % 6;
  } else if (max === green) {
    hue = (blue - red) / delta + 2;
  } else {
    hue = (red - green) / delta + 4;
  }

  hue = hue * 60;
  if (hue < 0) {
    hue += 360;
  }

  return `${round(hue)} ${round(saturation * 100)}% ${round(lightness * 100)}%`;
}

/* ========================================================================== *
 * shadcn/ui CONTRACT (ALIAS LAYER)
 *
 * shadcn components are hard-coded against fixed, unprefixed names. They do not
 * know our tokens exist. Rather than editing generated components — which would
 * have to be redone every time one is regenerated — the contract names are
 * defined once here, pointing at our tokens.
 *
 * shadcn therefore becomes a CONSUMER of the design system rather than a second,
 * competing one. The mapping is stated once, in one place, and reviewed once.
 *
 * §5.5 is satisfied structurally by this layer: `--primary` resolves to the
 * measured, compliant button pairing (`onAmberDeep` on `amberDeep`, 4.79:1), so
 * every shadcn Button inherits it without a single component being touched. The
 * 4.08:1 pairing §5.5 originally specified is not reachable from here.
 * ========================================================================== */

/**
 * How each shadcn contract name maps onto a token value.
 *
 * Kept as a data table so the mapping is reviewable at a glance and so the
 * emission function has no decisions of its own to make.
 */
const SHADCN_COLOUR_MAP: Readonly<Record<string, string>> = {
  /** Page canvas and default body copy. */
  background: colour.surface.page,
  foreground: colour.text.body,

  /** Cards and popovers sit on `surface.card`, lifted off the cream page. */
  card: colour.surface.card,
  'card-foreground': colour.text.body,
  popover: colour.surface.card,
  'popover-foreground': colour.text.body,

  /**
   * Primary action: cream on `amberDeep`, 4.79:1.
   *
   * NOT `amber` with an espresso label. That pairing measures 4.08:1 — below
   * the 4.5:1 floor for a normal-size button label — which `contrast.test.ts`
   * established and §5.5 did not. Fixed here once so every shadcn `<Button>`
   * inherits a compliant primary without a component being touched.
   */
  primary: colour.brand.amberDeep,
  'primary-foreground': colour.text.onAmberDeep,

  /**
   * Secondary / muted / accent are shadcn's quiet SURFACES — secondary buttons,
   * hover fills, disabled backgrounds. They map to `border.subtle`, the only
   * neutral in the palette that reads as a surface against cream.
   *
   * `brand.rose` is deliberately NOT mapped here. §5.1 gives it a specific job —
   * sale tags, custom-order badges, limited editions — and routing it into a
   * generic "accent" slot is how a secondary button eventually looks like a sale
   * badge. Components that need rose reference `--tmm-colour-brand-rose`.
   */
  secondary: colour.border.subtle,
  'secondary-foreground': colour.text.heading,
  muted: colour.border.subtle,
  'muted-foreground': colour.text.muted,
  accent: colour.border.subtle,
  'accent-foreground': colour.text.heading,

  /** Destructive actions and form errors. White on error red is comfortable. */
  destructive: colour.state.error,
  'destructive-foreground': colour.surface.card,

  /** Borders, input outlines, and the focus ring. */
  border: colour.border.subtle,
  input: colour.border.subtle,

  /**
   * The focus ring uses `amberDeep`, not `amber`. A focus indicator carries
   * meaning the reader must be able to perceive, and §5.5 rules amber out at
   * that job on cream.
   */
  ring: colour.brand.amberDeep,
};

/**
 * Build the shadcn/ui contract variables.
 *
 * @param format Colour notation. Defaults to `hsl-channels`, which is what
 *               shadcn's generated components expect.
 */
export function buildShadcnVariables(
  format: ShadcnColourFormat = 'hsl-channels',
): CssVariableMap {
  const colours = Object.fromEntries(
    Object.entries(SHADCN_COLOUR_MAP).map(([name, value]) => [
      `--${name}`,
      format === 'hsl-channels' ? toHslChannels(value) : value,
    ]),
  );

  return {
    ...colours,
    /**
     * shadcn's single radius knob. Mapped to `radius.md` (cards and buttons),
     * which is the radius its components are overwhelmingly applied to; the
     * `sm` and `lg` steps remain reachable as `--tmm-radius-*`.
     *
     * Emitted in rem because shadcn derives its smaller radii arithmetically
     * (`calc(var(--radius) - 2px)`), and a rem base keeps that arithmetic
     * proportional if the root font size changes.
     */
    '--radius': rem(radius.md),
  };
}

/** The shadcn/ui contract in its default notation. */
export const shadcnVariables: CssVariableMap = buildShadcnVariables();

/* ========================================================================== *
 * THEMES
 *
 * DARK MODE: THE MECHANISM SHIPS, THE PALETTE DOES NOT.
 *
 * §5 defines no dark palette. Inventing one here would put brand colours outside
 * `tokens.ts`, breaking the one rule the whole token layer exists to enforce, and
 * would produce a palette nobody approved.
 *
 * So what ships is the machinery: a theme selector, a serializer that accepts any
 * selector, and an override map that is currently empty. Because the semantic
 * colours are emitted as var() references to the brand layer, a future dark theme
 * is a short override of the brand variables plus the few semantic colours that
 * are not aliases — not a second palette.
 * ========================================================================== */

/** The attribute a theme is selected with, e.g. `<html data-theme="dark">`. */
export const THEME_ATTRIBUTE = 'data-theme' as const;

/** Themes this design system knows about. */
export type ThemeName = 'light' | 'dark';

/** The selector a theme's declarations are scoped to. */
export function themeSelector(theme: ThemeName): string {
  return theme === 'light' ? ':root' : `[${THEME_ATTRIBUTE}='${theme}']`;
}

/**
 * The default theme: every namespaced token plus the shadcn contract, on :root.
 *
 * Light is emitted on `:root` rather than on `[data-theme='light']` so the site
 * renders correctly before any theme script runs — there is no flash of unstyled
 * colour, and a JavaScript failure degrades to the approved palette.
 */
export const lightTheme: ThemeScopedVariables = {
  selector: themeSelector('light'),
  variables: {
    ...tmmVariables,
    ...shadcnVariables,
  },
};

/**
 * Dark theme overrides.
 *
 * @pending §5 defines no dark palette. This map is intentionally empty: the
 * mechanism is ready, the approved values are not. Populating it requires new
 * colour tokens in `tokens.ts` first — never hex written directly here.
 *
 * When it is populated, it should contain ONLY what differs from `:root`. A full
 * restatement of every variable is how a dark theme drifts out of sync with the
 * light one.
 */
export const darkThemeOverrides: CssVariableMap = {};

/** The dark theme, scoped to its selector. */
export const darkTheme: ThemeScopedVariables = {
  selector: themeSelector('dark'),
  variables: darkThemeOverrides,
};

/**
 * Reduced-motion overrides, scoped to the media query rather than a selector.
 *
 * See the note on `reducedMotionVariables`: this is a floor, not the policy.
 */
export const reducedMotionTheme: ThemeScopedVariables = {
  selector: ':root',
  variables: reducedMotionVariables,
};

/* ========================================================================== *
 * SERIALISATION
 *
 * Producing CSS TEXT. Whoever consumes it — a global stylesheet, a build step, a
 * <style> tag — is not this file's concern.
 * ========================================================================== */

/** Options controlling serialised output. */
export interface SerialiseOptions {
  /** Indent unit for declarations. Defaults to two spaces. */
  readonly indent?: string;
}

const DEFAULT_INDENT = '  ';

/** Serialise a map to declaration lines, without a surrounding block. */
export function serialiseDeclarations(
  variables: CssVariableMap,
  options: SerialiseOptions = {},
): string {
  const indent = options.indent ?? DEFAULT_INDENT;
  return Object.entries(variables)
    .map(([name, value]) => `${indent}${name}: ${value};`)
    .join('\n');
}

/**
 * Serialise a scoped set to a complete CSS rule.
 *
 * Returns an empty string when there is nothing to emit, so an unpopulated theme
 * (currently dark) produces no empty rule in the output.
 */
export function serialiseTheme(
  theme: ThemeScopedVariables,
  options: SerialiseOptions = {},
): string {
  if (Object.keys(theme.variables).length === 0) {
    return '';
  }
  return `${theme.selector} {\n${serialiseDeclarations(theme.variables, options)}\n}`;
}

/**
 * The complete stylesheet text for every theme this design system defines.
 *
 * Rules are ordered light → dark → reduced motion. Order is load-bearing: dark
 * overrides light through the cascade, and the reduced-motion block must come
 * last so it wins in either theme.
 */
export function serialiseAllThemes(options: SerialiseOptions = {}): string {
  const blocks: string[] = [
    serialiseTheme(lightTheme, options),
    serialiseTheme(darkTheme, options),
  ];

  const reducedMotion = serialiseTheme(reducedMotionTheme, options);
  if (reducedMotion !== '') {
    const indent = options.indent ?? DEFAULT_INDENT;
    const indented = reducedMotion
      .split('\n')
      .map((line) => `${indent}${line}`)
      .join('\n');
    blocks.push(`@media (prefers-reduced-motion: reduce) {\n${indented}\n}`);
  }

  return blocks.filter((block) => block !== '').join('\n\n');
}

/* ========================================================================== *
 * TAILWIND / RUNTIME ACCESS
 * ========================================================================== */

/**
 * A `var()` reference to a namespaced token, for a Tailwind theme or an inline
 * style.
 *
 * Tailwind's theme should reference the variable, never the literal value: a
 * config compiled against hex is frozen at build time, while one compiled
 * against var() can be re-themed at runtime. This is the only reason dark mode
 * and future rebranding are possible without a rebuild.
 *
 * @example cssVar('colour', 'brand', 'amberDeep') // "var(--tmm-colour-brand-amber-deep)"
 */
export function cssVar(...segments: readonly string[]): string {
  return reference(variableName(...segments));
}

/**
 * A variable map in the shape React's `style` prop accepts.
 *
 * Used where a theme must be applied to a subtree rather than the document — a
 * preview panel, an email template renderer, a visual-regression fixture.
 */
export function toStyleObject(variables: CssVariableMap): Readonly<Record<string, string>> {
  return { ...variables };
}

/* ========================================================================== *
 * DEFAULT EXPORT
 * ========================================================================== */

const cssVariables = {
  colourVariables,
  typographyVariables,
  spacingVariables,
  radiusVariables,
  elevationVariables,
  aspectRatioVariables,
  motionVariables,
  reducedMotionVariables,
  targetVariables,
  tmmVariables,
  shadcnVariables,
  lightTheme,
  darkTheme,
  reducedMotionTheme,
} as const;

export default cssVariables;
