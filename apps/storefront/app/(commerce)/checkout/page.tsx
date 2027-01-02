import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';

import { CheckoutForm } from '@/features/checkout/checkout-form.tsx';
import { OrderSummary } from '@/features/checkout/order-summary.tsx';
import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';
import { getCart } from '@/lib/commerce/get-cart.ts';
import { shopPath } from '@/lib/url/routes.ts';

/**
 * `/checkout` — §18.2.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "ONE PAGE, CLEAR STEPS ... CONTACT → DELIVERY → PAYMENT ON A SINGLE
 * SCROLLABLE PAGE WITH VISIBLE PROGRESS. FEWER PAGE LOADS, FEWER DROP-OFFS."
 *
 * The three steps are three `<fieldset>` elements in one `<form>`, not three
 * routes and not three panels with a wizard between them. A wizard adds state to
 * preserve, a back button to get wrong, and — on the highest-value screen in the
 * site — three chances to lose a customer to a network blip.
 *
 * "Visible progress" is therefore numbered headings the customer scrolls past,
 * rather than a progress bar tracking something that never navigates.
 *
 * GUEST CHECKOUT IS THE ONLY PATH HERE, WHICH IS §18.2's FIRST ROW
 *
 * "Mandatory. Account creation offered **after** purchase, pre-filled — never as
 * a barrier before it." So there is no login prompt on this page, no "checkout
 * as guest" secondary button, and no password field. The offer to create an
 * account belongs on the confirmation page, where the address is already typed.
 *
 * THE ORDER SUMMARY IS ALWAYS VISIBLE, WHICH IS A LAYOUT REQUIREMENT
 *
 * §18.2: "always visible, including personalisation charges itemised, taxes, and
 * shipping. **No surprises at the final step.**" Sticky beside the form on
 * desktop; above it on mobile, where "always visible" cannot be literal and the
 * next best thing is "read before you start".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout
 * @see §25.1 robots.txt blocks this page
 */

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  const cart = await getCart();

  /*
   * An empty cart at checkout is not an error state — it is a customer who
   * finished, or came back to a stale tab. The remedy is the shop, not a
   * refresh.
   */
  if (cart === undefined || cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="sr-only">Checkout</h1>
        <EmptyState
          title="There is nothing to check out"
          description="Your cart is empty. Anything you add is held for you across devices, so you can start on a phone and finish on a laptop."
          headingLevel={2}
          action={
            <a href={shopPath()}>
              <Button variant="primary">Browse the shop</Button>
            </a>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">Checkout</h1>

      <div className="mt-8 lg:grid lg:grid-cols-[1fr_22rem] lg:items-start lg:gap-10">
        {/*
          The summary is first in the DOM so a screen-reader user meets the
          amount before the fields that commit them to it, and `lg:order-last`
          moves it to the right column visually. §33.1's "meaningful sequence"
          and §18.2's "always visible" pull in the same direction here.
        */}
        <aside className="lg:sticky lg:top-6 lg:order-last">
          <OrderSummary cart={cart} />
        </aside>

        <div className="mt-8 lg:mt-0 lg:min-w-0">
          <CheckoutForm cart={cart} staticMode={staticCatalogueEnabled()} />
        </div>
      </div>
    </div>
  );
}
