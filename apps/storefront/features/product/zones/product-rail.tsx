import Image from 'next/image';
import { ProductCard } from '@tmm/ui/product-card';

import type { Currency } from '@tmm/ui/money';
import type { ProductImage, ProductSummary } from '@/lib/catalogue/product-view.ts';

import type { ZoneId } from '../zone-order.ts';
import { ZoneSection } from './zone-section.tsx';

/**
 * The shared merchandising rail behind zones 11 and 15.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE COMPONENT, TWO ZONES, AND THE DIFFERENCE STAYS IN THE DATA
 *
 * §12.1's "Pairs well with" and "Related products" render identically and mean
 * completely different things: one is a curated cross-sell ("a merchandising
 * slot, not a random grid"), the other is a similarity list ("same scent family
 * or same occasion — not random"). Both are chosen upstream by §17.2's rules.
 *
 * Sharing the presentation is right; sharing the *selection* would not be, and
 * this component deliberately does not sort, filter or truncate. What it is
 * given is what it shows, in order — so a merchandiser's ordering survives, and
 * a bug in the rules surfaces as a visibly wrong rail rather than being tidied
 * away here.
 *
 * WHY THE IMAGE IS PASSED AS A NODE RATHER THAN A SRC
 *
 * `ProductCard` takes `ReactNode` for exactly this: the storefront renders
 * through `next/image` because §29.2's budgets assume it, while a Storybook
 * story renders a plain `<img>`. The card owns the 4:5 box (§5.6) either way, so
 * the space is reserved before the image loads and §29.1's CLS budget holds.
 *
 * `loading="lazy"` and no `priority`: these rails sit far below the fold, and a
 * rail that preloads competes with the gallery for the LCP.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ProductRailProps {
  readonly id: Extract<ZoneId, 'pairs-well-with' | 'related-products'>;
  readonly heading: string;
  readonly products: readonly ProductSummary[];
  readonly currency: Currency;
}

function railImage(image: ProductImage | undefined, sizes: string): React.ReactNode {
  if (image === undefined) {
    // §5.6's fallback rule. `ProductCard` already renders a toned box at the
    // right ratio when given nothing, so `undefined` is the correct answer here
    // rather than a placeholder graphic invented for the occasion.
    return undefined;
  }
  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes={sizes}
      loading="lazy"
      className="object-cover"
    />
  );
}

export function ProductRail({ id, heading, products, currency }: ProductRailProps) {
  if (products.length === 0) {
    /*
     * An empty rail is removed, not shown with an empty state. `EmptyState` is
     * for a place the customer navigated to and found empty; a cross-sell with
     * nothing to sell is our problem, and announcing it draws attention to a gap
     * the customer had not noticed.
     */
    return null;
  }

  const sizes = '(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 80vw';

  return (
    <ZoneSection id={id} heading={heading}>
      {/*
        A scroll-snapping row on mobile, a grid from `sm`. `overflow-x-auto` on
        a list whose items have a fixed basis is what makes a rail swipeable
        without a carousel library — and without the keyboard trap and the
        auto-advance that come with one.
      */}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {products.map((product) => {
          /*
           * Resolved once each. Calling `railImage` inside the spread condition
           * and again inside the spread body would build two distinct elements
           * and discard one — invisible in the output, and exactly the kind of
           * duplicated work that a rail of twelve tiles turns into real cost.
           *
           * The spreads themselves are required by `exactOptionalPropertyTypes`:
           * an absent prop and one set to `undefined` are different types, and
           * `ProductCard` distinguishes "no image" (render the §5.6 fallback)
           * from a prop it was never given.
           */
          const image = railImage(product.image, sizes);
          const lifestyleImage = railImage(product.lifestyleImage, sizes);

          return (
            <li key={product.slug} className="w-40 shrink-0 snap-start sm:w-auto">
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
                {...(product.variantHint === undefined
                  ? {}
                  : { variantHint: product.variantHint })}
                {...(image === undefined ? {} : { image })}
                {...(lifestyleImage === undefined ? {} : { lifestyleImage })}
              />
            </li>
          );
        })}
      </ul>
    </ZoneSection>
  );
}
