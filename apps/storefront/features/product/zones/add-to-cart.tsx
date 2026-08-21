'use client';

import { useActionState, useEffect, useState } from 'react';

import { Badge } from '@tmm/ui/badge';
import { Button } from '@tmm/ui/button';
import { QuantityStepper } from '@tmm/ui/quantity-stepper';
import { Toast, ToastProvider } from '@tmm/ui/toast';

import { IDLE } from '@/lib/cart/action-state.ts';
import { addToCartAction } from '@/lib/cart/actions.ts';
import type {
  Availability,
  ProductVariantRef,
  VariantGroup,
} from '@/lib/catalogue/product-view.ts';

import { matchVariant } from '../match-variant.ts';
import { selectionLabel, useProductSelection } from '../selection-context.tsx';
import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 7 — Add to cart (§12.1, roadmap E7).
 *
 * "Sticky on mobile once the primary button scrolls out of view. Shows stock
 *  state."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT IS A `<form>`, AND THAT IS THE WHOLE DESIGN
 *
 * The zone posts to `addToCartAction` — a server action — rather than calling a
 * client-side cart store. Three things follow:
 *
 *   - **It works before the JavaScript does.** A real form with a real action
 *     submits on a phone whose bundle is still arriving. §19 makes mobile the
 *     default and §29.2 budgets the bytes; the interactive version is the
 *     enhancement, not the mechanism.
 *   - **No price is submitted.** The form carries a variant id and a quantity.
 *     §27.2 calls a client-supplied price "the single most commonly exploited
 *     weakness" — there is no field here to exploit.
 *   - **There is no cart state in React.** The header count and the cart page
 *     re-render from the server after `revalidatePath`, so the number in the
 *     header cannot disagree with the cart behind it.
 *
 * RESOLVING THE SELECTION TO A VARIANT
 *
 * §12.1's Variants zone deals in option *values* — "350 g", "Amber glass" —
 * because that is what a customer picks. Medusa's cart deals in variant ids.
 * `matchVariant` is the join, and it is done here rather than on the server so
 * that choosing an option can update the price and the button in the same frame
 * it is clicked, with no round trip.
 *
 * TWO BUTTONS, ONE OF WHICH IS HIDDEN FROM ASSISTIVE TECHNOLOGY
 *
 * §12.1's sticky bar is a second control for the same action. Rendered naively
 * that is two "Add to cart" buttons in the tab order and two in a screen
 * reader's forms list, on a page that has exactly one primary action.
 *
 * So the sticky bar is `aria-hidden` and its button is removed from the tab
 * order. It exists for a pointer user who has scrolled; a keyboard user reaches
 * the real button in document order, and a screen-reader user hears it once.
 * Both buttons submit the same form by `form=` id, so the duplicate is a second
 * trigger rather than a second copy of the state.
 *
 * The bar is `sm:hidden` — §12.1 says *on mobile*. On desktop the zone is in
 * view beside the gallery and a fixed bar would only cover content.
 *
 * STOCK STATE IS SHOWN, NOT IMPLIED BY A DISABLED BUTTON
 *
 * §5.5: never signal with colour alone, and a greyed-out button is exactly that
 * plus a mystery. The badge names the condition, and `madeToOrder` is not
 * treated as a degraded `outOfStock` — §21.3's personalised lines are always
 * made to order, and saying so is a promise about the date rather than an
 * apology.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const AVAILABILITY_LABEL: Readonly<Record<Availability, string | null>> = {
  inStock: null,
  lowStock: 'Low stock',
  outOfStock: 'Out of stock',
  madeToOrder: 'Made to order',
};

const FORM_ID = 'add-to-cart-form';

export interface AddToCartProps {
  readonly productName: string;
  readonly availability: Availability;
  readonly stockRemaining?: number;
  readonly groups: readonly VariantGroup[];
  readonly variants: readonly ProductVariantRef[];
}

export function AddToCart({
  productName,
  availability,
  stockRemaining,
  groups,
  variants,
}: AddToCartProps) {
  const { values, quantity, setQuantity } = useProductSelection();
  const [state, formAction, pending] = useActionState(addToCartAction, IDLE);
  const [toastOpen, setToastOpen] = useState(false);

  const selected = matchVariant(variants, values);
  const chosen = selectionLabel(groups, values);
  const badge = AVAILABILITY_LABEL[availability];

  /*
   * Sellable means all three: the product is not out of stock, the chosen
   * combination resolves to a variant, and that variant is itself available.
   * §5.4's "unavailable combinations disabled with a reason" lives in the
   * Variants zone; this is the same fact reaching the button.
   */
  const sellable =
    availability !== 'outOfStock' && selected !== undefined && selected.available;

  /*
   * The toast opens on a *result*, not on the click. Opening it optimistically
   * would announce "Added to your cart" for an add that then failed on stock —
   * the one lie a cart must not tell.
   */
  useEffect(() => {
    if (state.status !== 'idle') setToastOpen(true);
  }, [state]);

  const actionLabel =
    chosen === '' ? `Add ${productName} to cart` : `Add ${productName}, ${chosen}, to cart`;

  /* What the button says. Four states, each naming its own condition (§5.5). */
  const buttonLabel = pending
    ? 'Adding…'
    : availability === 'outOfStock'
      ? 'Out of stock'
      : selected === undefined
        ? 'Choose an option'
        : !selected.available
          ? 'Unavailable'
          : 'Add to cart';

  return (
    <>
      <ZoneSection id="add-to-cart" heading="Add to cart" headingHidden>
        <form id={FORM_ID} action={formAction} className="flex flex-col gap-3">
          {/*
            The two values the server needs, and nothing else. Hidden rather than
            in the action's closure so the form is a complete request on its own —
            which is what makes the no-JavaScript path work.
          */}
          <input type="hidden" name="variantId" value={selected?.id ?? ''} />
          <input type="hidden" name="quantity" value={quantity} />

          {badge === null ? null : (
            <div>
              <Badge tone={availability}>{badge}</Badge>
              {availability === 'lowStock' && stockRemaining !== undefined ? (
                /*
                 * A real count, not "Only a few left!". §6.1 forbids manufactured
                 * scarcity; a number that comes from the ledger is a fact, and a
                 * vague urgency phrase is the thing being forbidden.
                 */
                <span className="ml-2 font-body text-body-sm text-text-muted">
                  {stockRemaining} left
                </span>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <QuantityStepper
              value={quantity}
              onChange={setQuantity}
              label={`Quantity, ${productName}`}
              disabled={!sellable || pending}
              {...(stockRemaining === undefined ? {} : { stock: stockRemaining })}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={!sellable || pending}
              aria-label={actionLabel}
            >
              {buttonLabel}
            </Button>
          </div>

          {selected?.unavailableReason === undefined ? null : (
            // §5.4 — a disabled combination says why it is disabled.
            <p className="font-body text-body-sm text-text-muted">
              {selected.unavailableReason}
            </p>
          )}

          {availability === 'outOfStock' ? (
            // §33.2 — state the remedy, not only the problem.
            <p className="font-body text-body-sm text-text-muted">
              Tell us your email on the contact page and we will let you know the day it is back.
            </p>
          ) : null}
        </form>
      </ZoneSection>

      {/*
        The sticky bar. Hidden from assistive technology because it duplicates
        the control above — see the header note. `form={FORM_ID}` submits the
        form it is outside of, so there is one form and one set of values.
      */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface-card px-4 py-3 shadow-raised sm:hidden"
      >
        <span className="min-w-0 font-body text-body-sm text-text-muted">
          <span className="block truncate text-text-heading">{productName}</span>
          {chosen === '' ? null : <span className="block truncate">{chosen}</span>}
        </span>
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          size="md"
          disabled={!sellable || pending}
          tabIndex={-1}
        >
          {buttonLabel}
        </Button>
      </div>

      {/*
        The result, announced.

        `ToastProvider` sits here rather than in the root layout, and that is a
        real decision. Radix's `Toast` throws without a `Provider` ancestor, and
        the provider is a client component — hoisting it to `app/layout.tsx`
        would put a client boundary around every page on the site to serve the
        one zone that currently raises a toast. §29.2 budgets the JavaScript,
        and a provider in the layout is paid for on the home page and the
        journal too. It moves up the day a second zone needs one.

        §5.4's toast carries its tone as text as well as colour, and the action
        is a link to the cart — a real page, because §18.1 says the cart is one
        and a toast is not a route to anything.
      */}
      <ToastProvider>
        <Toast
          open={toastOpen}
          onOpenChange={setToastOpen}
          tone={state.status === 'error' ? 'error' : 'success'}
          title={state.status === 'error' ? 'Not added' : 'Added to your cart'}
          {...(state.message === undefined ? {} : { description: state.message })}
          {...(state.status === 'success'
            ? {
                action: (
                  <a
                    href="/cart"
                    className="rounded-md font-body text-body-sm font-medium text-text-heading underline outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                  >
                    View cart
                  </a>
                ),
              }
            : {})}
        />
      </ToastProvider>
    </>
  );
}
