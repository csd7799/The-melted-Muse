'use client';

import { useActionState } from 'react';

import { Button } from '@tmm/ui/button';

import { IDLE } from '@/lib/cart/action-state.ts';
import { removeLineAction, updateLineAction } from '@/lib/cart/actions.ts';

/**
 * The two controls on a cart line: change the quantity, or take it out (§18.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A SELECT AND A BUTTON, NOT THE PDP'S QUANTITY STEPPER
 *
 * `QuantityStepper` is right on a product page, where the customer is deciding
 * how many to buy and each press is cheap. In a cart every change is a server
 * round trip, and a stepper invites four presses where a select takes one — so
 * the stepper's affordance would generate three redundant writes and three
 * re-renders of the totals the customer is trying to read.
 *
 * The select also submits on change, so there is no "update" button to forget.
 * §33.1 is the reason there is still a real submit button behind it for the
 * no-JavaScript case: an `onChange` that only works with a bundle loaded is a
 * control that silently does nothing.
 *
 * WHY EACH CONTROL IS ITS OWN `<form>`
 *
 * Nested forms are invalid HTML, and one form with two submit buttons means
 * distinguishing them by which button was pressed — which breaks the moment a
 * customer presses Enter in the select. Two forms, two actions, no ambiguity.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * §18.1's cart ceiling.
 *
 * Ten, not ninety-nine. This is a small-batch gifting store (§6.1, §21.3); a
 * customer who genuinely wants forty candles is a corporate enquiry, which §9.1
 * gives its own top-level entry precisely so it does not go through this page.
 * The server's own limit stays higher — this is a sensible list length, not a
 * business rule, and putting a rule in a `<select>` is how it gets bypassed.
 */
const MAX_IN_SELECT = 10;

export interface CartLineControlsProps {
  readonly lineId: string;
  readonly quantity: number;
  readonly productName: string;
}

export function CartLineControls({ lineId, quantity, productName }: CartLineControlsProps) {
  const [updateState, updateAction, updating] = useActionState(updateLineAction, IDLE);
  const [removeState, removeAction, removing] = useActionState(removeLineAction, IDLE);

  const busy = updating || removing;
  const error =
    updateState.status === 'error'
      ? updateState.message
      : removeState.status === 'error'
        ? removeState.message
        : undefined;

  // A quantity above the select's range is still shown, rather than silently
  // snapping to 10 — the cart must never misreport what is in it.
  const options = Array.from({ length: MAX_IN_SELECT }, (_, index) => index + 1);
  if (!options.includes(quantity)) options.push(quantity);

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex items-center gap-2">
        <form action={updateAction} className="flex items-center gap-2">
          <input type="hidden" name="lineId" value={lineId} />

          <label
            htmlFor={`qty-${lineId}`}
            className="font-body text-body-sm text-text-muted"
          >
            Qty
          </label>

          <select
            id={`qty-${lineId}`}
            name="quantity"
            defaultValue={quantity}
            disabled={busy}
            aria-label={`Quantity, ${productName}`}
            /*
             * `requestSubmit`, not `submit`. The plain method skips validation
             * and, more importantly here, does not fire the submit event React
             * listens for — so the action never runs and the select appears to
             * do nothing.
             */
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            className={
              'min-h-[var(--tmm-target-recommended)] rounded-sm border border-border-subtle ' +
              'bg-surface-card px-2 font-body text-body-md text-text-body ' +
              'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
              'disabled:cursor-not-allowed disabled:opacity-60'
            }
          >
            {options
              .sort((a, b) => a - b)
              .map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </select>

          {/*
            The no-JavaScript path. `sr-only` rather than `hidden`, so it is
            reachable by keyboard and by a screen reader — removing it from the
            accessibility tree would leave those users with a select that only
            works via an event handler they cannot trigger.
          */}
          <button
            type="submit"
            className="sr-only focus:not-sr-only focus:rounded-md focus:bg-surface-card focus:px-3 focus:py-2 focus:shadow-raised"
          >
            Update quantity
          </button>
        </form>

        <form action={removeAction}>
          <input type="hidden" name="lineId" value={lineId} />
          <Button
            type="submit"
            variant="text"
            size="sm"
            disabled={busy}
            aria-label={`Remove ${productName} from your cart`}
          >
            {removing ? 'Removing…' : 'Remove'}
          </Button>
        </form>
      </div>

      {error === undefined ? null : (
        /*
         * Beside the line it belongs to, not in a page-level banner. A cart with
         * four lines and one stock problem must say which line — §33.2's
         * "state the problem and the remedy" is not satisfied by a message the
         * customer has to guess the subject of.
         */
        <p role="status" className="font-body text-body-sm text-state-error">
          {error}
        </p>
      )}
    </div>
  );
}
