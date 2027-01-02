import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';
import { formatMoney } from '@tmm/ui/money';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';
import { getOrder } from '@/lib/commerce/get-order.ts';
import { formatOrderDispatchMessage, type StoredStaticOrder } from '@/lib/commerce/static-cart.ts';
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { accountPath, shopPath } from '@/lib/url/routes.ts';

/**
 * `/order/{id}` — the order confirmation (§9.2).
 *
 * "Reassure and set expectations. Order summary, **production timeline for
 * custom items, proof approval explanation**, tracking link."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TWO MIDDLE ITEMS ARE THE REASON THIS PAGE IS NOT A RECEIPT
 *
 * A customer who has just paid for a personalised candle does not yet know that
 * nothing will be made until they approve a proof. If they find that out from a
 * WhatsApp message two days later, the message reads as a delay. If they read it
 * here, thirty seconds after paying, it reads as care — and §14.5's approval
 * rate is the number the entire production pipeline waits on.
 *
 * So the proof explanation is not a footnote: it is the section directly under
 * the total, and it appears only when the order actually contains something that
 * needs a proof. Showing it on an order of two plain candles would be an
 * instruction to wait for something that is not coming.
 *
 * §18.2's "ACCOUNT CREATION OFFERED AFTER PURCHASE, PRE-FILLED"
 *
 * This is where that offer belongs — never before the purchase. It is an offer
 * and not a requirement, and the copy says what it is for (finding this order
 * again, approving the proof) rather than "join us".
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Order confirmation
 * @see §14.5 Proof approval
 * @see §25.1 robots.txt blocks this page
 */

export const metadata: Metadata = {
  title: 'Order confirmed',
  robots: { index: false, follow: false },
};

interface PageProps {
  readonly params: Promise<{ readonly id: string }>;
}

const ROW = 'flex items-baseline justify-between gap-4 font-body text-body-sm';

export default async function OrderConfirmationPage({ params }: PageProps) {
  const { id } = await params;
  const order = await getOrder(id);

  if (order === undefined) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="sr-only">Order</h1>
        <EmptyState
          title="We cannot open that order from here"
          description="Confirmation links only work in the browser that placed the order. Your confirmation email has a link that works anywhere — or message us and we will find it."
          headingLevel={2}
          action={
            CONTACT_CHANNELS.whatsapp.href !== undefined ? (
              <a href={CONTACT_CHANNELS.whatsapp.href}>
                <Button variant="primary">{CONTACT_CHANNELS.whatsapp.action}</Button>
              </a>
            ) : (
              <a href={CONTACT_CHANNELS.email.href}>
                <Button variant="primary">{CONTACT_CHANNELS.email.action}</Button>
              </a>
            )
          }
          secondaryAction={
            <a href={shopPath()}>
              <Button variant="text">Back to the shop</Button>
            </a>
          }
        />
      </div>
    );
  }

  const needsProof = order.lines.some((line) => line.requiresProof);
  const staticMode = staticCatalogueEnabled();
  const dispatchBody = staticMode ? formatOrderDispatchMessage(order as StoredStaticOrder) : '';
  const mailtoOrderHref = staticMode
    ? `mailto:${CONTACT_CHANNELS.email.address}?subject=${encodeURIComponent(
        `Order ${order.displayNumber} — The Muse Studio`,
      )}&body=${encodeURIComponent(dispatchBody)}`
    : undefined;
  const whatsappBase = CONTACT_CHANNELS.whatsapp.href?.split('?')[0];
  const whatsappOrderHref =
    staticMode && whatsappBase !== undefined
      ? `${whatsappBase}?text=${encodeURIComponent(dispatchBody)}`
      : undefined;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">{staticMode ? 'One last step: send us your order' : 'Thank you — that is booked.'}</h1>
      <p className="mt-3 font-body text-body-lg text-text-body">
        Order <strong className="text-text-heading">{order.displayNumber}</strong>.{' '}
        {staticMode
          ? 'Your order reaches us only when you send it using a button below.'
          : `A confirmation is on its way to ${order.email}.`}
      </p>

      {staticMode ? (
        <section
          aria-labelledby="dispatch-heading"
          className="mt-8 rounded-md border border-border-strong bg-surface-card p-5"
        >
          <h2 id="dispatch-heading" className="font-display text-heading-md text-text-heading">
            Send your order to The Muse Studio
          </h2>
          <p className="mt-2 font-body text-body-md text-text-body">
            The message is already written for you. Send it, and we reply with UPI details and start
            making your order once payment is confirmed. On Instagram, quote order{' '}
            {order.displayNumber} and list your items.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {whatsappOrderHref !== undefined ? (
              <a href={whatsappOrderHref} className="rounded-md outline-none">
                <Button variant="primary">Send order on WhatsApp</Button>
              </a>
            ) : null}
            {mailtoOrderHref !== undefined ? (
              <a href={mailtoOrderHref} className="rounded-md outline-none">
                <Button variant={whatsappOrderHref !== undefined ? 'secondary' : 'primary'}>
                  Send order by email
                </Button>
              </a>
            ) : null}
            <a href={CONTACT_CHANNELS.instagram.href} className="rounded-md outline-none">
              <Button variant="secondary">{CONTACT_CHANNELS.instagram.action}</Button>
            </a>
            <a href={shopPath()} className="rounded-md outline-none">
              <Button variant="secondary">Continue shopping</Button>
            </a>
          </div>
        </section>
      ) : null}

      {/*
        §9.2's "production timeline for custom items" and "proof approval
        explanation", together and immediately — before the summary, because this
        is the part the customer does not already know. Rendered only when the
        order contains something that needs a proof.
      */}
      {needsProof ? (
        <section
          aria-labelledby="proof-heading"
          className="mt-8 rounded-md border border-border-strong bg-surface-card p-5"
        >
          <h2 id="proof-heading" className="font-display text-heading-md text-text-heading">
            What happens next
          </h2>
          <ol className="mt-4 flex flex-col gap-3 font-body text-body-md text-text-body">
            <li>
              <strong className="text-text-heading">We make a proof.</strong> Within two working
              days you will get a photograph of your design on the actual product, by email and on
              WhatsApp.
            </li>
            <li>
              <strong className="text-text-heading">You approve it.</strong> Nothing is made until
              you do. You get up to three rounds of changes, and no login is needed — the link in the
              message is enough.
            </li>
            <li>
              <strong className="text-text-heading">Then we pour and pack.</strong> Your delivery
              date is counted from your approval, not from today, which is why approving quickly
              helps.
            </li>
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="summary-heading" className="mt-8">
        <h2 id="summary-heading" className="font-display text-heading-md text-text-heading">
          Your order
        </h2>

        <ul className="mt-4 flex flex-col gap-3 border-b border-border-subtle pb-4">
          {order.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-3 font-body text-body-sm">
              <span className="min-w-0">
                <span className="text-text-heading">{line.name}</span>
                {line.variantLabel === undefined ? null : (
                  <span className="block text-text-muted">{line.variantLabel}</span>
                )}
                {line.personalisationSummary === undefined ? null : (
                  <span className="block text-text-muted">{line.personalisationSummary}</span>
                )}
                <span className="block text-text-muted">Quantity {line.quantity}</span>
              </span>
              <span className="shrink-0 tabular-nums text-text-heading">
                {formatMoney(line.amountMinor, order.currency)}
              </span>
            </li>
          ))}
        </ul>

        <dl className="mt-4 flex flex-col gap-2">
          <div className={ROW}>
            <dt className="text-text-body">Items</dt>
            <dd className="tabular-nums text-text-heading">
              {formatMoney(order.subtotalMinor - order.personalisationMinor, order.currency)}
            </dd>
          </div>
          {order.personalisationMinor > 0 ? (
            <div className={ROW}>
              <dt className="text-text-body">Personalisation</dt>
              <dd className="tabular-nums text-text-heading">
                {formatMoney(order.personalisationMinor, order.currency)}
              </dd>
            </div>
          ) : null}
          <div className={ROW}>
            <dt className="text-text-body">Delivery</dt>
            <dd className="tabular-nums text-text-heading">
              {order.shippingMinor === 0 ? 'Free' : formatMoney(order.shippingMinor, order.currency)}
            </dd>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-border-subtle pt-3">
            <dt className="font-display text-heading-sm text-text-heading">
              {staticMode ? 'Order total' : 'Paid'}
            </dt>
            <dd className="font-display text-heading-sm tabular-nums text-text-heading">
              {formatMoney(order.totalMinor, order.currency)}
            </dd>
          </div>
        </dl>

        <p className="mt-3 font-body text-body-sm text-text-muted">
          {order.taxMinor > 0
            ? `Includes GST of ${formatMoney(order.taxMinor, order.currency)}. `
            : ''}
          {staticMode ? `Payment method: ${order.paymentMethod}.` : `Paid by ${order.paymentMethod}.`}
          {order.hideInvoice ? ' The invoice will not travel with the parcel.' : ''}
        </p>
      </section>

      <section aria-labelledby="delivery-heading" className="mt-8">
        <h2 id="delivery-heading" className="font-display text-heading-md text-text-heading">
          Delivery
        </h2>
        <address className="mt-3 not-italic font-body text-body-sm text-text-body">
          {order.shipTo.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </address>
        {order.promisedDate === undefined ? null : (
          <p className="mt-3 font-body text-body-md text-text-body">
            Arriving by <strong className="text-text-heading">{order.promisedDate}</strong>.
          </p>
        )}
        {order.trackingUrl === undefined ? (
          <p className="mt-3 font-body text-body-sm text-text-muted">
            We will send a tracking link the moment it is handed to the courier.
          </p>
        ) : (
          <a href={order.trackingUrl} className="mt-3 inline-block rounded-md outline-none">
            <Button variant="secondary">Track this parcel</Button>
          </a>
        )}
      </section>

      {/*
        §18.2 — "account creation offered after purchase, pre-filled — never as a
        barrier before it." An offer with a stated reason, not a signup pitch.
      */}
      {staticMode ? null : (
      <section
        aria-labelledby="account-heading"
        className="mt-10 rounded-md border border-border-subtle bg-surface-card p-5"
      >
        <h2 id="account-heading" className="font-display text-heading-sm text-text-heading">
          Keep this somewhere you can find it
        </h2>
        <p className="mt-2 font-body text-body-sm text-text-body">
          An account keeps your orders, your proofs and your saved designs in one place — so
          reordering a personalised candle takes one tap rather than rebuilding it. We already have
          your details; setting a password is the whole of it.
        </p>
        <a href={accountPath()} className="mt-4 inline-block rounded-md outline-none">
          <Button variant="secondary">Set a password</Button>
        </a>
      </section>
      )}

      <p className="mt-8 font-body text-body-sm text-text-muted">
        Something wrong?{' '}
        <a
          href={CONTACT_CHANNELS.whatsapp.href ?? CONTACT_CHANNELS.email.href}
          className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
        >
          {CONTACT_CHANNELS.whatsapp.href !== undefined
            ? 'Message us on WhatsApp'
            : `Email ${CONTACT_CHANNELS.email.address}`}
        </a>{' '}
        — quote {order.displayNumber} and we will pick it up straight away.
      </p>
    </div>
  );
}
