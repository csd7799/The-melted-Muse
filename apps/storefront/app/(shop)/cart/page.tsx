import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';
import { formatMoney } from '@tmm/ui/money';
import { Price } from '@tmm/ui/price';

import { CartLineControls } from '@/features/cart/cart-line-controls.tsx';
import { getCart } from '@/lib/cart/actions.ts';
import type { CartView } from '@/lib/cart/cart-view.ts';
import { isValidSlug, productPath } from '@/lib/url/routes.ts';

/**
 * §18.1 — the cart.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A SERVER COMPONENT THAT READS THE CART, NOT A CLIENT PAGE THAT SYNCS ONE
 *
 * The page reads the cart on the server and renders it. Every mutation is a
 * server action which calls `revalidatePath`, so the next render is the truth —
 * there is no client-side copy of the cart to drift from it, and no moment where
 * the totals shown and the totals charged can differ.
 *
 * The interactive parts are two small client components (`CartLineControls`),
 * one per line. That is the §29.2 shape as well as the correctness one: the
 * JavaScript on this page is a select and a button, not a cart.
 *
 * WHAT §18.1 ASKS FOR THAT IS NOT HERE YET, AND IS SAID SO
 *
 * §18.1 also wants a personalisation thumbnail with edit-returns-to-studio, a
 * free-shipping progress bar, and a pincode estimate. All three depend on work
 * that has not landed — E4.7's design-to-cart attachment, a shipping threshold
 * nobody has set, and E6's delivery promise. Each is absent rather than
 * approximated: a progress bar towards an invented threshold is a manufactured
 * incentive (§6.1), and a delivery estimate that ignores capacity is the
 * promise §21.4 exists to stop us making.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart · §18.2 Checkout · IMPLEMENTATION_ROADMAP.md E7
 */

export const metadata: Metadata = {
  title: 'Your cart',
  /*
   * §25.2 — a cart is per-visitor and has nothing to offer a search engine but
   * a thin duplicate of the products it contains. `noindex` on every
   * transactional page is the standard and the omission is a real SEO cost.
   */
  robots: { index: false, follow: false },
};

/**
 * A cart is per-visitor state read from a cookie, so it can never be static.
 * Declared rather than left to Next to infer from `cookies()`, because the
 * inference is invisible and the consequence — a cached cart served to the wrong
 * customer — is the worst bug this codebase could ship.
 */
export const dynamic = 'force-dynamic';

function CartLines({ cart }: { readonly cart: CartView }) {
  return (
    <ul className="flex flex-col divide-y divide-border-subtle border-y border-border-subtle">
      {cart.lines.map((line) => (
        <li key={line.id} className="flex gap-4 py-4">
          {/*
            A fixed box whether or not the thumbnail arrives — §29.1's CLS
            budget. `next/image` is not used because Medusa's thumbnail host is
            not in `next.config.ts`'s remote patterns, and adding a host to that
            list is a deployment decision rather than a page's to make.
          */}
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-md bg-surface-card">
            {line.thumbnail === undefined ? null : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={line.thumbnail}
                alt=""
                width={80}
                height={80}
                className="h-full w-full object-cover"
              />
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-body text-body-md text-text-heading">
                  {/*
                    `isValidSlug` before `productPath`, because `productPath`
                    throws on a slug §9.3 forbids — and the handle here comes
                    from whatever the catalogue holds, not from a route helper.
                    An uppercase or dotted handle would otherwise take down the
                    whole cart page rather than costing one line its link, which
                    is a spectacularly bad trade at the moment a customer is
                    trying to buy something.
                  */}
                  {line.productSlug === undefined || !isValidSlug(line.productSlug) ? (
                    line.productName
                  ) : (
                    <a
                      href={productPath(line.productSlug)}
                      className="rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                    >
                      {line.productName}
                    </a>
                  )}
                </h2>

                {line.variantTitle === undefined ? null : (
                  <p className="font-body text-body-sm text-text-muted">{line.variantTitle}</p>
                )}

                {/*
                  The unit price is stated beside the line total whenever more
                  than one is being bought. Without it a line reading "₹2,598"
                  for two candles looks like the price of one.
                */}
                {line.quantity > 1 ? (
                  <p className="font-body text-body-sm text-text-muted">
                    {formatMoney(line.unitAmountMinor, cart.currency)} each
                  </p>
                ) : null}
              </div>

              <Price amountMinor={line.lineTotalMinor} currency={cart.currency} size="md" />
            </div>

            <CartLineControls
              lineId={line.id}
              quantity={line.quantity}
              productName={line.productName}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Summary({ cart }: { readonly cart: CartView }) {
  const { totals } = cart;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-card p-4">
      <h2 className="font-display text-heading-sm text-text-heading">Summary</h2>

      <dl className="flex flex-col gap-2 font-body text-body-md">
        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Subtotal</dt>
          <dd className="text-text-body">
            {formatMoney(totals.subtotalMinor, cart.currency)}
          </dd>
        </div>

        {totals.discountMinor > 0 ? (
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">Discount</dt>
            <dd className="text-text-body">
              −{formatMoney(totals.discountMinor, cart.currency)}
            </dd>
          </div>
        ) : null}

        <div className="flex justify-between gap-4">
          <dt className="text-text-muted">Delivery</dt>
          <dd className="text-text-body">
            {/*
              "Calculated at checkout" until a method is chosen. `CartTotalsView`
              keeps `shippingMinor` absent rather than zero for exactly this —
              printing "Free" before anyone has given a pincode is a promise
              §6.1 forbids, and one the checkout would then have to take back.
            */}
            {totals.shippingMinor === undefined
              ? 'Calculated at checkout'
              : totals.shippingMinor === 0
                ? 'Free'
                : formatMoney(totals.shippingMinor, cart.currency)}
          </dd>
        </div>

        {totals.taxMinor > 0 ? (
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">Tax</dt>
            <dd className="text-text-body">{formatMoney(totals.taxMinor, cart.currency)}</dd>
          </div>
        ) : null}

        <div className="flex justify-between gap-4 border-t border-border-subtle pt-2">
          <dt className="font-medium text-text-heading">Total</dt>
          <dd>
            <Price
              amountMinor={totals.totalMinor}
              currency={cart.currency}
              size="lg"
              taxNote="Inclusive of all taxes"
            />
          </dd>
        </div>
      </dl>

      <a href="/checkout" className="mt-1">
        <Button variant="primary" size="lg" class="w-full">
          Checkout
        </Button>
      </a>

      <a
        href="/"
        className="rounded-md text-center font-body text-body-sm text-text-muted underline outline-none hover:text-text-heading focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
      >
        Continue shopping
      </a>
    </div>
  );
}

export default async function CartPage() {
  const cart = await getCart();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <h1 className="font-display text-heading-lg text-text-heading">Your cart</h1>

      {cart === undefined || cart.lines.length === 0 ? (
        <EmptyState
          title="Your cart is empty"
          description="Nothing here yet. Our candles are hand-poured in small batches — start with the ones we make most often."
          action={
            <a href="/">
              <Button variant="primary" size="md">
                Browse candles
              </Button>
            </a>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
          <CartLines cart={cart} />
          <Summary cart={cart} />
        </div>
      )}
    </div>
  );
}
