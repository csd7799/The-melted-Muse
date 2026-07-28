/**
 * The Melted Muse — globals.css Writer
 *
 * The one impure act in the token layer, isolated in one file where it can be
 * seen: taking the string `globals.css.ts` produces and putting it on disk.
 *
 * Everything else in this package is a pure function. This file is not, which
 * is precisely why it is separate — `globals.css.ts` stays importable from a
 * React Server Component, a test and a build step without dragging `node:fs`
 * along with it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * USAGE
 *
 *   npm run generate       --workspace @tmm/design-tokens
 *   npm run generate:check --workspace @tmm/design-tokens
 *
 * `--check` writes nothing and exits non-zero when the committed file is stale.
 * That is the CI form; `globals.css.test.ts` asserts the same thing, so the
 * flag exists for the case where a build wants the check without the runner.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see globals.css.ts — the pure generator this wraps
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { argv, exit, stderr, stdout } from 'node:process';

import {
  GENERATED_BANNER,
  createGlobalStylesheet,
  isGlobalStylesheetCurrent,
} from './globals.css.ts';
import { createThemeBlock } from './tailwind-theme.ts';

/** The artefact's location, resolved from this file rather than the cwd. */
export const GLOBALS_CSS_URL = new URL('./globals.css', import.meta.url);

/**
 * The Tailwind `@theme` artefact.
 *
 * A second file rather than a section of `globals.css`, because the two are
 * consumed differently: `globals.css` is a plain stylesheet any surface can
 * link — an email renderer, the admin, a static page — while `@theme` is only
 * meaningful to Tailwind's compiler. Merging them would force every non-Tailwind
 * consumer to swallow a directive it cannot parse.
 */
export const TAILWIND_THEME_CSS_URL = new URL('./tailwind-theme.css', import.meta.url);

/** A human-readable path for messages, without leaking an absolute path. */
const DISPLAY_PATH = 'packages/design-tokens/src/globals.css';

/** As above, for the Tailwind artefact. */
const THEME_DISPLAY_PATH = 'packages/design-tokens/src/tailwind-theme.css';

/** The Tailwind theme file's full text, banner included. */
function createTailwindThemeStylesheet(): string {
  return `${GENERATED_BANNER}\n\n${createThemeBlock()}\n`;
}

/**
 * Write the generated stylesheet to disk.
 *
 * @returns whether the file changed. A no-op write is reported as `false` so a
 *          caller can stay quiet when there is nothing to say.
 */
export function writeGlobalStylesheet(): boolean {
  const generated = createGlobalStylesheet();
  const existing = readIfPresent();

  if (existing === generated) {
    return false;
  }

  writeFileSync(GLOBALS_CSS_URL, generated, 'utf8');
  return true;
}

/**
 * Whether the committed stylesheet is current.
 *
 * Returns `false` when the file is absent, because a missing artefact is stale
 * by definition.
 */
export function checkGlobalStylesheet(): boolean {
  const existing = readIfPresent();
  return existing === undefined ? false : isGlobalStylesheetCurrent(existing);
}

/**
 * Write the generated Tailwind `@theme` block to disk.
 *
 * @returns whether the file changed.
 */
export function writeTailwindTheme(): boolean {
  const generated = createTailwindThemeStylesheet();

  if (readIfPresent(TAILWIND_THEME_CSS_URL) === generated) {
    return false;
  }

  writeFileSync(TAILWIND_THEME_CSS_URL, generated, 'utf8');
  return true;
}

/** Whether the committed Tailwind theme artefact is current. */
export function checkTailwindTheme(): boolean {
  return readIfPresent(TAILWIND_THEME_CSS_URL) === createTailwindThemeStylesheet();
}

/** Read an artefact, or `undefined` when it does not exist yet. @internal */
function readIfPresent(url: URL = GLOBALS_CSS_URL): string | undefined {
  try {
    return readFileSync(url, 'utf8');
  } catch {
    return undefined;
  }
}

/* ========================================================================== *
 * COMMAND LINE
 *
 * Guarded by `import.meta.main`, so importing this module for its exported
 * functions never writes a file as a side effect.
 * ========================================================================== */

if (import.meta.main) {
  const artefacts = [
    { path: DISPLAY_PATH, write: writeGlobalStylesheet, check: checkGlobalStylesheet },
    { path: THEME_DISPLAY_PATH, write: writeTailwindTheme, check: checkTailwindTheme },
  ] as const;

  if (argv.includes('--check')) {
    const stale = artefacts.filter((artefact) => !artefact.check());

    if (stale.length === 0) {
      for (const artefact of artefacts) {
        stdout.write(`${artefact.path} is current.\n`);
      }
    } else {
      for (const artefact of stale) {
        stderr.write(`${artefact.path} is stale or missing.\n`);
      }
      stderr.write(
        `Regenerate — do not edit these by hand:\n` +
          `  npm run generate --workspace @tmm/design-tokens\n`,
      );
      exit(1);
    }
  } else {
    for (const artefact of artefacts) {
      const changed = artefact.write();
      stdout.write(changed ? `Wrote ${artefact.path}.\n` : `${artefact.path} already current.\n`);
    }
  }
}
