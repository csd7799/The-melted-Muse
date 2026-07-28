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

import { createGlobalStylesheet, isGlobalStylesheetCurrent } from './globals.css.ts';

/** The artefact's location, resolved from this file rather than the cwd. */
export const GLOBALS_CSS_URL = new URL('./globals.css', import.meta.url);

/** A human-readable path for messages, without leaking an absolute path. */
const DISPLAY_PATH = 'packages/design-tokens/src/globals.css';

/**
 * NO TAILWIND ARTEFACT IS EMITTED HERE, DELIBERATELY.
 *
 * `tailwind-theme.ts` produces the `@theme` block as a string, and each app
 * composes its own entry stylesheet from it — the storefront does this in
 * `apps/storefront/scripts/generate-app-css.ts`, where the block is joined to
 * `@import "tailwindcss"` in the order CSS requires.
 *
 * Emitting a copy here as well would give one `@theme` block two committed,
 * drift-checked homes. Two copies of one thing is the failure this package
 * exists to prevent, and it does not stop being that failure when both copies
 * are generated.
 */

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

/** Read the artefact, or `undefined` when it does not exist yet. @internal */
function readIfPresent(): string | undefined {
  try {
    return readFileSync(GLOBALS_CSS_URL, 'utf8');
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
  if (argv.includes('--check')) {
    if (checkGlobalStylesheet()) {
      stdout.write(`${DISPLAY_PATH} is current.\n`);
    } else {
      stderr.write(
        `${DISPLAY_PATH} is stale or missing.\n` +
          `Regenerate it — do not edit it by hand:\n` +
          `  npm run generate --workspace @tmm/design-tokens\n`,
      );
      exit(1);
    }
  } else {
    const changed = writeGlobalStylesheet();
    stdout.write(changed ? `Wrote ${DISPLAY_PATH}.\n` : `${DISPLAY_PATH} already current.\n`);
  }
}
