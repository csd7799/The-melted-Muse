'use client';

import { useActionState } from 'react';

import { Button } from '@tmm/ui/button';
import { Field } from '@tmm/ui/field';

import type { CartView } from '@/lib/commerce/cart-view.ts';
import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';

import { submitCheckout, type CheckoutState } from './actions.ts';

/**
 * §18.2's single-page checkout.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THREE FIELDSETS, ONE FORM, ONE SUBMIT
 *
 * "Contact → delivery → payment on a single scrollable page with visible
 * progress." A `<fieldset>` per step with a numbered `<legend>` is the whole of
 * "visible progress" on a page that never navigates — and a legend is announced
 * with every field inside it, so "Step 2, delivery address, Pincode" is what a
 * screen-reader user hears without any ARIA being written.
 *
 * PINCODE COMES BEFORE CITY AND STATE, WHICH LOOKS WRONG AND IS RIGHT
 *
 * §18.2: "**pincode-first** autofill of city and state". Indian addresses are
 * routinely entered this way and the pincode determines both — asking for the
 * city first is asking a question the next answer makes redundant. The autofill
 * itself is E7's, wired to the same serviceability lookup the cart uses; until
 * then the fields are typed by hand and the order is already correct.
 *
 * COD IS OFFERED AND THE SERVER DECIDES
 *
 * §18.2 and §20.1 put the rule on order value × pincode × custom-item flag, and
 * the contract says it "is never a client assertion". So this form does not hide
 * the option based on what it can see; it sends the choice and renders the
 * refusal if one comes back. Hiding it in the browser would mean the rule lived
 * in two places, and the browser's copy would be the stale one.
 *
 * THE ERROR IS ANNOUNCED, NOT JUST SHOWN
 *
 * `role="alert"` on the message from the action. A customer who submits and gets
 * a refusal has usually already looked away from the button; §33.2 wants the
 * problem *and* the remedy, and both are useless if they are painted silently
 * above the fold the customer has scrolled past.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout
 * @see §20.1 COD risk rules
 * @see §30.3 Consent is data, not a boolean
 * @see §33.1, §33.2 Accessibility
 */

export interface CheckoutFormProps {
  readonly cart: CartView;
  readonly staticMode?: boolean;
}

/** §18.2's payment row, in the order Indian customers reach for them. */
const PAYMENT_METHODS: readonly { readonly value: string; readonly label: string; readonly hint: string }[] = [
  { value: 'upi', label: 'UPI', hint: 'GPay, PhonePe, Paytm — intent or QR' },
  { value: 'card', label: 'Card', hint: 'Credit or debit' },
  { value: 'netbanking', label: 'Net banking', hint: 'All major banks' },
  { value: 'wallet', label: 'Wallet', hint: 'Paytm, Amazon Pay and others' },
  {
    value: 'cod',
    label: 'Cash on delivery',
    /*
     * §6.6's microcopy, quoted rather than paraphrased: "this one is made to
     * order, so we ask for payment upfront". Saying it beside the option is what
     * stops a customer choosing COD and meeting a refusal after they submit.
     */
    hint: 'Not available on personalised items — those are made to order, so we ask for payment upfront',
  },
];

const STEP_HEADING = 'font-display text-heading-md text-text-heading';

export function CheckoutForm({ cart, staticMode = false }: CheckoutFormProps) {
  const [state, formAction, pending] = useActionState<CheckoutState, FormData>(submitCheckout, {});

  const hasPersonalisedLine = cart.lines.some((line) => line.personalisation !== undefined);

  return (
    <form action={formAction} className="flex flex-col gap-10">
      {state.error === undefined ? null : (
        <p
          role="alert"
          className="rounded-md border border-state-error bg-surface-card p-4 font-body text-body-md text-state-error"
        >
          {state.error}
        </p>
      )}

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className={STEP_HEADING}>1. Contact</legend>
        {/*
          §18.2's first row: "guest checkout — mandatory. Account creation offered
          after purchase, pre-filled — never as a barrier before it." There is no
          password field on this page and no login prompt, deliberately.
        */}
        <p className="font-body text-body-sm text-text-muted">
          No account needed. We will email your confirmation, your proof and your invoice here.
        </p>

        <Field
          id="checkout-email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          inputMode="email"
          required
        />
        <Field
          id="checkout-phone"
          name="phone"
          type="tel"
          label="Mobile number"
          autoComplete="tel"
          inputMode="tel"
          helper="For delivery updates on WhatsApp, and for the courier to call."
          required
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className={STEP_HEADING}>2. Delivery</legend>

        <Field id="checkout-name" name="name" label="Full name" autoComplete="name" required />
        {/* Pincode first — §18.2's own ordering, and how Indian addresses are entered. */}
        <Field
          id="checkout-pincode"
          name="pincode"
          label="Pincode"
          autoComplete="postal-code"
          inputMode="numeric"
          maxLength={6}
          required
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="checkout-city" name="city" label="City" autoComplete="address-level2" required />
          <Field id="checkout-state" name="state" label="State" autoComplete="address-level1" required />
        </div>
        <Field
          id="checkout-line1"
          name="line1"
          label="Address"
          autoComplete="address-line1"
          required
        />
        <Field
          id="checkout-line2"
          name="line2"
          label="Apartment, landmark (optional)"
          autoComplete="address-line2"
        />

        <Field
          id="checkout-date"
          name="requested_delivery_date"
          type="date"
          label="Requested delivery date (optional)"
          /*
           * §18.2: "requested delivery date with festive cut-offs enforced; clear
           * messaging when a date is not achievable." Enforcement is E6's, on the
           * server, against capacity — so this field asks rather than promises,
           * and an unachievable date comes back as a 409 with a reason.
           */
          helper="We will confirm before charging you. Festive weeks fill up, so earlier is safer."
        />

        <div className="rounded-md border border-border-subtle bg-surface-card p-4">
          <p className="font-display text-heading-sm text-text-heading">Sending it as a gift?</p>

          <label
            htmlFor="checkout-gift-wrap"
            className="mt-3 flex items-start gap-3 font-body text-body-sm text-text-body"
          >
            <input
              id="checkout-gift-wrap"
              name="gift_wrap"
              type="checkbox"
              className="mt-1 size-5 accent-[var(--tmm-brand-amber-deep)]"
            />
            <span>
              Add recycled kraft gift wrap &amp; ribbon (+₹99)
              <span className="block text-text-muted">
                Hand-packed in a kraft box with tissue and ribbon.
              </span>
            </span>
          </label>

          <label
            htmlFor="checkout-hide-invoice"
            className="mt-3 flex items-start gap-3 font-body text-body-sm text-text-body"
          >
            <input
              id="checkout-hide-invoice"
              name="hide_invoice"
              type="checkbox"
              className="mt-1 size-5 accent-[var(--tmm-brand-amber-deep)]"
            />
            <span>
              Leave the invoice out of the parcel
              <span className="block text-text-muted">
                The recipient never sees what you paid. Your tax invoice still comes to you by
                email.
              </span>
            </span>
          </label>

          <div className="mt-4">
            <Field
              id="checkout-gift-note"
              name="gift_note"
              label="Gift note (optional)"
              maxLength={cart.giftOptions.noteMaxCharacters}
              helper={`Handwritten on a card and tucked in. Up to ${String(cart.giftOptions.noteMaxCharacters)} characters.`}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className={STEP_HEADING}>3. Payment</legend>

        <ul className="flex flex-col gap-2">
          {PAYMENT_METHODS.map((method, index) => (
            <li key={method.value}>
              <label
                htmlFor={`pay-${method.value}`}
                className="flex items-start gap-3 rounded-md border border-border-subtle bg-surface-card p-4 font-body text-body-md text-text-body hover:border-border-strong"
              >
                <input
                  id={`pay-${method.value}`}
                  type="radio"
                  name="payment_method"
                  value={method.value}
                  defaultChecked={index === 0}
                  className="mt-1 size-5 accent-[var(--tmm-brand-amber-deep)]"
                  required
                />
                <span>
                  <span className="block text-text-heading">{method.label}</span>
                  <span className="block font-body text-body-sm text-text-muted">{method.hint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>

        {hasPersonalisedLine ? (
          <p className="font-body text-body-sm text-text-muted">
            Your order contains a personalised item, so cash on delivery is not available on it —
            we make it after you approve the proof, and it cannot be resold.
          </p>
        ) : null}

        {/*
          §30.3 — consent is data, not a boolean, and each of the three is
          independent. Transactional messages are implied by placing an order and
          are not asked about; the two marketing consents are opt-in, unticked,
          and each states what it covers.
        */}
        <div className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-card p-4">
          <label
            htmlFor="consent-email"
            className="flex items-start gap-3 font-body text-body-sm text-text-body"
          >
            <input
              id="consent-email"
              name="marketing_email"
              type="checkbox"
              className="mt-1 size-5 accent-[var(--tmm-brand-amber-deep)]"
            />
            <span>Email me about new collections and festive cut-off dates.</span>
          </label>
          <label
            htmlFor="consent-whatsapp"
            className="flex items-start gap-3 font-body text-body-sm text-text-body"
          >
            <input
              id="consent-whatsapp"
              name="whatsapp_marketing"
              type="checkbox"
              className="mt-1 size-5 accent-[var(--tmm-brand-amber-deep)]"
            />
            <span>Send me offers on WhatsApp.</span>
          </label>
          <p className="font-body text-body-sm text-text-muted">
            Order updates and your proof come either way — those are not marketing.
          </p>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
          loadingLabel={staticMode ? 'Placing your order' : 'Starting your payment'}
          class="w-full"
        >
          {staticMode ? 'Place order' : 'Pay securely'}
        </Button>

        {/*
          §18.2's last row: "trust marks — secure-payment indicator, return policy
          link, and support contact visible on the payment step." All three, as
          text rather than as badge images, because a badge is a claim anyone can
          copy and a link to our own policy is one that can be checked.
        */}
        <p className="font-body text-body-sm text-text-muted">
          {staticMode
            ? 'Orders are confirmed directly with The Muse Studio — we share UPI and payment details before pouring. '
            : 'Payments are handled by Razorpay — we never see your card details. '}
          Read our{' '}
          <a
            href="/refunds"
            className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            cancellation and refund policy
          </a>
          , or{' '}
          <a
            href={CONTACT_CHANNELS.whatsapp.href ?? CONTACT_CHANNELS.email.href}
            className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
          >
            {CONTACT_CHANNELS.whatsapp.href !== undefined
              ? 'message us on WhatsApp'
              : `email ${CONTACT_CHANNELS.email.address}`}
          </a>{' '}
          if anything here is unclear.
        </p>
      </fieldset>
    </form>
  );
}
