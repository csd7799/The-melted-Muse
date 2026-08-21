import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Button } from '@tmm/ui/button';
import { formatMoney } from '@tmm/ui/money';
import { Price } from '@tmm/ui/price';

import { fetchOrder } from '@/lib/cart/cart-service.ts';

/**
 * The order confirmation (§18.2, roadmap E7/E8).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT A CONFIRMATION PAGE IS FOR
 *
 * Not celebration. Three jobs, in this order:
 *
 *   1. **State that it worked, and give the number.** A customer who is not
 *      certain the order went through places it twice.
 *   2. **Repeat what was bought, for how much, to where.** This is the last
 *      chance to catch a wrong address while it is still free to fix.
 *   3. **Say what happens next, with no invented dates.** §6.1 forbids
 *      manufactured promises and §21.4 makes the delivery date a capacity
 *      question this page cannot answer. So it says what is true — we confirm
 *      by phone or WhatsApp — rather than "arriving Thursday".
 *
 * WHY IT DOES NOT READ THE CART
 *
 * The cart is gone: `placeOrderAction` clears the cookie before redirecting
 * here, deliberately. This page reads the *order*, by id, from the URL — which
 * is what makes it work on a refresh, from the browser history, and from the
 * confirmation email. A confirmation that renders from cart state shows an empty
 * page to anyone who reloads it, which is the moment people panic and re-order.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout · §25.2 noindex on transactional pages · roadmap E8
 */

export const metadata: Metadata = {
  title: 'Order confirmed',
  /*
   * §25.2. An order page is per-customer and contains a delivery address —
   * `noindex` is not an SEO preference here, it is the difference between a
   * private receipt and a public one.
   */
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function OrderConfirmationPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  const order = await fetchOrder(id);

  // A 404 for an id that does not resolve, rather than an error page. An
  // unknown order id is indistinguishable from a mistyped one, and neither is a
  // fault worth a 500.
  if (order === undefined) notFound();

  const reference = order.displayId === undefined ? order.id : `#${String(order.displayId)}`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-10">
      <header className="flex flex-col gap-2">
        <p className="font-body text-body-sm uppercase tracking-wide text-text-muted">
          Order {reference}
        </p>
        <h1 className="font-display text-heading-lg text-text-heading">
          Thank you — your order is placed
        </h1>
        <p className="font-body text-body-md text-text-body">
          {order.email === undefined
            ? 'We will confirm the details with you shortly.'
            : `We have sent a confirmation to ${order.email}.`}{' '}
          Keep the order number above — it is the fastest way for us to find you.
        </p>
      </header>

      {/*
        What happens next, in the customer's terms. Every sentence here is a
        commitment the business can actually keep today: the order exists, it is
        awaiting payment, and a human confirms it. §43.3 is why there is no
        "payment received" claim — only a verified payment webhook may say that,
        and none has run.
      */}
      <section
        aria-labelledby="next-steps"
        className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-card p-4"
      >
        <h2 id="next-steps" className="font-display text-heading-sm text-text-heading">
          What happens next
        </h2>
        <ol className="flex list-decimal flex-col gap-1 pl-5 font-body text-body-md text-text-body">
          <li>We confirm your order by phone or WhatsApp, usually the same day.</li>
          <li>Your candles are poured and packed by hand — we will tell you the date then.</li>
          <li>You pay when the order arrives.</li>
        </ol>
      </section>

      <section aria-labelledby="items" className="flex flex-col gap-3">
        <h2 id="items" className="font-display text-heading-sm text-text-heading">
          What you ordered
        </h2>

        <ul className="flex flex-col divide-y divide-border-subtle border-y border-border-subtle">
          {order.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-4 py-3">
              <span className="min-w-0 font-body text-body-md text-text-body">
                <span className="block truncate text-text-heading">{line.productName}</span>
                {line.variantTitle === undefined ? null : (
                  <span className="block truncate text-text-muted">{line.variantTitle}</span>
                )}
                <span className="text-body-sm text-text-muted">Qty {line.quantity}</span>
              </span>
              <span className="shrink-0 font-body text-body-md text-text-body">
                {formatMoney(line.lineTotalMinor, order.currency)}
              </span>
            </li>
          ))}
        </ul>

        <dl className="flex flex-col gap-2 font-body text-body-md">
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">Subtotal</dt>
            <dd className="text-text-body">
              {formatMoney(order.totals.subtotalMinor, order.currency)}
            </dd>
          </div>

          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">
              {order.shippingMethodName ?? 'Delivery'}
            </dt>
            <dd className="text-text-body">
              {order.totals.shippingMinor === undefined || order.totals.shippingMinor === 0
                ? 'Free'
                : formatMoney(order.totals.shippingMinor, order.currency)}
            </dd>
          </div>

          {order.totals.taxMinor > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">Tax</dt>
              <dd className="text-text-body">
                {formatMoney(order.totals.taxMinor, order.currency)}
              </dd>
            </div>
          ) : null}

          <div className="flex items-baseline justify-between gap-4 border-t border-border-subtle pt-2">
            <dt className="font-medium text-text-heading">Total</dt>
            <dd>
              <Price
                amountMinor={order.totals.totalMinor}
                currency={order.currency}
                size="lg"
                taxNote="Inclusive of all taxes"
              />
            </dd>
          </div>
        </dl>
      </section>

      {order.shippingAddress === undefined ? null : (
        <section aria-labelledby="delivery" className="flex flex-col gap-2">
          <h2 id="delivery" className="font-display text-heading-sm text-text-heading">
            Delivering to
          </h2>
          {/*
            An address is a block of lines, so it is an `<address>`. Not
            decoration — it is what tells a screen reader this is contact
            information rather than a paragraph.
          */}
          <address className="font-body text-body-md not-italic text-text-body">
            {order.shippingAddress.firstName} {order.shippingAddress.lastName}
            <br />
            {order.shippingAddress.line1}
            <br />
            {order.shippingAddress.line2 === undefined ? null : (
              <>
                {order.shippingAddress.line2}
                <br />
              </>
            )}
            {order.shippingAddress.city}, {order.shippingAddress.province}{' '}
            {order.shippingAddress.postalCode}
            {order.shippingAddress.phone === undefined ? null : (
              <>
                <br />
                {order.shippingAddress.phone}
              </>
            )}
          </address>

          {/*
            §33.2 — state the remedy. An address that is wrong is fixable right
            now and unfixable in two days, so the route to fixing it belongs on
            this page rather than in the FAQ.
          */}
          <p className="font-body text-body-sm text-text-muted">
            Something wrong?{' '}
            <a href="/contact" className="underline hover:text-text-heading">
              Tell us today
            </a>{' '}
            and we will change it before this ships.
          </p>
        </section>
      )}

      <div>
        <a href="/">
          <Button variant="secondary" size="md">
            Continue shopping
          </Button>
        </a>
      </div>
    </div>
  );
}
