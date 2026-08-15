import Image from 'next/image';

import { Badge } from '@tmm/ui/badge';
import type { Currency } from '@tmm/ui/money';
import { ProductCard } from '@tmm/ui/product-card';

import type { ProductImage, ProductSummary } from '@/lib/catalogue/product-view.ts';

/**
 * The grid every listing page renders (§9.2, §11.3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A SERVER COMPONENT, AND THE ORDER IS NOT ITS BUSINESS
 *
 * §11.3's merchandising rules — "never sort a category by nothing", "put a hero
 * product first", "mix price points visibly" — are decisions about *which
 * products, in which order*. Every one of them is made upstream, by
 * `defaultCollectionSort` in `@tmm/catalogue` and by the merchandiser. This
 * component does not sort, filter or truncate what it is handed, for the same
 * reason `ProductRail` does not: a rule applied in two places has two
 * behaviours, and the second one is invisible.
 *
 * It ships no JavaScript. Every filter and every page link elsewhere on the page
 * is an anchor, so the grid never needs to re-render in the browser, and §29.2's
 * 150 KB category budget stays spent on the shell rather than on a client-side
 * list.
 *
 * THE FIRST FOUR IMAGES ARE EAGER, THE REST ARE LAZY
 *
 * On a listing page the LCP element is a product photograph in the first row —
 * unlike the PDP, where it is the gallery. Lazy-loading the whole grid delays
 * the LCP by a round trip; eager-loading forty tiles competes with it. Four is
 * one row at every width the grid uses, so the eager set is exactly what is
 * above the fold on the widest layout and no more.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §11.3 Merchandising rules within a page
 * @see §5.6  Fixed aspect-ratio image slots
 * @see §29.1 CLS budget
 */

export interface ProductGridProps {
  readonly products: readonly ProductSummary[];
  readonly currency: Currency;
  /**
   * The accessible name for the list. "Products in Candles", not "Products" —
   * a listing page can carry more than one product list (a cross-sell rail below
   * the grid), and two unlabelled lists are two anonymous regions.
   */
  readonly label: string;
}

/** How many tiles load eagerly. One row at the widest grid width. */
const EAGER_TILES = 4;

const SIZES = '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw';

function tileImage(image: ProductImage | undefined, eager: boolean): React.ReactNode {
  if (image === undefined) {
    // §5.6's fallback. `ProductCard` renders a toned box at the right ratio when
    // given nothing, which reserves the space and keeps CLS at zero — so
    // `undefined` is the answer, not a placeholder graphic invented here.
    return undefined;
  }
  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes={SIZES}
      className="object-cover"
      {...(eager ? { priority: true } : { loading: 'lazy' as const })}
    />
  );
}

export function ProductGrid({ products, currency, label }: ProductGridProps) {
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4"
    >
      {products.map((product, index) => {
        /*
         * Resolved once each — building the element inside the spread condition
         * and again inside the spread body creates two and discards one, which
         * on a grid of twenty-four is real work done for nothing.
         */
        const image = tileImage(product.image, index < EAGER_TILES);
        const lifestyleImage = tileImage(product.lifestyleImage, false);

        return (
          <li key={product.slug}>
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
                ? {
                    /*
                     * §11.3: "show the personalisable badge on the card. It is
                     * the differentiator; it should be visible before the click."
                     * Rendered only when the flag is true — `undefined` means the
                     * payload did not say, and a badge reading "not
                     * personalisable" is not a thing anyone wants to see.
                     */
                    badges: <Badge tone="personalisable">Personalisable</Badge>,
                  }
                : {})}
            />
          </li>
        );
      })}
    </ul>
  );
}
