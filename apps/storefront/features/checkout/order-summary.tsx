import { formatMoney } from '@tmm/ui/money';

import type { CartView } from '@/lib/commerce/cart-view.ts';
import { CART_PATH } from '@/lib/url/routes.ts';

/**
 * §18.2 — "order summary: always visible, including personalisation charges
 * itemised, taxes, and shipping. **No surprises at the final step.**"
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EVERY LINE IS NAMED, NOT SUMMARISED AS "3 ITEMS"
 *
 * A collapsed summary is smaller and it is also where the surprise hides. §18.2
 * names the three things that must be itemised, and the reason each is on the
 * list is that each is a number the customer did not choose: personalisation is
 * added per area by the server (§14.3), tax is inclusive but must be disclosed
 * (§26.2), and shipping depends on a pincode they entered two pages ago.
 *
 * "SHIPPING: ENTER A PINCODE" IS NOT "SHIPPING: FREE"
 *
 * The most common way this row lies is by defaulting to zero before an address
 * exists. §18.1 already calls unexpected shipping cost "the most common
 * abandonment cause"; a summary that shows free delivery and then adds ₹99 at
 * the payment step is that abandonment, engineered.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface OrderSummaryProps {
  readonly cart: CartView;
}

const ROW = 'flex items-baseline justify-between gap-4 font-body text-body-sm';

export function OrderSummary({ cart }: OrderSummaryProps) {
  const { currency } = cart;

  return (
    <section
      aria-labelledby="order-summary-heading"
      className="rounded-md border border-border-subtle bg-surface-card p-5"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="order-summary-heading" className="font-display text-heading-md text-text-heading">
          Your order
        </h2>
        <a
          href={CART_PATH}
          className="rounded-md font-body text-body-sm text-text-body underline underline-offset-4 outline-none hover:text-text-heading focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        >
          Edit
          <span className="sr-only"> your cart</span>
        </a>
      </div>

      <ul className="mt-4 flex flex-col gap-3 border-b border-border-subtle pb-4">
        {cart.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-3 font-body text-body-sm">
            <span className="min-w-0 text-text-body">
              <span className="text-text-heading">{line.name}</span>
              {line.variantLabel === undefined ? null : (
                <span className="block text-text-muted">{line.variantLabel}</span>
              )}
              {line.personalisation === undefined ? null : (
                <span className="block text-text-muted">{line.personalisation.summary}</span>
              )}
              <span className="block text-text-muted">Quantity {line.quantity}</span>
            </span>
            <span className="shrink-0 tabular-nums text-text-heading">
              {formatMoney(
                (line.unitPriceMinor + (line.personalisation?.priceMinor ?? 0)) * line.quantity,
                currency,
              )}
            </span>
          </li>
        ))}
      </ul>

      <dl className="mt-4 flex flex-col gap-2">
        <div className={ROW}>
          <dt className="text-text-body">Items</dt>
          <dd className="tabular-nums text-text-heading">
            {formatMoney(cart.subtotalMinor - cart.personalisationMinor, currency)}
          </dd>
        </div>

        {cart.personalisationMinor > 0 ? (
          <div className={ROW}>
            <dt className="text-text-body">Personalisation</dt>
            <dd className="tabular-nums text-text-heading">
              {formatMoney(cart.personalisationMinor, currency)}
            </dd>
          </div>
        ) : null}

        {cart.giftOptions.wrap && cart.giftOptions.wrapPriceMinor > 0 ? (
          <div className={ROW}>
            <dt className="text-text-body">Gift wrap</dt>
            <dd className="tabular-nums text-text-heading">
              {formatMoney(cart.giftOptions.wrapPriceMinor, currency)}
            </dd>
          </div>
        ) : null}

        {cart.discountMinor > 0 ? (
          <div className={ROW}>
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

        <div className={ROW}>
          <dt className="text-text-body">Delivery</dt>
          <dd className="tabular-nums text-text-heading">
            {cart.shippingMinor === undefined ? (
              <span className="text-text-muted">Calculated from your pincode</span>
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

      {/* §26.2 — quoted tax-inclusive, so this is a disclosure, not an addition. */}
      <p className="mt-3 font-body text-body-sm text-text-muted">
        {cart.taxMinor > 0
          ? `Includes GST of ${formatMoney(cart.taxMinor, currency)}.`
          : 'No tax is added to this total.'}
      </p>
    </section>
  );
}
