'use client';

import { useActionState } from 'react';

import { Button } from '@tmm/ui/button';
import { Field } from '@tmm/ui/field';
import { formatMoney } from '@tmm/ui/money';

import { IDLE } from '@/lib/cart/action-state.ts';
import { placeOrderAction } from '@/lib/cart/actions.ts';
import type { AddressView, ShippingChoiceView } from '@/lib/cart/cart-view.ts';
import type { Currency } from '@tmm/ui/money';

/**
 * §18.2 — guest checkout, one page, one submit.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY EVERYTHING IS ON ONE FORM
 *
 * §18.2 asks for "guest checkout, single scrollable page". The conventional
 * alternative — address, then delivery, then payment, each its own route — adds
 * two navigations to the highest-intent moment on the site, and every one of
 * them is a place to leave. The four Medusa calls this implies still happen in
 * order; they happen inside one action (`placeOrderAction`), which is where that
 * sequencing note lives.
 *
 * NO ACCOUNT, AND NO "CREATE A PASSWORD" FIELD
 *
 * Guest checkout means guest checkout. §18.3's account work is Phase 1 too, but
 * an account is something a customer opts into *after* an order, when it saves
 * them something — asking for a password between a full cart and a placed order
 * is the single most expensive optional field in commerce.
 *
 * ERRORS ARRIVE PER FIELD AND ALL AT ONCE
 *
 * `validateCheckout` returns every failure rather than the first, and this
 * renders each beneath its own input via `Field`'s `error` prop — which is what
 * ties the message to the control for a screen reader (§33.1). A single banner
 * saying "please check your details" is the version of this that makes a
 * customer hunt.
 *
 * THE VALUES SURVIVE A FAILED SUBMIT
 *
 * `defaultValue` is seeded from the cart's stored address, and the browser keeps
 * what was typed across a server-action round trip because the form is never
 * unmounted. A checkout that clears itself on a mistyped pincode is a checkout
 * people abandon at the second attempt.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout · §20.1 COD · §33.1 WCAG 2.2 AA · §33.2 errors
 */

export interface CheckoutFormProps {
  readonly address?: AddressView;
  readonly email?: string;
  readonly shippingOptions: readonly ShippingChoiceView[];
  readonly selectedShippingOptionId?: string;
  readonly currency: Currency;
  readonly totalMinor: number;
}

export function CheckoutForm({
  address,
  email,
  shippingOptions,
  selectedShippingOptionId,
  currency,
  totalMinor,
}: CheckoutFormProps) {
  const [state, formAction, pending] = useActionState(placeOrderAction, IDLE);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-8">
      {/*
        A single `<form>` with three `<fieldset>`s. The legends are what give a
        screen-reader user the same three-part structure a sighted customer gets
        from the headings — and `<legend>` is the only element that associates a
        group name with the controls inside it.
      */}

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className="mb-1 font-display text-heading-sm text-text-heading">
          Contact
        </legend>

        <Field
          id="email"
          name="email"
          type="email"
          label="Email"
          required
          autoComplete="email"
          defaultValue={email ?? ''}
          helper="Your order confirmation and delivery updates go here."
          {...(errors['email'] === undefined ? {} : { error: errors['email'] })}
        />

        <Field
          id="phone"
          name="phone"
          type="tel"
          label="Mobile number"
          required
          autoComplete="tel"
          inputMode="numeric"
          defaultValue={address?.phone ?? ''}
          helper="The courier calls this before delivery."
          {...(errors['phone'] === undefined ? {} : { error: errors['phone'] })}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className="mb-1 font-display text-heading-sm text-text-heading">
          Delivery address
        </legend>

        {/*
          `autoComplete` on every field, and the exact tokens rather than
          approximations. This is what lets a phone fill the whole block in one
          tap — §19 makes mobile the default, and address entry on a phone is the
          slowest thing a customer does on this site.
        */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="firstName"
            name="firstName"
            label="First name"
            required
            autoComplete="given-name"
            defaultValue={address?.firstName ?? ''}
            {...(errors['firstName'] === undefined ? {} : { error: errors['firstName'] })}
          />
          <Field
            id="lastName"
            name="lastName"
            label="Last name"
            required
            autoComplete="family-name"
            defaultValue={address?.lastName ?? ''}
            {...(errors['lastName'] === undefined ? {} : { error: errors['lastName'] })}
          />
        </div>

        <Field
          id="line1"
          name="line1"
          label="Flat, house number and street"
          required
          autoComplete="address-line1"
          defaultValue={address?.line1 ?? ''}
          {...(errors['line1'] === undefined ? {} : { error: errors['line1'] })}
        />

        <Field
          id="line2"
          name="line2"
          label="Area, landmark"
          autoComplete="address-line2"
          defaultValue={address?.line2 ?? ''}
          helper="Optional, but a landmark helps the courier find you."
          {...(errors['line2'] === undefined ? {} : { error: errors['line2'] })}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            id="city"
            name="city"
            label="Town or city"
            required
            autoComplete="address-level2"
            defaultValue={address?.city ?? ''}
            {...(errors['city'] === undefined ? {} : { error: errors['city'] })}
          />
          <Field
            id="province"
            name="province"
            label="State"
            required
            autoComplete="address-level1"
            defaultValue={address?.province ?? ''}
            {...(errors['province'] === undefined ? {} : { error: errors['province'] })}
          />
          <Field
            id="postalCode"
            name="postalCode"
            label="Pincode"
            required
            autoComplete="postal-code"
            inputMode="numeric"
            maxLength={6}
            defaultValue={address?.postalCode ?? ''}
            {...(errors['postalCode'] === undefined ? {} : { error: errors['postalCode'] })}
          />
        </div>

        {/*
          India only (§1), stated rather than offered as a select with one
          option — a control that can only be got wrong is worse than a sentence.
        */}
        <p className="font-body text-body-sm text-text-muted">
          We deliver within India.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 font-display text-heading-sm text-text-heading">
          Delivery and payment
        </legend>

        {shippingOptions.length === 0 ? (
          /*
           * No options yet. Medusa filters shipping options by destination, so
           * an empty list before an address is entered is normal rather than an
           * error — and the action re-asks once the address is set. Saying so is
           * better than an empty box the customer thinks is broken.
           */
          <p className="font-body text-body-sm text-text-muted">
            Delivery is confirmed against your pincode when you place the order.
          </p>
        ) : (
          <div role="radiogroup" aria-label="Delivery method" className="flex flex-col gap-2">
            {shippingOptions.map((option, index) => (
              <label
                key={option.id}
                className="flex min-h-[var(--tmm-target-recommended)] cursor-pointer items-center justify-between gap-3 rounded-md border border-border-subtle bg-surface-card px-3 py-2 font-body text-body-md has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-amber-deep"
              >
                <span className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="shippingOptionId"
                    value={option.id}
                    defaultChecked={
                      selectedShippingOptionId === undefined
                        ? index === 0
                        : selectedShippingOptionId === option.id
                    }
                    className="accent-brand-amber-deep"
                  />
                  <span className="text-text-body">{option.name}</span>
                </span>
                <span className="text-text-heading">
                  {option.amountMinor === 0
                    ? 'Free'
                    : formatMoney(option.amountMinor, currency)}
                </span>
              </label>
            ))}
          </div>
        )}

        {/*
          Payment, stated plainly.

          §18.2's Razorpay work (UPI, cards, net banking) and §20.1's COD rules
          by value and pincode are both roadmap E7/S4 and neither exists yet.
          What exists is an order placed and confirmed by hand. Saying that is
          not a limitation to hide — a customer who expects a payment page and
          gets none has been misled, and §43.3 is explicit that nothing may move
          an order out of `pending_payment` except a verified payment webhook.
        */}
        <div className="rounded-md border border-border-subtle bg-surface-card p-3">
          <p className="font-body text-body-md text-text-heading">Pay on delivery</p>
          <p className="mt-1 font-body text-body-sm text-text-muted">
            We confirm your order by phone or WhatsApp and take payment when it arrives.
            Online payment is coming shortly.
          </p>
        </div>
      </fieldset>

      {state.status === 'error' && state.message !== undefined ? (
        /*
         * `role="alert"` so it is announced when it appears, unlike the per-field
         * messages, which the customer reaches by moving through the form. One
         * summary and many field errors is the pattern; two announcements of the
         * same thing is not.
         */
        <p
          role="alert"
          className="rounded-md border border-state-error px-3 py-2 font-body text-body-md text-state-error"
        >
          {state.message}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button type="submit" variant="primary" size="lg" disabled={pending} class="w-full">
          {pending
            ? 'Placing your order…'
            : `Place order · ${formatMoney(totalMinor, currency)}`}
        </Button>

        {/*
          The amount is on the button. A customer should never have to scroll
          back up to check what they are about to commit to — and on a phone the
          summary is above the fold only at the start of the form.
        */}
        <p className="text-center font-body text-body-sm text-text-muted">
          By placing this order you agree to our{' '}
          <a href="/terms" className="underline hover:text-text-heading">
            terms
          </a>{' '}
          and{' '}
          <a href="/refunds" className="underline hover:text-text-heading">
            cancellation policy
          </a>
          .
        </p>
      </div>
    </form>
  );
}
