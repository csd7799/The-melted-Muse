/**
 * The Melted Muse — the §5.1 rule, enforced inside the component library
 *
 * The repository already has a CI gate that fails on a hex literal outside the
 * token source — a six-digit hex is what it looks for. (One cannot be written
 * here as an example: this file is scanned by that same gate, and quoting one
 * would fail the build. That is the rule working.) It does not catch the two
 * ways a design system actually erodes:
 *
 *   className="bg-[oklch(0.7_0.1_60)]"    a colour that is not a hex
 *   className="rounded-[14px]"            a size that is not on the scale
 *
 * Both are arbitrary values invented at the point of use, and both are exactly
 * what §5.1 and §5.3 exist to prevent — §5.3's spacing scale says "nothing in
 * between" and means it. This test reads the component sources and asserts that
 * every design value arrives through a token.
 *
 * Source text rather than rendered output, deliberately: Node's native type
 * stripping does not support JSX, so a `.tsx` module cannot be imported by the
 * native test runner. Reading the source is what is available without adding a
 * renderer, a JSX transform and a DOM to a package that has no dependencies —
 * and it checks the thing that actually matters, which is what was written.
 *
 * @see §5.1 "No colour appears anywhere in the codebase as a raw hex value."
 * @see §5.3 "Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96px. Nothing in between."
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const SRC = new URL('./', import.meta.url);

/** Every component source in this package. */
const sources = readdirSync(SRC)
  .filter((name) => name.endsWith('.tsx'))
  .map((name) => ({ name, text: readFileSync(new URL(name, SRC), 'utf8') }));

it('finds component sources to check', () => {
  assert.ok(sources.length > 0, 'No .tsx sources found — this test would pass vacuously.');
});

describe('§5.1 — no colour is authored in a component', () => {
  for (const { name, text } of sources) {
    it(`${name} contains no hex literal`, () => {
      assert.doesNotMatch(text, /#[0-9a-fA-F]{3,8}\b/u);
    });

    it(`${name} contains no CSS colour function`, () => {
      /**
       * `rgb()`, `hsl()`, `oklch()`, `color-mix()` — every way to write a colour
       * that is not a hex and would therefore slip past the repository gate.
       */
      assert.doesNotMatch(text, /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\s*\(/u);
    });

    it(`${name} names no colour word in an arbitrary value`, () => {
      /** Tailwind's own palette, reachable as `bg-slate-500` if the defaults stay on. */
      assert.doesNotMatch(
        text,
        /\b(?:bg|text|border|ring|fill|stroke)-(?:slate|gray|grey|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/u,
      );
    });
  }
});

describe('§5.3 — no size is authored in a component', () => {
  for (const { name, text } of sources) {
    it(`${name} uses no arbitrary length outside a token reference`, () => {
      /**
       * Tailwind arbitrary values — `p-[14px]`, `rounded-[3px]`, `w-[27rem]`.
       * Legal only when the arbitrary value IS a token: `min-h-[var(--tmm-*)]`
       * is how a component reaches a token Tailwind has no namespace for.
       */
      const arbitrary = [...text.matchAll(/-\[([^\]]+)\]/gu)].map((match) => match[1] ?? '');

      for (const value of arbitrary) {
        assert.match(
          value,
          /^var\(--tmm-/u,
          `${name}: arbitrary value "${value}" is not a token reference. ` +
            `Add a token to @tmm/design-tokens rather than a value here.`,
        );
      }
    });
  }
});

describe('§5.5 — the palette rulings survive into components', () => {
  const button = sources.find((source) => source.name === 'button.tsx');

  it('the primary button does not use the 4.08:1 pairing §5.4 specified', () => {
    assert.ok(button, 'button.tsx not found');
    /**
     * `bg-brand-amber` with `text-text-on-amber` measures 4.08:1 — below the
     * 4.5:1 floor for a normal-size label. The primary button must use
     * `amber-deep` with `on-amber-deep` (4.79:1). See tokens.ts.
     */
    assert.doesNotMatch(button.text, /bg-brand-amber(?!-deep)\b/u);
  });

  it('nothing uses state.warning as a foreground', () => {
    /**
     * 2.88:1 — below even the 3:1 non-text floor, so it cannot be text, an
     * icon, or a status dot. `state.warning-deep` carries the meaning.
     */
    for (const { name, text } of sources) {
      assert.doesNotMatch(
        text,
        /text-state-warning(?!-deep)\b/u,
        `${name}: state.warning is a tint only — use state.warning-deep for text.`,
      );
    }
  });
});
