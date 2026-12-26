'use client';

import { useActionState } from 'react';

import { Badge } from '@tmm/ui/badge';
import { Button, buttonClasses } from '@tmm/ui/button';
import { QuantityStepper } from '@tmm/ui/quantity-stepper';

import { addToCart, type AddToCartState } from '@/features/cart/actions.ts';
import type { Availability, VariantGroup } from '@/lib/catalogue/product-view.ts';
import { CART_PATH } from '@/lib/url/routes.ts';

import { selectionLabel, useProductSelection } from '../selection-context.tsx';
import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 7 — Add to cart (§12.1).
 *
 * "Sticky on mobile once the primary button scrolls out of view. Shows stock
 *  state."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO BUTTONS, ONE OF WHICH IS HIDDEN FROM ASSISTIVE TECHNOLOGY
 *
 * §12.1's sticky bar is a second control for the same action. Rendered naively
 * that is two "Add to cart" buttons in the tab order and two in a screen
 * reader's forms list, on a page that has exactly one primary action.
 *
 * So the sticky bar is `aria-hidden` and its button is removed from the tab
 * order. It exists for a pointer user who has scrolled; a keyboard user reaches
 * the real button in document order, and a screen-reader user hears it once.
 * This is the standard failure of a sticky CTA and it is worth the two extra
 * attributes.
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

export interface AddToCartProps {
  readonly productSlug: string;
  readonly productName: string;
  readonly availability: Availability;
  readonly stockRemaining?: number;
  readonly groups: readonly VariantGroup[];
}

export function AddToCart({
  productSlug,
  productName,
  availability,
  stockRemaining,
  groups,
}: AddToCartProps) {
  const { values, quantity, setQuantity } = useProductSelection();
  const [state, formAction, pending] = useActionState<AddToCartState, FormData>(addToCart, {});

  const sellable = availability !== 'outOfStock';
  const chosen = selectionLabel(groups, values);
  const badge = AVAILABILITY_LABEL[availability];

  /*
   * The accessible name says what is being added, because the sticky bar and the
   * related-products rail below both put several "Add to cart" controls on one
   * page. "Add to cart" alone is ambiguous the moment there is more than one.
   */
  const actionLabel = chosen === '' ? `Add ${productName} to cart` : `Add ${productName}, ${chosen}, to cart`;

  return (
    <>
      <ZoneSection id="add-to-cart" heading="Add to cart" headingHidden>
        <div className="flex flex-col gap-3">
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

          <form id="add-to-cart-form" action={formAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="slug" value={productSlug} />
            <input type="hidden" name="productName" value={productName} />
            <input type="hidden" name="quantity" value={quantity} />
            {chosen === '' ? null : <input type="hidden" name="variantLabel" value={chosen} />}

            <QuantityStepper
              value={quantity}
              onChange={setQuantity}
              label={`Quantity, ${productName}`}
              disabled={!sellable}
              {...(stockRemaining === undefined ? {} : { stock: stockRemaining })}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={!sellable}
              loading={pending}
              loadingLabel="Adding"
              aria-label={actionLabel}
              class="min-w-[10rem] flex-1 sm:flex-none"
            >
              {sellable ? 'Add to cart' : 'Out of stock'}
            </Button>
          </form>

          {state.status === 'added' ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-strong bg-surface-card p-3"
            >
              <p className="font-body text-body-sm text-text-heading">
                Added {state.quantity} × {state.productName} ({state.cartCount} in bag)
              </p>
              <a href={CART_PATH} className={buttonClasses('secondary', 'sm')}>
                View bag & checkout →
              </a>
            </div>
          ) : state.status === 'error' ? (
            <p role="alert" className="font-body text-body-sm text-state-error">
              {state.message}
            </p>
          ) : null}

          {sellable ? null : (
            // §33.2 — state the remedy, not only the problem.
            <p className="font-body text-body-sm text-text-muted">
              Tell us your email on the contact page and we will let you know the day it is back.
            </p>
          )}
        </div>
      </ZoneSection>

      {/*
        The sticky bar. Hidden from assistive technology because it duplicates
        the control above — see the header note.
      */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface-card/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-raised backdrop-blur-sm sm:hidden"
      >
        <span className="min-w-0 font-body text-body-sm text-text-muted">
          <span className="block truncate text-text-heading">{productName}</span>
          {chosen === '' ? null : <span className="block truncate">{chosen}</span>}
        </span>
        {state.status === 'added' ? (
          <a href={CART_PATH} tabIndex={-1} className={buttonClasses('primary', 'md')}>
            View bag ({state.cartCount})
          </a>
        ) : (
          <Button
            type="submit"
            form="add-to-cart-form"
            variant="primary"
            size="md"
            disabled={!sellable}
            loading={pending}
            loadingLabel="Adding"
            tabIndex={-1}
          >
            {sellable ? 'Add to cart' : 'Out of stock'}
          </Button>
        )}
      </div>
    </>
  );
}
