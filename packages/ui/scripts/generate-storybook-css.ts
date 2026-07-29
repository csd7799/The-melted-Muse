/**
 * Generates Storybook's entry stylesheet from `@tmm/design-tokens`.
 *
 * The same arrangement as `apps/storefront/scripts/generate-app-css.ts`, and for
 * the same reason: `generate-globals-css.ts` deliberately emits no Tailwind
 * artefact, because one `@theme` block with two committed homes is the drift
 * this package exists to prevent. Each CONSUMER composes its own entry
 * stylesheet from `createThemeBlock()` instead.
 *
 * Storybook is a consumer. If it rendered against a different theme from the
 * storefront, §32's visual regression would be testing a design system nobody
 * ships.
 *
 * The token custom properties are NOT emitted here — `preview.ts` imports them
 * as a file, resolved by the bundler on the JavaScript side. That keeps this
 * output free of hex, so the §5.1 gate keeps its full strength.
 *
 * USAGE
 *   npm run generate       --workspace @tmm/ui
 *   npm run generate:check --workspace @tmm/ui
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { argv, exit, stderr, stdout } from 'node:process';

import { createThemeBlock } from '@tmm/design-tokens/tailwind-theme';

export const PREVIEW_CSS_URL = new URL('../.storybook/preview.css', import.meta.url);

const DISPLAY_PATH = 'packages/ui/.storybook/preview.css';

const BANNER = `/*
 * ─────────────────────────────────────────────────────────────────────────────
 * GENERATED FILE — DO NOT EDIT
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Storybook's entry stylesheet, produced from @tmm/design-tokens by
 * scripts/generate-storybook-css.ts. To change a value here, change the token.
 *
 * The token custom properties arrive separately, through the file import in
 * .storybook/preview.ts — which is why nothing below is a literal colour.
 * ─────────────────────────────────────────────────────────────────────────────
 */`;

/**
 * `source(none)` plus an explicit `@source` scope.
 *
 * Without it Tailwind's automatic content detection walks up to the repository
 * root and scans the whole monorepo — including `apps/backend`'s Medusa tree,
 * where it fails on a package manifest it cannot read. Scoping is also simply
 * correct: the only classes Storybook can render are the ones in this package.
 *
 * `.ts` as well as `.tsx`, because a class string is not always in a component:
 * `motion.ts` holds the §5.3a vocabulary, and Tailwind finds classes by scanning
 * text, not by following imports. Scoped to `.tsx` alone, every motion in that
 * file would land in the DOM matching no rule and simply not animate — a failure
 * with no error attached to it.
 *
 * Tests are then excluded again, and specifically because of
 * `no-authored-values.test.ts`: it names Tailwind's default palette in a regex —
 * `slate`, `red`, `rose` and the rest — as the list of colours a component may
 * NOT use. To the scanner that regex is just text containing class names, so
 * scanning it would generate the entire default palette into this stylesheet.
 * The file that forbids those colours would be the reason they exist.
 */
const HEAD = `@import "tailwindcss" source(none);
@source "../src/**/*.{ts,tsx}";
@source not "../src/**/*.test.ts";`;

/**
 * The canvas.
 *
 * Components are designed against the cream page (§5.1) and every §5.5 contrast
 * ratio is measured against it, so a white Storybook background would make every
 * contrast judgement in review wrong.
 */
const CANVAS = `body {
  background-color: var(--tmm-colour-surface-page);
  color: var(--tmm-colour-text-body);
  font-family: var(--tmm-font-family-body);
}`;

export function createPreviewStylesheet(): string {
  return [BANNER, '', HEAD, '', createThemeBlock(), '', CANVAS, ''].join('\n');
}

export function isPreviewStylesheetCurrent(committed: string): boolean {
  return normalise(committed) === normalise(createPreviewStylesheet());
}

/** @internal Line endings normalised so a Windows checkout is not "drift". */
function normalise(css: string): string {
  return css.replace(/\r\n/gu, '\n').trimEnd();
}

function readIfPresent(): string | undefined {
  try {
    return readFileSync(PREVIEW_CSS_URL, 'utf8');
  } catch {
    return undefined;
  }
}

export function writePreviewStylesheet(): boolean {
  const generated = createPreviewStylesheet();
  if (readIfPresent() === generated) {
    return false;
  }
  writeFileSync(PREVIEW_CSS_URL, generated, 'utf8');
  return true;
}

if (import.meta.main) {
  if (argv.includes('--check')) {
    const existing = readIfPresent();
    if (existing !== undefined && isPreviewStylesheetCurrent(existing)) {
      stdout.write(`${DISPLAY_PATH} is current.\n`);
    } else {
      stderr.write(
        `${DISPLAY_PATH} is stale or missing.\n` +
          `Regenerate it — do not edit it by hand:\n` +
          `  npm run generate --workspace @tmm/ui\n`,
      );
      exit(1);
    }
  } else {
    const changed = writePreviewStylesheet();
    stdout.write(changed ? `Wrote ${DISPLAY_PATH}.\n` : `${DISPLAY_PATH} already current.\n`);
  }
}
