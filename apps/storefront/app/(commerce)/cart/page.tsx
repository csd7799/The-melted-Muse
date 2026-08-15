import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';
import { formatMoney } from '@tmm/ui/money';

import { adjustLineQuantity, removeLine } from '@/features/cart/actions.ts';
import { CartLine } from '@/features/cart/cart-line.tsx';
import { FreeShippingBar } from '@/features/cart/free-shipping-bar.tsx';
import { GiftOptionsPanel } from '@/features/cart/gift-options.tsx';
import { PincodeEstimate } from '@/features/cart/pincode-estimate.tsx';
import { getCart } from '@/lib/commerce/get-cart.ts';
import { CHECKOUT_PATH, collectionPath, shopPath } from '@/lib/url/routes.ts';

/**
 * `/cart` — §18.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §25.1 BLOCKS THIS PAGE IN robots.txt, WHICH CHANGES WHAT IT OWES
 *
 * "robots.txt blocks cart, checkout, account, search results, and admin." So
 * there is no canonical to get right, no structured data to emit and no meta
 * description worth writing. What the page owes instead is everything §18.1
 * lists, and the list is short enough to check against:
 *
 *   personalisation on the line ✓  cross-device persistence ✓ (server cart,
 *   HttpOnly cookie)  ·  shipping estimate before checkout ✓  ·  free-shipping
 *   progress ✓  ·  gift options at cart level ✓
 *
 * THE SUMMARY IS STICKY ON DESKTOP AND FIRST ON MOBILE — NEITHER BY ACCIDENT
 *
 * On a phone the totals and the checkout button go *after* the lines: a customer
 * scrolls the basket, then acts. Putting the button above the lines means
 * deciding before reading. On a wide screen the summary sits beside them and
 * sticks, because there the lines can be longer than the viewport and the
 * decision should not require scrolling back.
 *
 * WHY THERE IS NO "CONTINUE SHOPPING" BUTTON BESIDE "CHECKOUT"
 *
 * Two adjacent buttons of equal weight is a decision the customer did not ask
 * for at the moment they had already made one. The way back is the header, the
 * empty state, and the text link under the summary — §5.4's hierarchy, applied
 * to the highest-intent screen in the site.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart
 * @see §25.1 robots.txt blocks this page
 * @see §19   Mobile-first
 */

export const metadata: Metadata = {
  title: 'Your cart',
  /*
   * `noindex, nofollow` in the page's own metadata as well as in robots.txt.
   * robots.txt stops a crawl; it does not stop indexing a URL somebody linked
   * to. Both together is what actually keeps a cart out of a search result.
   */
  robots: { index: false, follow: false },
};

const SUMMARY_ROW = 'flex items-baseline justify-between gap-4 font-body text-body-sm';

export default async function CartPage() {
  const cart = await getCart();

  if (cart === undefined || cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="sr-only">Your cart</h1>
        <EmptyState
          title="Your cart is empty"
          description="Nothing in here yet. The personalised candles are the place most people start — a name on the label, poured the week you order."
          headingLevel={2}
          action={
            <a href={collectionPath('personalised-candles')}>
              <Button variant="primary">Browse personalised candles</Button>
            </a>
          }
          secondaryAction={
            <a href={shopPath()}>
              <Button variant="text">See everything</Button>
            </a>
          }
        />
      </div>
    );
  }

  const { currency } = cart;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="font-display text-display-md text-text-heading">Your cart</h1>

      <div className="mt-8 lg:grid lg:grid-cols-[1fr_22rem] lg:items-start lg:gap-10">
        <div className="lg:min-w-0">
          <FreeShippingBar subtotalMinor={cart.subtotalMinor} currency={currency} />

          <ul className="mt-4">
            {cart.lines.map((line) => (
              <CartLine
                key={line.id}
                line={line}
                currency={currency}
                quantityControl={
                  /*
                   * A form with two submit buttons, and no JavaScript anywhere in
                   * it. Each button sends a delta; the server decides the result
                   * (§27.2). The readout between them is text rather than an
                   * input, because an editable number here needs a submit of its
                   * own and gives a customer a third way to do the same thing.
                   */
                  <form action={adjustLineQuantity} className="flex items-center gap-1">
                    <input type="hidden" name="lineId" value={line.id} />
                    <input type="hidden" name="quantity" value={line.quantity} />
                    <button
                      type="submit"
                      name="delta"
                      value="-1"
                      className="inline-flex size-11 items-center justify-center rounded-md border border-border-strong bg-surface-card font-body text-body-md text-text-heading outline-none hover:bg-border-subtle focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                    >
                      <span aria-hidden="true">−</span>
                      <span className="sr-only">Reduce quantity of {line.name}</span>
                    </button>
                    <output className="min-w-10 text-center font-body text-body-md tabular-nums text-text-heading">
                      {line.quantity}
                      <span className="sr-only"> in cart</span>
                    </output>
                    <button
                      type="submit"
                      name="delta"
                      value="1"
                      /*
                       * Disabled at the stock ceiling rather than allowed and
                       * refused. §5.4: "unavailable combinations disabled with a
                       * reason" — the reason is in the sr-only text, because a
                       * disabled control with no explanation is the version of
                       * this that helps nobody.
                       */
                      disabled={line.maxQuantity !== undefined && line.quantity >= line.maxQuantity}
                      className="inline-flex size-11 items-center justify-center rounded-md border border-border-strong bg-surface-card font-body text-body-md text-text-heading outline-none hover:bg-border-subtle focus-visible:ring-2 focus-visible:ring-brand-amber-deep disabled:cursor-not-allowed disabled:text-text-muted"
                    >
                      <span aria-hidden="true">+</span>
                      <span className="sr-only">
                        {line.maxQuantity !== undefined && line.quantity >= line.maxQuantity
                          ? `No more ${line.name} in stock`
                          : `Increase quantity of ${line.name}`}
                      </span>
                    </button>
                  </form>
                }
                removeControl={
                  <form action={removeLine}>
                    <input type="hidden" name="lineId" value={line.id} />
                    <button
                      type="submit"
                      className="inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md font-body text-body-sm text-text-muted underline underline-offset-4 outline-none hover:text-text-heading focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                    >
                      Remove
                      <span className="sr-only"> {line.name} from your cart</span>
                    </button>
                  </form>
                }
              />
            ))}
          </ul>

          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            <PincodeEstimate
              {...(cart.pincode === undefined ? {} : { initialPincode: cart.pincode })}
              currency={currency}
              /*
               * E6: the basket's date is the slowest of its lines', so the panel
               * is handed every line rather than a single lead time. The label
               * is what lets it name the line that sets the date — §16.1's
               * deadline risk is only half-answered by a date the customer
               * cannot act on.
               */
              lines={cart.lines.map((line) => ({
                lineId: line.id,
                label: line.name,
                variantId: line.variantId,
                personalised: line.personalisation !== undefined,
              }))}
            />
            <GiftOptionsPanel options={cart.giftOptions} currency={currency} />
          </div>
        </div>

        <aside
          aria-labelledby="summary-heading"
          className="mt-10 lg:sticky lg:top-6 lg:mt-0"
        >
          <div className="rounded-md border border-border-subtle bg-surface-card p-5">
            <h2 id="summary-heading" className="font-display text-heading-md text-text-heading">
              Summary
            </h2>

            <dl className="mt-4 flex flex-col gap-2">
              <div className={SUMMARY_ROW}>
                <dt className="text-text-body">Items</dt>
                <dd className="tabular-nums text-text-heading">
                  {formatMoney(cart.subtotalMinor - cart.personalisationMinor, currency)}
                </dd>
              </div>

              {/*
                §18.2 — "personalisation charges itemised". Shown as its own row
                whenever there is one, so the total reconciles against the prices
                the customer saw on the product pages.
              */}
              {cart.personalisationMinor > 0 ? (
                <div className={SUMMARY_ROW}>
                  <dt className="text-text-body">Personalisation</dt>
                  <dd className="tabular-nums text-text-heading">
                    {formatMoney(cart.personalisationMinor, currency)}
                  </dd>
                </div>
              ) : null}

              {cart.discountMinor > 0 ? (
                <div className={SUMMARY_ROW}>
                  <dt className="text-text-body">
                    Discount
                    {cart.discountCode === undefined ? null : (
                      <span className="text-text-muted"> ({cart.discountCode})</span>
                    )}
                  </dt>
                  <dd className="tabular-nums text-state-success">
                    −{formatMoney(cart.discountMinor, currency)}
                  </dd>
                </div>
              ) : null}

              <div className={SUMMARY_ROW}>
                <dt className="text-text-body">Delivery</dt>
                <dd className="tabular-nums text-text-heading">
                  {cart.shippingMinor === undefined ? (
                    // Not "Free" and not "₹0" — neither is known yet. §18.1 puts
                    // the pincode field in the cart precisely because
                    // "unexpected shipping cost is the most common abandonment
                    // cause", and a placeholder that reads as free is how the
                    // surprise happens one step later instead.
                    <span className="text-text-muted">Enter a pincode</span>
                  ) : cart.shippingMinor === 0 ? (
                    'Free'
                  ) : (
                    formatMoney(cart.shippingMinor, currency)
                  )}
                </dd>
              </div>

              <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-border-subtle pt-3">
                <dt className="font-display text-heading-sm text-text-heading">Total</dt>
                <dd className="font-display text-heading-sm tabular-nums text-text-heading">
                  {formatMoney(cart.totalMinor, currency)}
                </dd>
              </div>
            </dl>

            {/*
              §26.2 — prices are quoted tax-inclusive in rupees, so this is a
              disclosure rather than a line item. Saying it here is what stops
              the checkout's tax row reading as an addition.
            */}
            <p className="mt-3 font-body text-body-sm text-text-muted">
              Inclusive of GST ({formatMoney(cart.taxMinor, currency)}).
            </p>

            <a href={CHECKOUT_PATH} className="mt-5 block rounded-md outline-none">
              <Button variant="primary" size="lg" class="w-full">
                Checkout
              </Button>
            </a>

            <p className="mt-4 text-center font-body text-body-sm text-text-muted">
              <a
                href={shopPath()}
                className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
              >
                Keep shopping
              </a>
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
