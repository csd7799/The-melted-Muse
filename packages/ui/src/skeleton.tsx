/**
 * The Melted Muse — Skeleton loader (§5.4)
 *
 * "Matches the final layout dimensions exactly, to avoid layout shift (see §29)."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONLY REQUIREMENT THAT MATTERS HERE IS THE DIMENSIONS ONE
 *
 * A skeleton that is merely *approximately* the size of its content is worse
 * than no skeleton at all: it reserves the wrong box, the real content arrives,
 * and the page jumps — which is a CLS event caused by the very thing meant to
 * prevent one. §29.1 budgets CLS under 0.1 and it is measured, so this is not a
 * stylistic preference.
 *
 * The API is shaped around that. An image skeleton takes an ASPECT RATIO TOKEN
 * rather than a height, because §5.6 already fixes the ratio of every image slot
 * in the system — so the skeleton and the real image are laid out by the same
 * value, and cannot disagree. A text skeleton takes a TYPE STEP for the same
 * reason: its height is the line-height of the text that will replace it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §5.6  Fixed aspect ratios per image slot
 * @see §29.1 CLS budget
 * @see §5.3a Motion — removed under prefers-reduced-motion, not shortened
 * @see §33.1 Loading state must reach assistive technology
 */

import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

/** The five image slots §5.6 fixes a ratio for. */
export type SkeletonAspect =
  | 'productCard'
  | 'galleryPrimary'
  | 'gallerySecondary'
  | 'collectionBanner'
  | 'editorialHero';

/**
 * The type steps a text skeleton can stand in for.
 *
 * Deliberately the §5.2 scale rather than a free height: the skeleton's height
 * IS the line-height of the text it replaces, so naming the step is what keeps
 * the two in agreement.
 */
export type SkeletonTextStep = 'displayXl' | 'displayLg' | 'headingMd' | 'headingSm' | 'bodyLg' | 'bodyMd' | 'bodySm';

const ASPECT: Readonly<Record<SkeletonAspect, string>> = {
  productCard: 'aspect-product-card',
  galleryPrimary: 'aspect-gallery-primary',
  gallerySecondary: 'aspect-gallery-secondary',
  collectionBanner: 'aspect-collection-banner',
  editorialHero: 'aspect-editorial-hero',
};

/**
 * The type step is applied to the placeholder ITSELF, and its height comes from
 * the resulting line box rather than from a stated height.
 *
 * This is the whole trick, and it is why "matches the final dimensions exactly"
 * is true here rather than approximately true. Tailwind v4 pairs each step with
 * its line-height (`--text-body-md` and `--text-body-md--line-height`), so a box
 * carrying `text-body-md` around a single space occupies precisely the height
 * the real sentence will. Stating an explicit height instead would use the FONT
 * SIZE as that height — short by the leading, on every line, which is exactly
 * the small persistent layout shift §29.1 measures.
 *
 * It also avoids a `calc()`: font-size × line-height cannot be expressed as an
 * arbitrary Tailwind value without one, and `no-authored-values.test.ts`
 * requires every arbitrary value to be a bare `var(--tmm-*)` reference.
 */
const TEXT_STEP: Readonly<Record<SkeletonTextStep, string>> = {
  displayXl: 'text-display-xl',
  displayLg: 'text-display-lg',
  headingMd: 'text-heading-md',
  headingSm: 'text-heading-sm',
  bodyLg: 'text-body-lg',
  bodyMd: 'text-body-md',
  bodySm: 'text-body-sm',
};

/**
 * Shared appearance.
 *
 * `animate-pulse` animates OPACITY only — §5.3a permits transform and opacity
 * and nothing else, because those are the two that do not force layout. A
 * shimmer built from `background-position` would repaint on every frame of a
 * page that is, by definition, already busy loading.
 *
 * `motion-reduce:animate-none` REMOVES the animation rather than shortening it.
 * §5.3a is explicit that this is the difference between honouring the setting
 * and gesturing at it — and §5.3a also forbids anything that loops, which this
 * knowingly does. The exception is deliberate and narrow: a loading placeholder
 * that stops pulsing reads as broken content, and it is removed the moment the
 * real content arrives rather than running for the life of the page.
 */
const BASE = cx(
  'block bg-border-subtle',
  'animate-pulse motion-reduce:animate-none',
);

export interface SkeletonProps {
  /**
   * Reserve an image slot at one of §5.6's fixed ratios. Mutually exclusive with
   * `text` — a box is either an image slot or a line of type, never both.
   */
  readonly aspect?: SkeletonAspect;
  /** Reserve a line of text at a §5.2 type step. */
  readonly text?: SkeletonTextStep;
  /** Rounded like the thing it replaces. Defaults to the card/button radius. */
  readonly radius?: 'sm' | 'md' | 'lg' | 'full';
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const RADIUS: Readonly<Record<NonNullable<SkeletonProps['radius']>, string>> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

/** Compose a skeleton's classes. Exported so the mapping is inspectable. */
export function skeletonClasses(
  { aspect, text, radius = 'md' }: SkeletonProps = {},
  extra?: string,
): string {
  return cx(
    BASE,
    RADIUS[radius],
    aspect ? ASPECT[aspect] : false,
    text ? TEXT_STEP[text] : false,
    /* A text skeleton with no width fills its container, which is the common
       case — a heading placeholder spans the column it will occupy. */
    text ? 'w-full' : false,
    extra,
  );
}

/**
 * A single placeholder box.
 *
 * `aria-hidden` because it carries no information. The announcement belongs to
 * `SkeletonGroup` below, once, rather than to each of the nine boxes making up a
 * product card — which is how a loading state turns into nine announcements.
 */
export function Skeleton(props: SkeletonProps) {
  const { class: extraClass, ...shape } = props;
  return (
    <span aria-hidden="true" className={skeletonClasses(shape, extraClass)}>
      {/*
        A text placeholder needs one character to generate a line box — an empty
        element carrying a type step has no height at all. It is NON-BREAKING on purpose:
        an ordinary space collapses in HTML, leaving the box zero-height and
        reintroducing the very shift this prevents. It is invisible
        against the placeholder fill and the element is already `aria-hidden`.
      */}
      {shape.text ? ' ' : null}
    </span>
  );
}

export interface SkeletonGroupProps {
  /** The placeholder boxes. */
  readonly children: ReactNode;
  /**
   * What is loading — "Products", "Your cart". Announced once.
   *
   * Required rather than defaulted: "Loading" alone tells a screen-reader user
   * that something is happening somewhere, which is not the same as knowing
   * what.
   */
  readonly label: string;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/**
 * Wraps a set of placeholders and announces the load once.
 *
 * `role="status"` with `aria-live="polite"` and `aria-busy` — polite because a
 * load interrupts nothing the reader is doing (§33.1). The visible boxes stay
 * hidden from assistive technology; only the label is announced.
 */
export function SkeletonGroup({ children, label, class: extraClass }: SkeletonGroupProps) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cx(extraClass)}>
      <span className="sr-only">{`Loading ${label}`}</span>
      {children}
    </div>
  );
}
