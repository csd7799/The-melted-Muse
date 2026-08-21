import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { formatMoney } from '@tmm/ui/money';
import { Price } from '@tmm/ui/price';

import { CheckoutForm } from '@/features/checkout/checkout-form.tsx';
import { getCart } from '@/lib/cart/actions.ts';
import { listShippingOptions } from '@/lib/cart/cart-service.ts';
import type { ShippingChoiceView } from '@/lib/cart/cart-view.ts';

/**
 * §18.2 — checkout.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * AN EMPTY CART REDIRECTS RATHER THAN RENDERING AN EMPTY CHECKOUT
 *
 * There is nothing useful on a checkout with no lines: every field asks for
 * details towards a purchase that cannot happen, and the customer finds out at
 * the submit button. `/cart` already has the right empty state and the route
 * back into the catalogue, so this sends them there.
 *
 * WHY THE SUMMARY IS RENDERED HERE AND NOT INSIDE THE FORM
 *
 * The form is a client component — it needs `useActionState` for the per-field
 * errors. The summary is pure server-rendered output from the same cart, and
 * pushing it into the client bundle would put every line's title and price into
 * the RSC payload twice for no interactivity at all (§29.2).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout · §25.2 noindex on transactional pages · roadmap E7
 */

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

/** Per-visitor state read from a cookie — see the note in `cart/page.tsx`. */
export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  const cart = await getCart();

  if (cart === undefined || cart.lines.length === 0) {
    redirect('/cart');
  }

  /*
   * Options are asked for now so the customer can see the delivery charge before
   * committing. Medusa filters them by destination, so this is often empty until
   * the address is entered — the form says so rather than showing a blank group,
   * and `placeOrderAction` re-asks once the address is set. Never guessed at: a
   * delivery price shown and then changed is worse than one shown late.
   */
  let shippingOptions: readonly ShippingChoiceView[] = [];
  try {
    shippingOptions = await listShippingOptions(cart.id);
  } catch (error) {
    // Non-fatal. The customer can still place the order; the action picks a
    // method server-side. Failing the whole page over a list that is an
    // optimisation would be trading a working checkout for a tidier one.
    console.error('[checkout] shipping options unavailable', error);
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <h1 className="font-display text-heading-lg text-text-heading">Checkout</h1>

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem] lg:items-start">
        <CheckoutForm
          {...(cart.shippingAddress === undefined ? {} : { address: cart.shippingAddress })}
          {...(cart.email === undefined ? {} : { email: cart.email })}
          shippingOptions={shippingOptions}
          {...(cart.shippingOptionId === undefined
            ? {}
            : { selectedShippingOptionId: cart.shippingOptionId })}
          currency={cart.currency}
          totalMinor={cart.totals.totalMinor}
        />

        {/*
          `lg:order-last` is not used and the summary is second in the DOM on
          purpose. On a phone the customer sees what they are buying, then fills
          the form; on desktop the grid puts it in the right-hand column. Reading
          order and visual order agree at both widths, which is what §33.1 asks
          for and what a CSS reordering would break.
        */}
        <aside
          aria-label="Order summary"
          className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-card p-4"
        >
          <h2 className="font-display text-heading-sm text-text-heading">Your order</h2>

          <ul className="flex flex-col gap-3">
            {cart.lines.map((line) => (
              <li key={line.id} className="flex justify-between gap-3 font-body text-body-sm">
                <span className="min-w-0 text-text-body">
                  <span className="block truncate">{line.productName}</span>
                  {line.variantTitle === undefined ? null : (
                    <span className="block truncate text-text-muted">{line.variantTitle}</span>
                  )}
                  <span className="text-text-muted">Qty {line.quantity}</span>
                </span>
                <span className="shrink-0 text-text-body">
                  {formatMoney(line.lineTotalMinor, cart.currency)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="flex flex-col gap-2 border-t border-border-subtle pt-3 font-body text-body-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">Subtotal</dt>
              <dd className="text-text-body">
                {formatMoney(cart.totals.subtotalMinor, cart.currency)}
              </dd>
            </div>

            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">Delivery</dt>
              <dd className="text-text-body">
                {cart.totals.shippingMinor === undefined
                  ? 'Confirmed at the next step'
                  : cart.totals.shippingMinor === 0
                    ? 'Free'
                    : formatMoney(cart.totals.shippingMinor, cart.currency)}
              </dd>
            </div>

            {cart.totals.taxMinor > 0 ? (
              <div className="flex justify-between gap-4">
                <dt className="text-text-muted">Tax</dt>
                <dd className="text-text-body">
                  {formatMoney(cart.totals.taxMinor, cart.currency)}
                </dd>
              </div>
            ) : null}
          </dl>

          <div className="flex items-baseline justify-between gap-4 border-t border-border-subtle pt-3">
            <span className="font-body text-body-md font-medium text-text-heading">Total</span>
            <Price
              amountMinor={cart.totals.totalMinor}
              currency={cart.currency}
              size="lg"
              taxNote="Inclusive of all taxes"
            />
          </div>

          <a
            href="/cart"
            className="rounded-md text-center font-body text-body-sm text-text-muted underline outline-none hover:text-text-heading focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            Edit cart
          </a>
        </aside>
      </div>
    </div>
  );
}
