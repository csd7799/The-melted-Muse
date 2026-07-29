/**
 * The Melted Muse — the §5.3a motion vocabulary
 *
 * §5.3a does not describe motion as a set of durations. It names three motions
 * and says what each one is for:
 *
 *   "wick catch"  the hero's flame catching, once per session
 *   "wax settle"  confirmation — add-to-cart, proof approved
 *   "warm glow"   a product card lifting under the pointer, in amber not grey
 *
 * The tokens for those already exist. What did not exist is the vocabulary: the
 * named motion as one thing a component reaches for. Without it every component
 * assembles its own from parts —
 *
 *   transition-shadow duration-[var(--tmm-duration-micro)] ease-[…movement]
 *
 * — which is correct in `product-card.tsx` and is correct in `skeleton.tsx`, and
 * will be correct in the first fifteen components. It is the twentieth that
 * picks `standard` where `micro` was meant, on a card in a grid of forty, and
 * nothing catches it because nothing was ever written down. §5.3a's whole point
 * is that these motions are *recognisable*; a vocabulary assembled fresh each
 * time is not a vocabulary.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY EVERY CLASS BELOW IS A WHOLE LITERAL STRING
 *
 * Tailwind v4 finds classes by scanning source *text*. A class built at runtime
 * — `` `duration-[var(--tmm-duration-${token})]` `` — produces no CSS, because
 * the scanner never sees that string. It fails silently: the class lands in the
 * DOM, matches no rule, and the element simply does not animate.
 *
 * So the maps below are written out in full rather than derived from the token
 * object, and `satisfies Record<MotionDurationToken, string>` is what keeps them
 * honest — add a duration token and this file stops compiling until it is
 * spelled out here. Composition happens BETWEEN literals, never inside one.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THIS FILE COSTS NOTHING AGAINST THE 15KB BUDGET
 *
 * §5.3a caps total animation JavaScript at 15KB gzipped (`motionBudget.maxJsKb`).
 * Nothing here is animation JavaScript: these are class strings, and the motion
 * they name is CSS. The budget stays entirely available for the one place that
 * may genuinely need a library — the studio's live preview (E4.5) — rather than
 * being spent on the catalogue.
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1). Every duration is a `--tmm-*`
 * reference; every easing is a theme utility generated from `motionEasing`.
 *
 * @see §5.3a Signature motion vocabulary, and the budget it calls non-negotiable
 * @see §29.1 CLS — why only transform and opacity are on the allowed list
 * @see §33.1 prefers-reduced-motion
 */

import { motionBudget } from '@tmm/design-tokens';
import type { MotionDurationToken, MotionEasingToken } from '@tmm/design-tokens';

import { cx } from './class-names.ts';

/* ========================================================================== *
 * PRIMITIVES
 * ========================================================================== */

/**
 * Durations, as the arbitrary-value form Tailwind requires.
 *
 * `tailwind-theme.ts` explains why there is no `duration-micro` utility: v4 has
 * no `--duration-*` theme namespace, so inventing one would emit variables
 * Tailwind ignores and produce a class that silently does nothing. The arbitrary
 * form is the supported route to a token, not a workaround.
 *
 * These need no reduced-motion variant of their own. `globals.css` zeroes all
 * four custom properties inside `@media (prefers-reduced-motion: reduce)`, so a
 * 250ms transition is already a 0ms one before any component is consulted —
 * §5.3a's "removed, not shortened" holding at the variable layer, where no
 * component can opt out of it.
 */
export const duration = {
  micro: 'duration-[var(--tmm-duration-micro)]',
  standard: 'duration-[var(--tmm-duration-standard)]',
  panel: 'duration-[var(--tmm-duration-panel)]',
  wickCatch: 'duration-[var(--tmm-duration-wick-catch)]',
} as const satisfies Record<MotionDurationToken, string>;

/** Easing curves. Real utilities, because `--ease-*` IS a v4 namespace. */
export const easing = {
  entrance: 'ease-entrance',
  movement: 'ease-movement',
  settle: 'ease-settle',
} as const satisfies Record<MotionEasingToken, string>;

/**
 * The properties a motion may animate.
 *
 * `motionBudget.animatableProperties` is `['transform', 'opacity']` — the two
 * that compose on the GPU without forcing layout or paint. Animating `height`,
 * `top` or `margin` is what turns a 40-card grid into a dropped frame budget,
 * and §29.1's CLS allowance is not large enough to absorb it.
 *
 * `shadow` is the deliberate exception, and it is §5.3a's own: that section adds
 * the amber glow by name and calls it "cheap, brand-specific, and applies
 * everywhere the catalogue appears". It is recorded as an exception here for the
 * same reason `elevation.glow` records the third shadow level as one — so it
 * reads as a ruling rather than as drift. A shadow transition repaints; it does
 * not reflow, which is why this one is affordable and `height` would not be.
 */
const PROPERTY = {
  opacity: 'transition-opacity',
  transform: 'transition-transform',
  /** Both of §5.3a's allowed properties, plus colour — Tailwind's default set. */
  both: 'transition',
  /** §5.3a's named exception. See above. */
  shadow: 'transition-shadow',
} as const;

/**
 * Belt and braces on reduced motion.
 *
 * The zeroed durations in `globals.css` already remove the motion. This adds
 * `transition-none` on top, because the two mechanisms fail differently: a
 * component that hard-codes its own duration would escape the variable override
 * but not this, and a `@theme` block regenerated wrongly would break the
 * override without breaking this. §33.1 is not a place to rely on one mechanism.
 */
const REDUCED = 'motion-reduce:transition-none';

/* ========================================================================== *
 * THE THREE NAMED MOTIONS (§5.3a)
 * ========================================================================== */

/**
 * **Warm glow** — a product card lifting under the pointer.
 *
 * §5.3a: "product cards gain a soft amber shadow on hover rather than a grey
 * one". Pair with `shadow-rest group-hover:shadow-glow`; this supplies only the
 * transition, because which shadow appears is the card's decision and how it
 * arrives is this file's.
 *
 * `micro`, not `standard`: this fires on pointer movement across a grid, and a
 * 250ms glow chasing the cursor over forty cards reads as lag rather than as
 * warmth.
 */
export const warmGlow: string = cx(PROPERTY.shadow, duration.micro, easing.movement, REDUCED);

/**
 * **Wax settle** — confirmation.
 *
 * §5.3a places this on add-to-cart and proof-approved, and gives the reason:
 * motion is most valuable where the customer is anxious about whether something
 * worked. `ease-settle` overshoots very slightly and comes back — the physical
 * read of something coming to rest, which is why it belongs on a confirmation
 * and nowhere else. Used everywhere it would stop meaning "it worked".
 */
export const waxSettle: string = cx(PROPERTY.both, duration.standard, easing.settle, REDUCED);

/**
 * **Wick catch** — the hero's flame catching, once per session.
 *
 * ⚠ **This one carries a constraint the other two do not.**
 *
 * `motionBudget.allowedOnLcpElement` is `false`, and the homepage hero is the
 * likeliest LCP element on the site (§29.1 measures it). Those two facts are in
 * tension only if the motion is applied to the hero image itself.
 *
 * It must not be. The lit state is a SECOND layer above the hero, cross-faded in
 * once the hero has painted. The LCP element is then a static image that renders
 * and is measured normally, and the flame arrives over the top of it. Applying
 * this class to the hero image directly would animate the very element §29.1
 * scores, and no comment in a component will prevent that later — which is why
 * it is stated here, at the definition, rather than at each call site.
 *
 * "Once per session" is state, not CSS, so it is the caller's to hold. This
 * supplies the 800ms opacity cross-fade and nothing else.
 */
export const wickCatch: string = cx(PROPERTY.opacity, duration.wickCatch, easing.entrance, REDUCED);

/* ========================================================================== *
 * UNNAMED PRIMITIVES
 *
 * §5.3a names three motions; a site needs more transitions than three. These are
 * the neutral ones — deliberately not given evocative names, so that "wax
 * settle" keeps meaning one specific thing rather than becoming the label for
 * every transition that happens to ease.
 * ========================================================================== */

/** A plain opacity cross-fade. The hover swap on a product card's lifestyle shot. */
export const fade: string = cx(PROPERTY.opacity, duration.standard, easing.movement, REDUCED);

/** Small state changes — a focus ring, a border, a hover tint on a control. */
export const stateChange: string = cx(PROPERTY.both, duration.micro, easing.movement, REDUCED);

/** Panels and drawers arriving: the cart drawer, a sheet, an expanding section. */
export const panel: string = cx(PROPERTY.both, duration.panel, easing.entrance, REDUCED);

/* ========================================================================== *
 * THE VOCABULARY AS DATA
 * ========================================================================== */

/**
 * Every motion this package defines, by name.
 *
 * Exported as one object so `motion.test.ts` can assert the §5.3a rules across
 * all of them at once — that each resolves its duration through a `--tmm-*`
 * token, that none animates a layout-forcing property, and that every one
 * carries its reduced-motion escape. A vocabulary that is only a list of
 * exported constants can be added to without being checked.
 */
export const motion = {
  warmGlow,
  waxSettle,
  wickCatch,
  fade,
  stateChange,
  panel,
} as const;

export type MotionName = keyof typeof motion;

/**
 * §5.3a's budget, re-exported so a consumer reads the number rather than
 * remembering it — the same reason `tokens.ts` encodes it as data instead of
 * prose. CI's bundle-size gate asserts against `maxJsKb`.
 */
export { motionBudget };
