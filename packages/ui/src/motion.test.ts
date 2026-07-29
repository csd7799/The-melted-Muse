/**
 * The Melted Muse — §5.3a's rules, asserted against the motion vocabulary
 *
 * `motionBudget` in `tokens.ts` encodes §5.3a's constraints as data — allowed
 * properties, no looping, nothing on the LCP element, reduced motion removed
 * rather than shortened. Until this file existed, nothing read them. A budget
 * that no test consults is a comment with a type annotation.
 *
 * So these tests do not check that `motion.ts` says what it says. They check
 * that what it says still agrees with the token source, and that a motion added
 * later cannot quietly break a rule the earlier six keep. The vocabulary is
 * exported as one object precisely so this suite iterates it — a seventh motion
 * added as a bare `export const` and left out of that object would be the one
 * gap here, which is why the first test closes it.
 *
 * @see §5.3a Signature motion vocabulary and its budget
 * @see §29.1 CLS — why the allowed-property list is short
 * @see §33.1 prefers-reduced-motion
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { motionBudget, motionDuration, motionEasing } from '@tmm/design-tokens';
import { createGlobalStylesheet } from '@tmm/design-tokens/stylesheet';

import { duration, easing, motion, type MotionName } from './motion.ts';

const SRC = new URL('./', import.meta.url);
const MOTION_SOURCE = readFileSync(new URL('motion.ts', SRC), 'utf8');

const entries = Object.entries(motion) as readonly (readonly [MotionName, string])[];

/** `wickCatch` → `wick-catch`. The same transform `css-variables.ts` applies. */
function kebab(token: string): string {
  return token.replace(/([a-z0-9])([A-Z])/gu, '$1-$2').toLowerCase();
}

describe('the vocabulary is complete', () => {
  it('has at least one motion to check', () => {
    assert.ok(entries.length > 0, 'The vocabulary is empty — every test below would pass vacuously.');
  });

  it('names all three of §5.3a’s motions', () => {
    /**
     * §5.3a names exactly three. They may be joined by neutral primitives, but
     * none of the three may be renamed away: a component asking for "the wax
     * settle" is asking for the motion that section describes, and a rename
     * would leave the specification pointing at nothing.
     */
    for (const name of ['warmGlow', 'waxSettle', 'wickCatch'] as const) {
      assert.ok(name in motion, `§5.3a names "${name}" — it must remain in the vocabulary.`);
    }
  });

  it('exports every motion through the vocabulary object', () => {
    /**
     * The suite iterates `motion`, so a motion exported on its own would escape
     * every rule below. This finds the export statements in the source and
     * requires each one to appear in the object.
     */
    const exported = [...MOTION_SOURCE.matchAll(/^export const (\w+): string =/gmu)].map(
      (match) => match[1] ?? '',
    );

    assert.ok(exported.length > 0, 'No motion exports found — the pattern above has drifted.');

    for (const name of exported) {
      assert.ok(
        name in motion,
        `"${name}" is exported but is not in the vocabulary object, so no rule in this ` +
          `suite applies to it. Add it to \`motion\`.`,
      );
    }
  });
});

describe('§5.1 — every value arrives through a token', () => {
  it('maps every duration token, and only real ones', () => {
    /**
     * `motion.ts` writes these longhand rather than deriving them, because a
     * class Tailwind cannot find in source text generates no CSS. `satisfies`
     * already forces every token to be present; this checks the other half —
     * that each one points at the variable its key names, rather than at a
     * neighbour's. A copy-paste that leaves `panel` mapped to `standard` type-
     * checks perfectly.
     */
    for (const token of Object.keys(motionDuration)) {
      const utility = duration[token as keyof typeof duration];
      assert.equal(
        utility,
        `duration-[var(--tmm-duration-${kebab(token)})]`,
        `The "${token}" duration must resolve to its own token variable.`,
      );
    }
  });

  it('maps every easing token to its theme utility', () => {
    for (const token of Object.keys(motionEasing)) {
      assert.equal(easing[token as keyof typeof easing], `ease-${kebab(token)}`);
    }
  });

  it('authors no duration as a number', () => {
    /**
     * `duration-200` is a Tailwind built-in and would work — which is exactly
     * why it needs a test. It would also be a value authored in a component,
     * outside the token source, invisible to a rebrand and to §5.3a's own
     * numbers. The hex gate cannot see it because it is not a colour.
     */
    for (const [name, classes] of entries) {
      assert.doesNotMatch(
        classes,
        /\bduration-\d/u,
        `${name}: a numeric duration bypasses the token source. Use \`duration.*\`.`,
      );
    }
  });

  it('authors no easing curve inline', () => {
    for (const [name, classes] of entries) {
      assert.doesNotMatch(
        classes,
        /cubic-bezier|\bease-(?:in|out|linear)\b/u,
        `${name}: easing belongs in \`motionEasing\`, not in a class string.`,
      );
    }
  });
});

describe('§5.3a — the budget', () => {
  it('animates only properties that do not force layout', () => {
    /**
     * `motionBudget.animatableProperties` is transform and opacity: the two that
     * compose without reflow or repaint. `shadow` is §5.3a's own named exception
     * for the amber card glow — it repaints, it does not reflow — and `transition`
     * is Tailwind's default set, which is those properties plus colour.
     *
     * Anything else is the failure this test exists for: `transition-all` on a
     * grid of forty cards animates every property that happens to change,
     * including geometry, and §29.1's CLS allowance is not large enough to
     * absorb that.
     */
    const allowed = new Set([
      'transition',
      'transition-opacity',
      'transition-transform',
      'transition-shadow',
    ]);

    for (const [name, classes] of entries) {
      const used = classes.split(' ').filter((cls) => cls.startsWith('transition'));

      assert.equal(used.length, 1, `${name}: expected exactly one transition property utility.`);

      const [property] = used;
      assert.ok(
        property !== undefined && allowed.has(property),
        `${name}: "${property ?? ''}" is outside §5.3a's allowed properties ` +
          `(${motionBudget.animatableProperties.join(', ')}, plus the named shadow exception).`,
      );
    }
  });

  it('nothing loops', () => {
    /**
     * §5.3a: nothing animates on a loop. A looping animation is motion the
     * customer cannot dismiss, it keeps the compositor awake on a phone, and
     * §33.1 gives no way to stop it short of the reduced-motion switch.
     *
     * The skeleton loader's pulse is the deliberate exception and is not in this
     * vocabulary: it loops because it represents work still in progress, and it
     * stops when the content arrives.
     */
    assert.equal(motionBudget.allowLooping, false);

    for (const [name, classes] of entries) {
      assert.doesNotMatch(classes, /\banimate-|\binfinite\b/u, `${name}: must not loop.`);
    }
  });

  it('spends nothing against the 15KB animation budget', () => {
    /**
     * The vocabulary is class strings; the motion is CSS. This asserts the
     * claim rather than trusting it — if this file ever grows a runtime, the
     * measured size below stops being a rounding error and the budget has to be
     * argued for rather than assumed.
     */
    assert.equal(motionBudget.maxJsKb, 15);

    const totalBytes = entries.reduce((sum, [, classes]) => sum + classes.length, 0);
    assert.ok(
      totalBytes < 1024,
      `The vocabulary is ${totalBytes} bytes of class strings. Past a kilobyte it is no ` +
        `longer obviously free, and §5.3a's budget needs checking.`,
    );
  });
});

describe('§5.3a, §33.1 — reduced motion is removed, not shortened', () => {
  it('is the strategy the tokens record', () => {
    assert.equal(motionBudget.reducedMotionStrategy, 'remove');
  });

  it('zeroes every duration the vocabulary uses', () => {
    /**
     * The primary mechanism, and the one no component can opt out of. `motion.ts`
     * states in its documentation that all four durations are zeroed under
     * `prefers-reduced-motion`; this is where that claim is checked, against the
     * generated stylesheet rather than against the sentence.
     *
     * The design-tokens suite asserts the media query exists and that `micro` is
     * zeroed. It does not assert all four, and "all four" is what the vocabulary
     * depends on — `panel` and `wickCatch` are the two longest motions on the
     * site and would be the two left running.
     */
    const css = createGlobalStylesheet();
    const [, reduced = ''] = css.split('@media (prefers-reduced-motion: reduce)');

    assert.notEqual(reduced, '', 'No prefers-reduced-motion block in the generated stylesheet.');

    for (const token of Object.keys(motionDuration)) {
      assert.match(
        reduced,
        new RegExp(`--tmm-duration-${kebab(token)}: 0ms;`, 'u'),
        `"${token}" is not zeroed under prefers-reduced-motion, so it would be shortened ` +
          `by a media query somewhere else, or not at all.`,
      );
    }
  });

  it('carries the escape on every motion as well', () => {
    /**
     * Deliberately redundant with the zeroed durations. The two mechanisms fail
     * differently: a component that hard-codes a duration escapes the variable
     * override but not this, and a `@theme` block regenerated wrongly breaks the
     * override without touching this. §33.1 is not a place for a single point of
     * failure.
     */
    for (const [name, classes] of entries) {
      assert.match(
        classes,
        /\bmotion-reduce:transition-none\b/u,
        `${name}: must carry its own reduced-motion escape.`,
      );
    }
  });
});

describe('§29.1 — nothing claims the LCP element', () => {
  it('is the rule the tokens record', () => {
    assert.equal(motionBudget.allowedOnLcpElement, false);
  });

  it('documents the constraint where the hero motion is defined', () => {
    /**
     * `wickCatch` is the only motion in this vocabulary aimed at the hero, and
     * the hero is the likeliest LCP element on the site. That is safe only if
     * the class goes on a layer ABOVE the hero rather than on the hero image
     * itself — a distinction no type can express and no linter can catch.
     *
     * What can be checked is that the warning stays attached to the definition.
     * A future edit that tidies the comment away removes the only thing standing
     * between this motion and a regressed Largest Contentful Paint, so the test
     * fails and says why.
     */
    const [, wickCatchDoc = ''] = MOTION_SOURCE.split('**Wick catch**');
    const definition = wickCatchDoc.slice(0, wickCatchDoc.indexOf('export const wickCatch'));

    assert.match(
      definition,
      /LCP/u,
      'The wick catch must document that it goes on a layer above the hero, never on the ' +
        'hero image itself. Removing that note removes the only guard there is.',
    );
  });

  it('excludes the story files that would otherwise scan into the theme', () => {
    /**
     * Not a motion rule, but it belongs to the same mechanism and there is
     * nowhere better for it. Storybook's stylesheet scans `.ts` so that this
     * vocabulary is found at all, and excludes `.test.ts` so that
     * `no-authored-values.test.ts` — which names Tailwind's default palette in a
     * regex — does not generate that palette into the build.
     *
     * If the exclusion is dropped, the file forbidding those colours becomes the
     * reason they exist. Checked here because this suite is why the `.ts` scan
     * was widened in the first place.
     */
    const generator = readFileSync(new URL('../scripts/generate-storybook-css.ts', SRC), 'utf8');

    assert.match(generator, /@source "\.\.\/src\/\*\*\/\*\.\{ts,tsx\}"/u);
    assert.match(generator, /@source not "\.\.\/src\/\*\*\/\*\.test\.ts"/u);
  });
});

describe('the named motions carry §5.3a’s intent', () => {
  it('the warm glow is a shadow transition, and quick', () => {
    /**
     * §5.3a specifies the amber shadow by name. `micro` rather than `standard`
     * because this fires on pointer movement across a catalogue grid, where a
     * 250ms glow trailing the cursor over forty cards reads as lag.
     */
    assert.match(motion.warmGlow, /\btransition-shadow\b/u);
    assert.ok(motion.warmGlow.includes(duration.micro));
  });

  it('the wax settle uses the settle curve, and only it does', () => {
    /**
     * The slight overshoot is the physical read of something coming to rest,
     * which is what makes it a confirmation. Used on anything other than a
     * confirmation it stops meaning "it worked" — so the curve stays exclusive
     * to this motion, and this test is what keeps it that way.
     */
    assert.ok(motion.waxSettle.includes(easing.settle));

    for (const [name, classes] of entries) {
      if (name === 'waxSettle') continue;
      assert.ok(
        !classes.includes(easing.settle),
        `${name}: the settle curve belongs to confirmation alone (§5.3a).`,
      );
    }
  });

  it('the wick catch is an opacity cross-fade at its own duration', () => {
    assert.match(motion.wickCatch, /\btransition-opacity\b/u);
    assert.ok(motion.wickCatch.includes(duration.wickCatch));
  });
});

describe('the suite sees the file it is testing', () => {
  it('finds motion.ts on disk', () => {
    /**
     * Three tests above read the source text rather than the module, and text
     * assertions pass happily against an empty string. This is the guard.
     */
    assert.ok(readdirSync(SRC).includes('motion.ts'));
    assert.ok(MOTION_SOURCE.length > 1000, 'motion.ts read as suspiciously short.');
  });
});
