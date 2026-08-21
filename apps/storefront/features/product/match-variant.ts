/*
 * A relative import, not the `@/` alias, and for the reason `primary-nav.ts`
 * states: `@/*` is a tsconfig path that Next resolves through its bundler and
 * `node --test` does not. Every file covered by a test in this app must import
 * relatively.
 */
import type { ProductVariantRef } from '../../lib/catalogue/product-view.ts';

/**
 * Turn what the customer selected into the variant the cart can buy.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A `.ts` FILE AND NOT PART OF `zones/add-to-cart.tsx`
 *
 * It is the join the entire cart rests on. §12.1's Variants zone deals in option
 * *values* — "350 g", "Amber glass" — because that is what a person picks;
 * Medusa's cart deals in variant ids. Everything between the two is this
 * function.
 *
 * Living in a `.tsx` component would put it outside the test suite: the root
 * package.json's test glob is deliberately `.ts` only, because "component `.tsx`
 * needs a DOM and belongs in the Playwright and axe jobs instead". A pure
 * function that decides which product a customer is charged for should not be
 * covered only by a browser test.
 *
 * THE FAILURE THIS EXISTS TO PREVENT
 *
 * Every group must match. A partial match — "the first variant that is 350 g",
 * ignoring the jar — adds an amber jar to the cart when the customer chose
 * clear. It is invisible in manual testing, because the first variant is usually
 * the right one, and it is a wrong physical object in a gift box.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function matchVariant(
  variants: readonly ProductVariantRef[],
  values: Readonly<Record<string, string>>,
): ProductVariantRef | undefined {
  const groupIds = Object.keys(values);

  return variants.find((variant) =>
    groupIds.every((groupId) => variant.optionValues[groupId] === values[groupId]),
  );
}
