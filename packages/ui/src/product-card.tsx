/**
 * The Melted Muse — Product card (§5.4)
 *
 * "Image (with hover swap to lifestyle shot), name, price, scent/variant hint,
 *  badge slot. States: default, hover, out of stock, made-to-order, on sale."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CARD OWNS THE BOX; THE APPLICATION OWNS THE IMAGE
 *
 * Both image props are `ReactNode`, not `src` strings. That is deliberate and it
 * is the only way this component can be shared. The storefront renders images
 * through `next/image` (§29.2's budgets assume it); a Storybook story or the
 * admin renders a plain `<img>`. A `src` prop would force one of those choices
 * into a package that both consume.
 *
 * What the card keeps is the part that must not vary: the **fixed 4:5 slot**
 * (§5.6). The ratio is declared on the wrapper, so the space is reserved before
 * any image loads regardless of what the caller passes — which is how §29.1's
 * CLS budget is met rather than hoped for.
 *
 * §5.6's fallback rule is enforced structurally too: `image` is optional and its
 * absence renders a toned box at the same ratio. "A product without a lifestyle
 * shot must still render correctly rather than collapsing the card" — so a
 * missing lifestyle shot disables the hover swap and changes nothing else.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * AVAILABILITY IS A PROP, NOT A BADGE THE CALLER REMEMBERS TO PASS
 *
 * §5.5: "Sale, low stock, and out of stock must each carry a label or icon as
 * well as a colour." `Badge` already makes the label mandatory. This component
 * closes the remaining gap — that a caller simply forgets the badge — by
 * deriving it from `availability`, and by deriving the sale badge from the same
 * `compareAtMinor` the price is struck through with. The two cannot disagree,
 * because they are computed from one value.
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §5.5  Never signal with colour alone
 * @see §5.6  Fixed aspect ratios and image fallbacks
 * @see §5.3a Motion — the amber glow, and transform/opacity only
 * @see §29.1 CLS budget
 * @see §33.1 One tab stop per card; visible focus
 */

import type { ReactNode } from 'react';

import { Badge } from './badge.tsx';
import { cx } from './class-names.ts';
import { Price } from './price.tsx';
import type { Currency } from './money.ts';

/**
 * Stock condition, in the customer's terms rather than the warehouse's.
 *
 * `madeToOrder` is not a degraded `outOfStock`: §21.3's personalised and bundled
 * lines are *always* made to order, and saying so is a promise about the
 * delivery date (§12.2), not an apology.
 */
export type ProductCardAvailability = 'inStock' | 'lowStock' | 'outOfStock' | 'madeToOrder';

/** The badge each availability carries. `inStock` says nothing — silence is the default state. */
const AVAILABILITY_BADGE: Readonly<Record<ProductCardAvailability, string | null>> = {
  inStock: null,
  lowStock: 'Low stock',
  outOfStock: 'Out of stock',
  madeToOrder: 'Made to order',
};

export interface ProductCardProps {
  /** Product name. Rendered as the heading and as the card's accessible name. */
  readonly name: string;
  /** The product's page. The whole card resolves to this one link. */
  readonly href: string;
  /** The current price, in paise. Must be an integer (see `money.ts`). */
  readonly amountMinor: number;
  readonly currency?: Currency;
  /**
   * The struck-through "was" price, in paise. Its presence is what makes this a
   * sale — the badge and the strikethrough are derived from it together.
   */
  readonly compareAtMinor?: number;
  /**
   * The packshot, at 4:5. Optional: §5.6 requires every slot to have a fallback,
   * and a product mid-photoshoot must still render (risk R12 — photography is
   * the most common cause of a delayed launch, so the catalogue has to survive
   * its absence).
   */
  readonly image?: ReactNode;
  /**
   * The lifestyle shot revealed on hover and on keyboard focus. Optional by the
   * same rule; without it the card simply does not swap.
   */
  readonly lifestyleImage?: ReactNode;
  /** "Sandalwood & Amber", "Size M" — §5.4's scent/variant hint. */
  readonly variantHint?: ReactNode;
  readonly availability?: ProductCardAvailability;
  /**
   * Editorial badges — Bestseller, New, Personalisable, Bundle (§21.2). The
   * availability and sale badges are NOT passed here; they are derived, so they
   * cannot be forgotten.
   */
  readonly badges?: ReactNode;
  /**
   * Heading level for the product name. A card in a grid under an `<h2>` section
   * heading wants `3`; §33.1's heading structure is a property of the page, so
   * the page decides it.
   */
  readonly headingLevel?: 2 | 3 | 4;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/**
 * The card shell.
 *
 * `group` drives the hover swap from the card rather than from the image, so
 * pointing at the price reveals the lifestyle shot too — the whole card is one
 * target, which is what it looks like.
 *
 * The focus ring is drawn on the link's stretched pseudo-element rather than on
 * the link itself: the `<a>` is only as tall as its text, so its own outline
 * would ring the product name and not the card. The pseudo-element already
 * covers the card exactly, which makes it the correct box to indicate — see the
 * link below.
 */
const SHELL = cx(
  'group relative flex flex-col gap-2',
  'rounded-md',
);

/**
 * The image slot.
 *
 * The ratio comes from the §5.6 token, never from a height. `bg-border-subtle`
 * is the fallback fill: with no image at all the box still occupies its space,
 * which is the difference between a gap in the grid and a collapsed card.
 *
 * The glow is §5.3a's named exception — "product cards gain a soft amber shadow
 * on hover rather than a grey one", called out in `elevation.glow` where the
 * third shadow level is justified against §5.3's "two levels only". Shadow is
 * not in §5.3a's transform/opacity pair, but this effect is the one that section
 * specifies by name for this component; the transition is removed rather than
 * shortened under `prefers-reduced-motion`.
 */
const IMAGE_SLOT = cx(
  'relative overflow-hidden rounded-md',
  'aspect-product-card bg-border-subtle',
  'shadow-rest group-hover:shadow-glow',
  'transition-shadow duration-[var(--tmm-duration-micro)] ease-[var(--tmm-easing-movement)]',
  'motion-reduce:transition-none',
);

/**
 * The lifestyle layer.
 *
 * Opacity only — §5.3a's allowed pair, and the one that does not force layout.
 * `group-focus-within` earns its place: a keyboard user tabbing to the card gets
 * the same reveal a pointer user gets, rather than a state that exists only for
 * mice (§33.1).
 */
const LIFESTYLE_LAYER = cx(
  'absolute inset-0',
  'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
  'transition-opacity duration-[var(--tmm-duration-standard)] ease-[var(--tmm-easing-movement)]',
  'motion-reduce:transition-none',
);

/** Compose the shell's classes. Exported so the mapping is inspectable without a DOM. */
export function productCardClasses(extra?: string): string {
  return cx(SHELL, extra);
}

export function ProductCard({
  name,
  href,
  amountMinor,
  currency = 'INR',
  compareAtMinor,
  image,
  lifestyleImage,
  variantHint,
  availability = 'inStock',
  badges,
  headingLevel = 3,
  class: extraClass,
}: ProductCardProps) {
  const Heading = `h${headingLevel}` as const;

  /**
   * A sale exists only when the compare-at price is genuinely higher. Passing an
   * equal value to manufacture a saving is what §6.1 forbids — "no manufactured
   * urgency, no fake scarcity" — so the comparison, not the caller, decides.
   * This is the same test `Price` applies to the strikethrough.
   */
  const onSale = compareAtMinor !== undefined && compareAtMinor > amountMinor;
  const availabilityLabel = AVAILABILITY_BADGE[availability];

  return (
    <article className={productCardClasses(extraClass)}>
      <div className={IMAGE_SLOT}>
        {image}
        {/*
          Rendered only when there is something to reveal. An empty layer over an
          empty slot would fade nothing into nothing on every hover.
        */}
        {lifestyleImage ? (
          <div className={LIFESTYLE_LAYER} aria-hidden="true">
            {lifestyleImage}
          </div>
        ) : null}
      </div>

      {/*
        Badges precede the name in the DOM because that is their reading order:
        "Out of stock — Amber & Oud". Derived badges come first so the stock
        condition is heard before the editorial ones.
      */}
      {availabilityLabel || onSale || badges ? (
        <div className="flex flex-wrap items-center gap-2">
          {availabilityLabel ? <Badge tone={availability}>{availabilityLabel}</Badge> : null}
          {onSale ? <Badge tone="sale">Sale</Badge> : null}
          {badges}
        </div>
      ) : null}

      <Heading className="font-display text-heading-sm text-text-heading">
        {/*
          The stretched link: one tab stop, real link semantics, and the entire
          card as the target. A `<div onClick>` wrapper would give a mouse user
          the same thing and a keyboard user nothing — and §33.1 is not satisfied
          by a large clickable area that cannot be reached with a keyboard.

          `focus-visible:outline-none` moves the indicator, it does not remove
          it: the ring is drawn on the ::after box, which spans the whole card.
          `amber-deep` and not `amber` — plain amber measures 2.93:1 against the
          page, below the 3:1 non-text floor, so it is illegal for a focus ring
          just as it is for a border (§5.5).
        */}
        <a
          href={href}
          className={cx(
            'after:absolute after:inset-0 after:rounded-md',
            'focus-visible:outline-none',
            'focus-visible:after:ring-2 focus-visible:after:ring-brand-amber-deep',
          )}
        >
          {name}
        </a>
      </Heading>

      {variantHint ? (
        <span className="font-body text-body-sm text-text-muted">{variantHint}</span>
      ) : null}

      {/* Spread rather than pass `undefined`: under `exactOptionalPropertyTypes`
          an absent prop and one set to `undefined` are different types, and a
          product with no compare-at price has no such prop rather than an
          undefined one. */}
      <Price
        amountMinor={amountMinor}
        currency={currency}
        {...(compareAtMinor === undefined ? {} : { compareAtMinor })}
      />
    </article>
  );
}
