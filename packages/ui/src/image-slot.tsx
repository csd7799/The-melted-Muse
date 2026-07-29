/**
 * The Melted Muse — the §5.6 image slot
 *
 * §5.6: "Every image slot in every component has a fixed aspect ratio and a
 * defined role, so that swapping a photograph never changes a layout."
 *
 * Five ratios are specified and `tokens.ts` holds all five. Only one of them has
 * had a home — the 4:5 box inside `product-card.tsx` — so the PDP gallery, the
 * collection banner and the editorial hero each arrive in E3 with their ratio
 * chosen at the point of use. That is how §29.1's CLS budget goes, not in one
 * visible mistake but in four components that each reserved their space slightly
 * differently and none of which looks wrong on its own.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SLOT OWNS THE BOX; THE APPLICATION OWNS THE IMAGE
 *
 * The contract `product-card.tsx` already proved, restated here because this
 * component exists to spread it. The image arrives as `children`, never as a
 * `src` string: the storefront renders through `next/image` (§29.2's budgets
 * assume it), a Storybook story and the admin render a plain `<img>`. A `src`
 * prop would force one of those choices into a package all three consume.
 *
 * What the slot keeps is the part that must not vary — the ratio, the reserved
 * space, and the fallback. The space is reserved by the wrapper before anything
 * loads, so it holds whether the image is fast, slow, or never comes.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE FALLBACK IS STRUCTURAL, NOT DECORATIVE
 *
 * §5.6: "A product without a lifestyle shot must still render correctly rather
 * than collapsing the card." `children` is therefore optional, and its absence
 * renders the toned box at the same ratio rather than nothing. This matters more
 * than it sounds: risk R12 names photography as the most common cause of a
 * delayed launch, so the catalogue has to survive photographs that are not ready
 * yet — and it must survive them without the grid reflowing when they arrive.
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.6  Imagery direction — fixed aspect ratios and fallbacks
 * @see §29.1 CLS budget under 0.1
 * @see §29.2 Why the image element belongs to the application
 */

import type { ReactNode } from 'react';

import type { AspectRatioToken } from '@tmm/design-tokens';

import { cx } from './class-names.ts';

/**
 * The five §5.6 ratios, as Tailwind utilities.
 *
 * Written longhand rather than derived from the `aspectRatio` token object, for
 * the reason `motion.ts` gives at length: Tailwind finds classes by scanning
 * source text, so a class name built at runtime generates no CSS and fails
 * silently — the element simply has no ratio, which is precisely the layout
 * shift this component exists to prevent.
 *
 * `satisfies Record<AspectRatioToken, string>` is what keeps the longhand
 * honest: add a ratio to §5.6 and this file stops compiling until it is spelled
 * out here.
 */
const RATIO = {
  productCard: 'aspect-product-card',
  galleryPrimary: 'aspect-gallery-primary',
  gallerySecondary: 'aspect-gallery-secondary',
  collectionBanner: 'aspect-collection-banner',
  editorialHero: 'aspect-editorial-hero',
} as const satisfies Record<AspectRatioToken, string>;

/**
 * Corner radius.
 *
 * `lg` is the default because that is what the token says it is for — `radius.lg`
 * is documented in `tokens.ts` as "images, modals, hero panels". The card's own
 * image slot uses `md`, and correctly: it sits inside a `rounded-md` card, where
 * a larger radius on the inner box would read as a mistake. Both are right in
 * their place, which is why this is a prop and not a constant.
 */
const RADIUS = {
  none: '',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
} as const;

export type ImageSlotRadius = keyof typeof RADIUS;

export interface ImageSlotProps {
  /**
   * Which §5.6 slot this is. Not a ratio string — naming the role rather than
   * the number is what stops a gallery secondary from drifting to 4:5 because
   * someone thought it looked better on the day.
   */
  readonly ratio: AspectRatioToken;
  /**
   * The image. `next/image`, a plain `<img>`, a `<picture>` — the slot does not
   * care, and deliberately cannot.
   *
   * Optional: §5.6 requires every slot to have a fallback, and a missing
   * photograph must not collapse the layout.
   */
  readonly children?: ReactNode;
  /**
   * What to show in place of a missing image. Omitted, the slot renders a toned
   * box — which is the right answer for a catalogue grid, where a label on every
   * un-photographed product would be noise. A single hero with nothing in it is
   * the case that wants something here.
   */
  readonly fallback?: ReactNode;
  /** Corner radius. Defaults to `lg`, per `radius.lg`'s stated role. */
  readonly radius?: ImageSlotRadius;
  /**
   * A layer above the image, inside the same box — a gradient scrim, a badge, a
   * lifestyle shot revealed on hover. Kept as its own prop rather than left to
   * `children` so that "the image" stays exactly one thing and the fallback
   * question has a single answer.
   */
  readonly overlay?: ReactNode;
  /** Escape hatch for layout only — never for colour or ratio (§5.1, §5.6). */
  readonly class?: string;
}

/**
 * Compose the slot's classes. Exported so the ratio mapping is inspectable in a
 * test without a DOM — the same reason every other component here exports one.
 *
 * `bg-border-subtle` is the fallback fill and it is applied always, not only
 * when the image is missing: a transparent PNG, a slow network and a failed
 * request all land on it, and a box that is toned underneath looks deliberate in
 * every one of those cases.
 */
export function imageSlotClasses(
  ratio: AspectRatioToken,
  radius: ImageSlotRadius = 'lg',
  extra?: string,
): string {
  return cx('relative overflow-hidden bg-border-subtle', RATIO[ratio], RADIUS[radius], extra);
}

/**
 * The image itself is stretched to fill the box and cropped to it.
 *
 * This is the half of §5.6 that a fixed ratio alone does not deliver. Without
 * it, a 3:2 photograph dropped into a 4:5 slot either overflows or letterboxes,
 * and the promise that "swapping a photograph never changes a layout" holds for
 * the box while visibly failing for its contents.
 *
 * Applied to the child rather than required of the caller, because the caller is
 * `next/image` in one app and `<img>` in another, and a rule that every consumer
 * must remember is a rule that some consumer will not.
 */
const FILL = '[&>*]:h-full [&>*]:w-full [&>*]:object-cover';

export function ImageSlot({
  ratio,
  children,
  fallback,
  radius = 'lg',
  overlay,
  class: extraClass,
}: ImageSlotProps) {
  return (
    <div className={cx(imageSlotClasses(ratio, radius, extraClass), FILL)}>
      {children ?? fallback}
      {/*
        The overlay sits outside the fill rule above, because it is not an image
        and must not be stretched and cropped like one. `inset-0` gives it the
        whole box; what it does with that is its own business.
      */}
      {overlay ? <div className="absolute inset-0">{overlay}</div> : null}
    </div>
  );
}
