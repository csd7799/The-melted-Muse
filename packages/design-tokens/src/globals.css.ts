/**
 * The Melted Muse — Global Stylesheet Generator
 *
 * Produces the text of `globals.css` from the CSS custom properties in
 * `css-variables.ts`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A GENERATOR AND NOT A STYLESHEET
 *
 *   tokens.ts        — DATA.       The §5 values. The only file containing hex.
 *   index.ts         — DERIVATION. Pure helpers over those values.
 *   css-variables.ts — EMISSION.   Those values as CSS custom properties.
 *   globals.css.ts   — OUTPUT.     Those properties as a stylesheet file.
 *
 * A hand-written `globals.css` would be a fourth copy of the palette. It would
 * be correct on the day it was written and wrong the first time a token changed,
 * because nothing fails when a stylesheet and a token disagree — the site simply
 * renders the old colour. That is the precise failure §5.1's rule exists to
 * prevent, and it cannot be prevented by discipline.
 *
 * So `globals.css` is a BUILD ARTEFACT. It is committed (so the app never
 * depends on a generation step at runtime, and so a reviewer can see the diff a
 * token change produces), and CI asserts it matches this generator's output via
 * `isGlobalStylesheetCurrent`. A stale file is a failed build, not a bug someone
 * notices in a screenshot three weeks later.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS FILE DELIBERATELY DOES NOT EMIT
 *
 * Custom properties only — no element selectors, no resets, no base layer. A
 * declaration like `body { background: … }` is a design decision about the page,
 * not a token, and the moment it lives here the "generated, do not edit" banner
 * stops being true: someone will need to change the base layer and will edit the
 * output. Base styles belong in a separate, hand-authored stylesheet that
 * *imports* this one and consumes the variables.
 *
 * It also has no side effects: it writes no file and reads no file. It returns a
 * string. The one impure act — writing the artefact to disk — belongs to a
 * script, in one place, where it is visible.
 *
 * @see css-variables.ts `serialiseAllThemes` — the source of the rule blocks
 * @see §5.1  "No colour appears anywhere in the codebase as a raw hex value."
 * @see §5.3a Motion, and prefers-reduced-motion
 * @see §43.6 "Design tokens from §5 exist in code, not only in Figma"
 */

import { serialiseAllThemes, type SerialiseOptions } from './css-variables.ts';

/* ========================================================================== *
 * BANNER
 * ========================================================================== */

/**
 * The header written at the top of the generated file.
 *
 * DELIBERATELY CARRIES NO TIMESTAMP AND NO VERSION. A generated file that
 * stamps the time it was produced changes on every regeneration, which makes
 * every diff noisy, makes the CI drift check unusable, and trains reviewers to
 * skim past exactly the file whose diffs matter most.
 */
export const GENERATED_BANNER = `/*
 * ─────────────────────────────────────────────────────────────────────────────
 * GENERATED FILE — DO NOT EDIT
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The Melted Muse — design token custom properties.
 *
 * Produced from @tmm/design-tokens/src/globals.css.ts, which reads tokens.ts.
 * To change a value here, change the token. Editing this file directly will be
 * overwritten on the next generation and will fail the CI drift check.
 *
 * Section §5 of the Website Planning Document is the source of every value.
 * ─────────────────────────────────────────────────────────────────────────────
 */`;

/* ========================================================================== *
 * GENERATION
 * ========================================================================== */

/** Options controlling the generated stylesheet. */
export interface GlobalStylesheetOptions extends SerialiseOptions {
  /**
   * Whether to include the "do not edit" banner. Defaults to `true`.
   *
   * Set `false` only when embedding the rules inside another stylesheet, where
   * a second banner would be misleading about which file is generated.
   */
  readonly banner?: boolean;
}

/** The trailing newline every text file ends with. */
const TRAILING_NEWLINE = '\n';

/**
 * Build the complete text of `globals.css`.
 *
 * Pure: same tokens in, same bytes out, every time — which is what makes the
 * drift check below meaningful.
 *
 * @example
 *   // src/generate-globals-css.ts — run it with `npm run generate`
 *   writeFileSync('packages/design-tokens/src/globals.css', createGlobalStylesheet());
 */
export function createGlobalStylesheet(options: GlobalStylesheetOptions = {}): string {
  const { banner = true, ...serialiseOptions } = options;
  const rules = serialiseAllThemes(serialiseOptions);

  const body = banner ? `${GENERATED_BANNER}\n\n${rules}` : rules;

  return `${body}${TRAILING_NEWLINE}`;
}

/* ========================================================================== *
 * DRIFT CHECK
 *
 * The half of this arrangement that does the work. A generator nobody runs is a
 * stylesheet nobody maintains; a generator whose output is asserted in CI is a
 * guarantee.
 * ========================================================================== */

/**
 * Whether a committed `globals.css` matches what the tokens currently produce.
 *
 * Compares with line endings normalised, so a Windows checkout with
 * `core.autocrlf` enabled does not report drift that does not exist. Trailing
 * whitespace at the end of the file is also normalised, because an editor that
 * strips or adds a final newline is not a token change.
 *
 * Intended use is a CI step that reads the committed file and fails the build
 * when this returns `false`, with the remedy being "run the generator", never
 * "edit the CSS".
 *
 * @param committed The contents of the file currently on disk.
 */
export function isGlobalStylesheetCurrent(
  committed: string,
  options: GlobalStylesheetOptions = {},
): boolean {
  return normalise(committed) === normalise(createGlobalStylesheet(options));
}

/** Normalise line endings and trailing whitespace for comparison. @internal */
function normalise(css: string): string {
  return css.replace(/\r\n/g, '\n').trimEnd();
}

export default createGlobalStylesheet;
