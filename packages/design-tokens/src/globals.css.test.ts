/**
 * The Melted Muse — Generated Stylesheet Drift Check
 *
 * `globals.css` is a build artefact produced from `tokens.ts`. It is committed
 * so the app never depends on a generation step at runtime and so a reviewer can
 * see the diff a token change produces — but a committed artefact is only
 * trustworthy if something asserts it is current.
 *
 * Without this test the failure mode is silent and slow: a token changes, the
 * CSS is not regenerated, and the site renders the old colour indefinitely. No
 * error, no warning — exactly the drift §5.1's rule exists to prevent.
 *
 * @see globals.css.ts `isGlobalStylesheetCurrent`
 * @see §5.1 "No colour appears anywhere in the codebase as a raw hex value."
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createGlobalStylesheet, isGlobalStylesheetCurrent } from './globals.css.ts';
import { createThemeBlock } from './tailwind-theme.ts';
import { colour, spacing } from './tokens.ts';

/** Resolved relative to this file, so the test is independent of the cwd. */
const GLOBALS_CSS = new URL('./globals.css', import.meta.url);

function committedStylesheet(): string {
  return readFileSync(GLOBALS_CSS, 'utf8');
}

describe('globals.css is current', () => {
  it('matches what the tokens currently generate', () => {
    assert.ok(
      isGlobalStylesheetCurrent(committedStylesheet()),
      'packages/design-tokens/src/globals.css is stale. Regenerate it — do not edit it by hand.',
    );
  });

  it('carries the do-not-edit banner', () => {
    assert.match(committedStylesheet(), /GENERATED FILE — DO NOT EDIT/u);
  });
});

describe('the Tailwind theme block', () => {
  /**
   * Asserted against the generator's output rather than a committed file.
   *
   * This package emits no Tailwind artefact — each app composes its own entry
   * stylesheet from `createThemeBlock()`, so a second copy here would be one
   * `@theme` block with two drift-checked homes. Checking the string keeps the
   * guarantee without the duplication, and without a package test reaching up
   * into an app.
   */
  const theme = createThemeBlock();

  it('maps Tailwind utilities onto token variables, never onto literals', () => {
    /**
     * A theme compiled against a hex value is frozen at build time: dark mode,
     * theme switching and any rebrand become impossible without a rebuild. Every
     * colour must therefore resolve through `var(--tmm-*)`.
     *
     * Breakpoints are the deliberate exception — CSS does not permit `var()`
     * inside a media query condition, so those alone are literals.
     */
    for (const line of theme.split('\n')) {
      if (!/^\s+--color-/u.test(line)) continue;
      assert.match(line, /var\(--tmm-/u, `Tailwind colour is not a token reference: ${line.trim()}`);
    }
  });

  it('carries no hex literal at all', () => {
    assert.doesNotMatch(theme, /#[0-9a-fA-F]{3,8}\b/u);
  });
});

describe('the generator is deterministic', () => {
  it('produces identical output on repeated calls', () => {
    assert.equal(createGlobalStylesheet(), createGlobalStylesheet());
  });

  it('carries no timestamp or version stamp', () => {
    /**
     * A generated file that stamps the time it was produced changes on every
     * regeneration, which makes the drift check above unusable and trains
     * reviewers to skim past the diffs that matter most.
     */
    assert.doesNotMatch(createGlobalStylesheet(), /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2}/u);
  });
});

describe('the generated stylesheet carries the tokens', () => {
  const css = createGlobalStylesheet();

  it('emits every brand colour', () => {
    for (const [name, value] of Object.entries(colour.brand)) {
      assert.ok(
        css.includes(value),
        `brand.${name} (${value}) is missing from the generated stylesheet.`,
      );
    }
  });

  it('emits the spacing scale, and only the spacing scale', () => {
    /**
     * §5.3: "4, 8, 12, 16, 24, 32, 48, 64, 96px. Nothing in between." The gaps
     * are the rule, so this asserts absence as well as presence — there must be
     * no `--tmm-space-5`.
     */
    const emitted = [...css.matchAll(/--tmm-space-(\d+):/gu)].map((match) =>
      Number(match[1]),
    );
    assert.deepEqual(
      emitted.sort((a, b) => a - b),
      Object.keys(spacing)
        .map(Number)
        .sort((a, b) => a - b),
    );
  });

  it('honours prefers-reduced-motion by zeroing durations (§5.3a)', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/u);
    assert.match(css, /--tmm-duration-micro: 0ms;/u);
  });

  it('keeps semantic colours as references to the brand layer', () => {
    /**
     * `surface.page` is an alias of `brand.cream`, not a value that happens to
     * match. Emitting the resolved hex for both would break that relationship
     * silently on a rebrand.
     */
    assert.match(css, /--tmm-colour-surface-page: var\(--tmm-colour-brand-cream\);/u);
    assert.match(css, /--tmm-colour-text-on-amber: var\(--tmm-colour-brand-espresso\);/u);
  });
});
