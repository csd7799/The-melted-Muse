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
 * §5.4 lists thirteen components. Button, Badge, Price display and Form field
 * are the foundation — they settle how a variant is expressed, how a state is
 * named, and how a token reaches a component — and the rest inherit those
 * answers.
 *
 * All thirteen are built: Product card · Button · Badge · Price display ·
 * Quantity stepper · Variant selector · Form field · Accordion · Modal/drawer ·
 * Toast · Rating display · Empty state · Skeleton loader.
 *
 * The full §5.4 specification, with every listed state, is transcribed in
 * `docs/architecture/component-library.md` — the states are otherwise only inside the .docx.
 */

export { Button, buttonClasses } from './button.tsx';
export type { ButtonProps, ButtonSize, ButtonVariant } from './button.tsx';

export { Badge, badgeClasses } from './badge.tsx';
export type { BadgeProps, BadgeTone } from './badge.tsx';

export { ProductCard, productCardClasses } from './product-card.tsx';
export type { ProductCardAvailability, ProductCardProps } from './product-card.tsx';

export { EmptyState, emptyStateClasses } from './empty-state.tsx';
export type { EmptyStateProps } from './empty-state.tsx';

export { VariantSelector, variantSelectorClasses } from './variant-selector.tsx';
export type {
  VariantOption,
  VariantOptionInput,
  VariantPresentation,
  VariantSelectorProps,
} from './variant-selector.tsx';

export { Accordion, accordionClasses } from './accordion.tsx';
export type { AccordionItem, AccordionProps } from './accordion.tsx';

export { Modal, modalClasses } from './modal.tsx';
export type { ModalPresentation, ModalProps } from './modal.tsx';

export { Toast, ToastProvider, toastClasses } from './toast.tsx';
export type { ToastProps, ToastTone } from './toast.tsx';

export {
  Rating,
  RatingDistribution,
  RatingEmpty,
  RATING_MAX,
  filledStars,
  ratingClasses,
  ratingLabel,
  roundRating,
} from './rating.tsx';
export type { RatingProps } from './rating.tsx';

export { Skeleton, SkeletonGroup, skeletonClasses } from './skeleton.tsx';
export type { SkeletonAspect, SkeletonGroupProps, SkeletonProps, SkeletonTextStep } from './skeleton.tsx';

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

/**
 * The §5.6 image slot.
 *
 * Not one of §5.4's thirteen — it is the shared box those thirteen and every E3
 * page put a photograph into. Exported alongside them because the PDP gallery,
 * the collection banner and the editorial hero are pages rather than components,
 * and they need the same reserved space the card already gets.
 */
export { ImageSlot, imageSlotClasses } from './image-slot.tsx';
export type { ImageSlotProps, ImageSlotRadius } from './image-slot.tsx';

/**
 * The §5.3a motion vocabulary.
 *
 * Exported like `quantity.ts` rather than like a component — it is class
 * strings, not markup, and the storefront's own pages need the same three named
 * motions the library uses. A vocabulary available only inside this package
 * would be re-invented in `apps/storefront` on the first hero.
 */
export { duration, easing, motion, motionBudget } from './motion.ts';
export type { MotionName } from './motion.ts';

export { cx } from './class-names.ts';
export type { ClassValue } from './class-names.ts';
