/**
 * The Melted Muse — storefront stylesheet generator.
 *
 * Writes `app/globals.css` from `@tmm/design-tokens`. Mirrors the arrangement in
 * the token package: a committed build artefact, a pure generator, and a
 * `--check` mode so CI can fail on drift.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE DOES NOT EMIT: THE PALETTE
 *
 * The `--tmm-*` custom properties are NOT inlined here. They arrive through
 * `import '@tmm/design-tokens/globals.css'` in `app/layout.tsx`, resolved by
 * the bundler on the JavaScript side rather than by a CSS `@import` — which is
 * both more reliable across the Tailwind PostCSS plugin and Next's own pipeline,
 * and keeps this file free of hex.
 *
 * That second property is the load-bearing one. Everything below is a `var()`
 * reference, so `apps/` stays clean under the §5.1 `no-raw-hex` CI gate and the
 * gate keeps its full strength — no per-file exclusion, no generated artefact
 * quietly carrying a palette past the check that exists to find exactly that.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * USAGE
 *
 *   npm run generate       --workspace @tmm/storefront
 *   npm run generate:check --workspace @tmm/storefront
 *
 * @see TECHNICAL_ARCHITECTURE.md §3.1 — Tailwind CSS v4, theme from the tokens
 * @see §5.1 — no colour appears anywhere as a raw hex value
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { argv, exit, stderr, stdout } from 'node:process';

import { createThemeBlock } from '@tmm/design-tokens/tailwind-theme';

/** The artefact's location, resolved from this file rather than the cwd. */
export const APP_CSS_URL = new URL('../app/globals.css', import.meta.url);

/** A human-readable path for messages, without leaking an absolute path. */
const DISPLAY_PATH = 'apps/storefront/app/globals.css';

/**
 * The banner. Carries no timestamp, for the same reason the token package's does
 * not: a file that stamps its own generation time changes on every run, which
 * makes the drift check unusable and trains reviewers to skim past it.
 */
const BANNER = `/*
 * ─────────────────────────────────────────────────────────────────────────────
 * GENERATED FILE — DO NOT EDIT
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The Melted Muse — storefront stylesheet.
 *
 * Produced from @tmm/design-tokens by scripts/generate-app-css.ts.
 * To change a value here, change the token. Editing this file directly will be
 * overwritten on the next generation and will fail the CI drift check.
 *
 * Section §5 of the Website Planning Document is the source of every value.
 * ─────────────────────────────────────────────────────────────────────────────
 */`;

/**
 * Build the complete stylesheet text.
 *
 * Order is load-bearing: `@import "tailwindcss"` must come first, because CSS
 * requires every `@import` to precede any other rule.
 */
export function createAppStylesheet(): string {
  return [BANNER, '', '@import "tailwindcss";', '', createThemeBlock(), ''].join('\n');
}

/** Whether the committed stylesheet matches what the tokens currently produce. */
export function isAppStylesheetCurrent(committed: string): boolean {
  return normalise(committed) === normalise(createAppStylesheet());
}

/**
 * Normalise line endings and trailing whitespace before comparing, so a Windows
 * checkout with `core.autocrlf` enabled does not report drift that is not there.
 * @internal
 */
function normalise(css: string): string {
  return css.replace(/\r\n/gu, '\n').trimEnd();
}

/** @returns whether the file changed. */
export function writeAppStylesheet(): boolean {
  const generated = createAppStylesheet();
  if (readIfPresent() === generated) {
    return false;
  }
  writeFileSync(APP_CSS_URL, generated, 'utf8');
  return true;
}

/** Read the artefact, or `undefined` when it does not exist yet. @internal */
function readIfPresent(): string | undefined {
  try {
    return readFileSync(APP_CSS_URL, 'utf8');
  } catch {
    return undefined;
  }
}

/* ========================================================================== *
 * COMMAND LINE
 * ========================================================================== */

if (import.meta.main) {
  if (argv.includes('--check')) {
    const existing = readIfPresent();
    if (existing !== undefined && isAppStylesheetCurrent(existing)) {
      stdout.write(`${DISPLAY_PATH} is current.\n`);
    } else {
      stderr.write(
        `${DISPLAY_PATH} is stale or missing.\n` +
          `Regenerate it — do not edit it by hand:\n` +
          `  npm run generate --workspace @tmm/storefront\n`,
      );
      exit(1);
    }
  } else {
    const changed = writeAppStylesheet();
    stdout.write(changed ? `Wrote ${DISPLAY_PATH}.\n` : `${DISPLAY_PATH} already current.\n`);
  }
}
