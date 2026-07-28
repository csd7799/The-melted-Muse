/**
 * The Melted Muse — Palette Contrast Verification (§5.5)
 *
 * §5.5 closes with an instruction that has, until now, been unexecuted:
 *
 *   "All ratios above are approximate and must be verified with a contrast
 *    checker against the final hex values during design QA."
 *
 * This file is that contrast checker, run on every commit instead of once
 * during design QA. It computes WCAG 2.x contrast ratios from the hex values in
 * `tokens.ts` and asserts them against the palette's stated accessibility
 * claims, so a colour that is nudged for aesthetic reasons cannot quietly stop
 * being readable.
 *
 * WHY THIS IS A TEST AND NOT A DOCUMENT
 *
 * §5.5 identifies the palette as "warm and low-contrast by nature, which is
 * exactly what makes it feel premium — and exactly what makes it easy to fail
 * accessibility standards." A rule of that shape cannot be held by review: the
 * failure is a decimal, it is invisible on a designer's calibrated monitor, and
 * nobody re-runs a contrast checker after changing a hex by two digits.
 *
 * WCAG 2.2 AA THRESHOLDS APPLIED HERE
 *
 *   4.5:1  normal text (below 24px, or below 18.66px bold)
 *   3.0:1  large text (24px+), and non-text UI such as borders, icons, focus
 *          indicators and the boundaries of form controls
 *
 * @see §5.5 Accessibility constraints on the palette
 * @see §33  Accessibility — WCAG 2.2 AA on the purchase path
 * @see §32  "the test that matters most" — the QA layer this belongs to
 */

import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';

import { colour, colourContrast } from './tokens.ts';

/* ========================================================================== *
 * WCAG 2.x CONTRAST COMPUTATION
 *
 * Implemented here rather than imported, because the whole point is to compute
 * the ratio INDEPENDENTLY of the numbers recorded in `tokens.ts`. A checker that
 * read its expected values from the thing it is checking would verify nothing.
 *
 * The algorithm is WCAG 2.x §1.4.3 verbatim: sRGB channels normalised to 0–1,
 * linearised through the sRGB transfer function, weighted to relative luminance,
 * then (lighter + 0.05) / (darker + 0.05).
 * ========================================================================== */

/** Parse a 6-digit hex colour into sRGB channels normalised to 0–1. */
function channels(hex: string): readonly [number, number, number] {
  const digits = hex.replace('#', '');
  assert.match(digits, /^[0-9a-fA-F]{6}$/, `Not a 6-digit hex colour: ${hex}`);

  const read = (start: number): number => parseInt(digits.slice(start, start + 2), 16) / 255;
  return [read(0), read(2), read(4)];
}

/** Linearise one sRGB channel. */
function linearise(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance. */
function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map(linearise) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours. Order-independent. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [lighter, darker] = a > b ? [a, b] : [b, a];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Round to two decimal places, which is how contrast is conventionally quoted. */
function quoted(ratio: number): number {
  return Math.round(ratio * 100) / 100;
}

/** WCAG 2.2 AA thresholds. */
const AA = {
  /** Normal text — below 24px, or below 18.66px bold. */
  normalText: 4.5,
  /** Large text (24px+) and non-text UI: borders, icons, focus indicators. */
  largeTextAndNonText: 3,
} as const;

/**
 * Tolerance when comparing against the ratios recorded in `tokens.ts`.
 *
 * §5.5 calls its own figures approximate, so an exact match is the wrong
 * assertion. A tenth is tight enough to catch a wrong number and loose enough
 * to accept a rounded one.
 */
const TOLERANCE = 0.1;

/** Assert a recorded ratio matches the computed one within tolerance. */
function assertRecordedRatio(recorded: number, computed: number, label: string): void {
  const drift = Math.abs(recorded - computed);
  assert.ok(
    drift <= TOLERANCE,
    `${label}: tokens.ts records ${recorded}:1 but the hex values compute to ` +
      `${quoted(computed)}:1 (drift ${quoted(drift)}). One of the two is wrong.`,
  );
}

/* ========================================================================== *
 * THE ALGORITHM ITSELF
 *
 * Checked against the two ratios every implementation agrees on, so a bug in
 * this file cannot silently pass the palette.
 * ========================================================================== */

describe('WCAG contrast computation', () => {
  it('gives 21:1 for black on white', () => {
    assert.equal(quoted(contrastRatio('#000000', '#FFFFFF')), 21);
  });

  it('gives 1:1 for a colour against itself', () => {
    assert.equal(quoted(contrastRatio(colour.brand.amber, colour.brand.amber)), 1);
  });

  it('is order-independent', () => {
    const forward = contrastRatio(colour.brand.espresso, colour.brand.cream);
    const reverse = contrastRatio(colour.brand.cream, colour.brand.espresso);
    assert.equal(quoted(forward), quoted(reverse));
  });
});

/* ========================================================================== *
 * §5.5's THREE STATED CLAIMS
 *
 * The document makes three specific assertions about this palette. Each is
 * checked against the hex values as they stand.
 * ========================================================================== */

describe('§5.5 — the palette claims recorded in tokens.ts', () => {
  const amberOnCream = contrastRatio(colour.brand.amber, colour.brand.cream);
  const amberDeepOnCream = contrastRatio(colour.brand.amberDeep, colour.brand.cream);
  const espressoOnAmber = contrastRatio(colour.text.onAmber, colour.brand.amber);

  it('amber on cream is NOT usable for body text — the §5.5 headline finding', () => {
    assert.ok(
      amberOnCream < AA.normalText,
      `amber on cream computes to ${quoted(amberOnCream)}:1, which would pass ` +
        `normal text. §5.5 and tokens.ts both say it must not.`,
    );
    assert.equal(colourContrast.amberOnCream.usableForBodyText, false);
  });

  it('amber on cream records a ratio matching the hex values', () => {
    assertRecordedRatio(colourContrast.amberOnCream.ratio, amberOnCream, 'amber on cream');
  });

  it('amberDeep on cream passes normal text — the §5.5 remedy', () => {
    assert.ok(
      amberDeepOnCream >= AA.normalText,
      `amberDeep on cream computes to ${quoted(amberDeepOnCream)}:1, below the ` +
        `${AA.normalText}:1 floor. §5.5 offers it as THE text-safe amber; if it ` +
        `fails, the palette has no accessible amber for text at all.`,
    );
    assert.equal(colourContrast.amberDeepOnCream.usableForBodyText, true);
  });

  it('amberDeep on cream records a ratio matching the hex values', () => {
    assertRecordedRatio(
      colourContrast.amberDeepOnCream.ratio,
      amberDeepOnCream,
      'amberDeep on cream',
    );
  });

  it('espresso on amber beats white on amber — §5.5\'s "dark text, not white"', () => {
    const whiteOnAmber = contrastRatio(colour.surface.card, colour.brand.amber);
    assert.ok(
      espressoOnAmber > whiteOnAmber,
      `§5.5: "Espresso text on an amber fill is comfortably readable; white text ` +
        `on amber is not." espresso computes to ${quoted(espressoOnAmber)}:1, ` +
        `white to ${quoted(whiteOnAmber)}:1.`,
    );
  });

  it('espresso on amber passes large text and non-text UI', () => {
    assert.ok(espressoOnAmber >= AA.largeTextAndNonText);
  });

  it('espresso on amber is NOT claimed as body-text safe', () => {
    /**
     * §5.5 asserted this pairing was "comfortably readable". It measures
     * 4.08:1 — fine for a display-size label, below the 4.5:1 floor for a
     * normal-size one. The primary button moved to an `amberDeep` fill as a
     * result; this asserts tokens.ts records the truth rather than the
     * document's estimate.
     */
    assert.ok(espressoOnAmber < AA.normalText);
    assert.equal(colourContrast.espressoOnAmber.usableForBodyText, false);
    assert.equal(colourContrast.espressoOnAmber.textSafeAlternative, 'text.onAmberDeep');
  });

  it('espresso on amber records a ratio matching the hex values', () => {
    assertRecordedRatio(
      colourContrast.espressoOnAmber.ratio,
      espressoOnAmber,
      'espresso on amber',
    );
  });

  it('amber on cream is NOT claimed to clear the 3:1 non-text floor', () => {
    /**
     * 2.93:1 — below 3:1 by seven hundredths. §5.5 recorded "roughly 3:1" and
     * concluded amber was legal for borders, icons and focus indicators. It is
     * not. A margin this fine is the case for a machine: no reviewer catches it.
     */
    assert.ok(amberOnCream < AA.largeTextAndNonText);
    assert.equal(colourContrast.amberOnCream.usableForNonTextUi, false);
    assert.equal(colourContrast.amberOnCream.usableForLargeText, false);
  });
});

/* ========================================================================== *
 * THE PRIMARY BUTTON (§5.4)
 *
 * The one component §33 puts squarely on the purchase path, and the reason the
 * palette needed measuring at all.
 * ========================================================================== */

describe('§5.4 — the primary button', () => {
  const label = contrastRatio(colour.text.onAmberDeep, colour.brand.amberDeep);
  const fill = contrastRatio(colour.brand.amberDeep, colour.surface.page);

  it('the label passes normal text on the fill', () => {
    assert.ok(
      label >= AA.normalText,
      `The primary button label computes to ${quoted(label)}:1 against the ` +
        `${AA.normalText}:1 floor. A button label is normal-size text.`,
    );
  });

  it('the fill is perceivable against the page without a border', () => {
    /**
     * WCAG 2.2 1.4.11: the boundary of a control must clear 3:1 against its
     * background, or the control needs a visible border to supply it.
     */
    assert.ok(
      fill >= AA.largeTextAndNonText,
      `The button fill computes to ${quoted(fill)}:1 against the page. Below ` +
        `${AA.largeTextAndNonText}:1 it needs a border to be perceivable.`,
    );
  });

  it('beats the pairing §5.5 originally specified', () => {
    assert.ok(
      label > espressoOnAmberRatio(),
      'The replacement must be measurably better than espresso-on-amber.',
    );
  });

  it('records its ratio in tokens.ts', () => {
    assertRecordedRatio(
      colourContrast.creamOnAmberDeep.ratio,
      label,
      'the primary button label',
    );
  });
});

/** The pairing §5.5 specified, for comparison. @internal */
function espressoOnAmberRatio(): number {
  return contrastRatio(colour.text.onAmber, colour.brand.amber);
}

/* ========================================================================== *
 * EVERY TEXT COLOUR ON THE PAGE BACKGROUND
 *
 * §5.5 examines amber because it is the obvious risk. These check the rest of
 * the palette against the same standard, on `surface.page` — which §5.1 makes
 * the canvas for the whole site.
 * ========================================================================== */

describe('§5.5 — text colours on the page background', () => {
  const page = colour.surface.page;

  const passing = [
    ['text.heading', colour.text.heading],
    ['text.body', colour.text.body],
    ['text.muted', colour.text.muted],
    ['brand.amberDeep', colour.brand.amberDeep],
    ['brand.rose', colour.brand.rose],
    ['state.success', colour.state.success],
    ['state.warningDeep', colour.state.warningDeep],
    ['state.error', colour.state.error],
  ] as const;

  for (const [label, value] of passing) {
    it(`${label} passes normal text on the page background`, () => {
      const ratio = contrastRatio(value, page);
      assert.ok(
        ratio >= AA.normalText,
        `${label} computes to ${quoted(ratio)}:1 against the ${AA.normalText}:1 floor.`,
      );
    });
  }

  it('every colour above records its measured ratio in tokens.ts', () => {
    const recorded = [
      [colourContrast.mutedOnCream, colour.text.muted, 'text.muted'],
      [colourContrast.roseOnCream, colour.brand.rose, 'brand.rose'],
      [colourContrast.warningDeepOnCream, colour.state.warningDeep, 'state.warningDeep'],
    ] as const;

    for (const [entry, value, label] of recorded) {
      assertRecordedRatio(entry.ratio, contrastRatio(value, page), label);
    }
  });

  it('state.warning is quarantined to fills — it fails even the 3:1 floor', () => {
    /**
     * 2.88:1. §5.1 assigns warning to "low stock, made-to-order lead time" —
     * exactly the messages a deadline-driven gift shopper (§2.1: "deadline
     * anxiety is the biggest conversion killer") must be able to read.
     *
     * The token is kept at §5.1's golden value for fills and tints, and
     * `state.warningDeep` carries the meaning. This asserts the quarantine is
     * recorded rather than remembered.
     */
    const warning = contrastRatio(colour.state.warning, page);
    assert.ok(warning < AA.largeTextAndNonText);
    assert.equal(colourContrast.warningOnCream.usableForBodyText, false);
    assert.equal(colourContrast.warningOnCream.usableForNonTextUi, false);
    assert.equal(colourContrast.warningOnCream.textSafeAlternative, 'state.warningDeep');
  });

  it('rose works as a badge fill and as badge text — §5.1 does not say which', () => {
    /**
     * §5.1 assigns rose to "sale tags, custom-order badges, limited editions"
     * without saying whether it is the fill or the label. Both readings are the
     * same comparison against cream, so one value satisfies both and the
     * ambiguity never has to be resolved.
     */
    const roseOnPage = contrastRatio(colour.brand.rose, page);
    const creamOnRose = contrastRatio(colour.brand.cream, colour.brand.rose);

    assert.ok(roseOnPage >= AA.normalText, 'rose as badge text on the page');
    assert.ok(creamOnRose >= AA.normalText, 'a cream label on a rose badge');
    assert.equal(quoted(roseOnPage), quoted(creamOnRose));
  });
});

/* ========================================================================== *
 * THE amberDeep SUBSTITUTION RULE
 *
 * §5.5's remedy is only a remedy if the substitute is measurably better.
 * ========================================================================== */

describe('§5.5 — the amber → amberDeep substitution', () => {
  it('amberDeep is a strict improvement on amber against cream', () => {
    const amber = contrastRatio(colour.brand.amber, colour.brand.cream);
    const deep = contrastRatio(colour.brand.amberDeep, colour.brand.cream);
    assert.ok(
      deep > amber,
      `The text-safe alternative must be darker in contrast terms: amber ` +
        `${quoted(amber)}:1 vs amberDeep ${quoted(deep)}:1.`,
    );
  });

  it('names amberDeep as the alternative, and amberDeep needs none', () => {
    assert.equal(colourContrast.amberOnCream.textSafeAlternative, 'brand.amberDeep');
    assert.equal(colourContrast.amberDeepOnCream.textSafeAlternative, null);
  });
});
