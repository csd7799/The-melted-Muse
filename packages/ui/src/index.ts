/**
 * The Melted Muse — component library (§5.4, roadmap E1)
 *
 * The public surface. Everything a consumer may import appears here; anything
 * absent is internal and may change without notice.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RULE THIS PACKAGE HOLDS TO
 *
 * No colour, size, radius, shadow or duration is authored in this package. Every
 * one is a Tailwind utility resolving to a `--tmm-*` custom property generated
 * from `@tmm/design-tokens`, or a `var()` reference to one. §5.1's "no raw hex
 * anywhere" therefore holds by construction rather than by review, and a
 * rebrand touches `tokens.ts` and nothing here.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * §5.4 lists thirteen components. Four are the foundation — they settle how a
 * variant is expressed, how a state is named, and how a token reaches a
 * component — and the remaining nine inherit those answers.
 *
 * Built:      Button, Badge, Price display, Form field — the four that settle
 *             the conventions the rest inherit.
 * Next:       Product card, quantity stepper, variant selector, accordion,
 *             modal/drawer, toast, rating display, empty state, skeleton loader
 */

export { Button, buttonClasses } from './button.tsx';
export type { ButtonProps, ButtonSize, ButtonVariant } from './button.tsx';

export { Badge, badgeClasses } from './badge.tsx';
export type { BadgeProps, BadgeTone } from './badge.tsx';

export { QuantityStepper, quantityStepperClasses } from './quantity-stepper.tsx';
export type { QuantityStepperProps } from './quantity-stepper.tsx';

/**
 * The quantity rules are exported independently of the component: the cart, the
 * checkout and the server all have to respect the same stock and per-order
 * limits, and a rule that only exists inside a React component is a rule the
 * server cannot apply (§27.2 — validate again on the server).
 */
export {
  atMaximum,
  atMinimum,
  clampQuantity,
  DEFAULT_MINIMUM,
  effectiveMaximum,
} from './quantity.ts';
export type { QuantityLimits, QuantityRefusal, QuantityResult } from './quantity.ts';

export { Price } from './price.tsx';
export type { PriceProps } from './price.tsx';

export { assertMinorUnits, formatMoney } from './money.ts';
export type { Currency } from './money.ts';

export { Field } from './field.tsx';
export type { FieldProps } from './field.tsx';

export { cx } from './class-names.ts';
export type { ClassValue } from './class-names.ts';
