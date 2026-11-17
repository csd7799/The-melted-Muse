import Image from 'next/image';

import { Badge } from '@tmm/ui/badge';
import type { Currency } from '@tmm/ui/money';
import { ProductCard } from '@tmm/ui/product-card';

import type { ProductImage, ProductSummary } from '@/lib/catalogue/product-view.ts';

import { HomeSection } from './home-section.tsx';

/**
 * Sections 3/4 (Bestsellers) and 8/9 (Featured collection) — §10.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A HORIZONTALLY SCROLLABLE RAIL, WHICH §10.2 IS CAREFUL TO DISTINGUISH FROM A
 * CAROUSEL
 *
 * §10.2: "no carousels for primary content. Carousel slides beyond the first are
 * seen by a small minority of visitors. Use a static hero and a **horizontally
 * scrollable product rail** instead — those are different things."
 *
 * The difference is who moves it. A carousel advances itself, hides its
 * remaining content behind a timer, traps a keyboard, and is a client component.
 * A rail is an overflowing list: the customer swipes it, every item is in the
 * DOM and in the tab order from the first render, and it costs no JavaScript.
 * `snap-x` is the entire implementation.
 *
 * BESTSELLERS IS REAL SALES DATA, WHICH IS WHY THIS COMPONENT DOES NOT SORT
 *
 * §10.1: "real sales data, not a hand-picked list that goes stale." The order
 * comes from `rankBestsellers` in `@tmm/catalogue`, applied server-side, with
 * §11.2a's rule that the hero collection "occupies the first slot in Bestsellers
 * regardless of that week's data" already applied. Re-sorting here would
 * silently undo a merchandising instruction.
 *
 * AN EMPTY RAIL REMOVES ITSELF
 *
 * The same rule `ProductRail` follows on the PDP. A homepage section headed
 * "Bestsellers" with nothing under it advertises a gap the visitor had not
 * noticed, and §10.2's rule that a section must do emotional or commercial work
 * is not satisfied by one doing neither.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ProductRailSectionProps {
  readonly id: string;
  readonly heading: string;
  readonly standfirst?: string;
  readonly action?: { readonly label: string; readonly href: string };
  readonly products: readonly ProductSummary[];
  readonly currency: Currency;
}

const SIZES = '(min-width: 1024px) 25vw, (min-width: 640px) 40vw, 60vw';

function railImage(image: ProductImage | undefined): React.ReactNode {
  if (image === undefined) return undefined;
  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes={SIZES}
      loading="lazy"
      className="object-cover"
    />
  );
}

export function ProductRailSection({
  id,
  heading,
  standfirst,
  action,
  products,
  currency,
}: ProductRailSectionProps) {
  if (products.length === 0) return null;

  return (
    <HomeSection
      id={id}
      heading={heading}
      {...(standfirst === undefined ? {} : { standfirst })}
      {...(action === undefined ? {} : { action })}
    >
      {/* Visual Category Discovery Cards */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <a
          href="/shop"
          className="group flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-card p-4 text-center transition-colors hover:border-brand-amber-deep"
        >
          <span className="mb-1 text-2xl transition-transform group-hover:scale-110" aria-hidden="true">
            🪔
          </span>
          <span className="font-display text-body-md font-semibold text-text-heading">
            Festive & Novelty
          </span>
          <span className="font-body text-body-xs text-text-muted">From ₹49</span>
        </a>
        <a
          href="/shop"
          className="group flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-card p-4 text-center transition-colors hover:border-brand-amber-deep"
        >
          <span className="mb-1 text-2xl transition-transform group-hover:scale-110" aria-hidden="true">
            🫧
          </span>
          <span className="font-display text-body-md font-semibold text-text-heading">
            Aesthetic Sculptural
          </span>
          <span className="font-body text-body-xs text-text-muted">Bubble & forms</span>
        </a>
        <a
          href="/shop"
          className="group flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-card p-4 text-center transition-colors hover:border-brand-amber-deep"
        >
          <span className="mb-1 text-2xl transition-transform group-hover:scale-110" aria-hidden="true">
            🕯️
          </span>
          <span className="font-display text-body-md font-semibold text-text-heading">
            Scented Jars
          </span>
          <span className="font-body text-body-xs text-text-muted">Soy aromatherapy</span>
        </a>
        <a
          href="/personalisation"
          className="group flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-card p-4 text-center transition-colors hover:border-brand-amber-deep"
        >
          <span className="mb-1 text-2xl transition-transform group-hover:scale-110" aria-hidden="true">
            🎁
          </span>
          <span className="font-display text-body-md font-semibold text-text-heading">
            Personalised Gifts
          </span>
          <span className="font-body text-body-xs text-text-muted">Custom name & proof</span>
        </a>
      </div>

      <ul className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {products.map((product) => {
          /*
           * Resolved once each. Building the element inside the spread condition
           * and again inside the spread body creates two and discards one.
           */
          const image = railImage(product.image);
          const lifestyleImage = railImage(product.lifestyleImage);

          return (
            <li key={product.slug} className="w-44 shrink-0 snap-start sm:w-auto">
              <ProductCard
                name={product.name}
                href={product.href}
                amountMinor={product.amountMinor}
                currency={currency}
                availability={product.availability}
                headingLevel={3}
                {...(product.compareAtMinor === undefined
                  ? {}
                  : { compareAtMinor: product.compareAtMinor })}
                {...(product.variantHint === undefined ? {} : { variantHint: product.variantHint })}
                {...(image === undefined ? {} : { image })}
                {...(lifestyleImage === undefined ? {} : { lifestyleImage })}
                {...(product.personalisable === true
                  ? { badges: <Badge tone="personalisable">Personalisable</Badge> }
                  : {})}
              />
            </li>
          );
        })}
      </ul>
    </HomeSection>
  );
}
