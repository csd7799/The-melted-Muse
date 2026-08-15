import { formatMoney, type Currency } from '@tmm/ui/money';

import { freeShippingProgress } from './totals.ts';

/**
 * §18.1 — "free-shipping progress. 'Add ₹250 more for free shipping' reliably
 * lifts average order value and is trivial to build."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A `<progress>` ELEMENT, NOT A DIV WITH A WIDTH
 *
 * The native element carries its own role, its own value and its own maximum, so
 * a screen reader announces "42%" without any ARIA being written. A styled
 * `<div>` needs `role="progressbar"`, `aria-valuenow`, `aria-valuemin` and
 * `aria-valuemax` to say the same thing, and it needs them to stay in step with
 * the inline width — two places for one number.
 *
 * The percentage is not the message, though, so the element is `aria-hidden` and
 * the sentence beside it is what is announced. "Add ₹250 more for free
 * shipping" is actionable; "42 percent" is not, and hearing both is worse than
 * hearing one.
 *
 * NO MOTION ON THE FILL
 *
 * §5.3a's vocabulary has no entry for a bar that grows, and a transition here
 * animates on every server render — including the first, where nothing changed.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface FreeShippingBarProps {
  readonly subtotalMinor: number;
  readonly currency: Currency;
}

export function FreeShippingBar({ subtotalMinor, currency }: FreeShippingBarProps) {
  const progress = freeShippingProgress(subtotalMinor);

  return (
    <div className="rounded-md border border-border-subtle bg-surface-card p-4">
      <p className="font-body text-body-sm text-text-body">
        {progress.qualified ? (
          <>
            {/*
              §5.5 — never signal with colour alone. The tick is decoration on
              top of a sentence that already says what happened.
            */}
            <span aria-hidden="true" className="text-state-success">
              ✓{' '}
            </span>
            <strong className="text-text-heading">Delivery is on us.</strong> This order qualifies
            for free delivery anywhere in India.
          </>
        ) : (
          <>
            Add{' '}
            <strong className="text-text-heading">
              {formatMoney(progress.remainingMinor, currency)}
            </strong>{' '}
            more for free delivery.
          </>
        )}
      </p>

      <progress
        aria-hidden="true"
        value={progress.fraction}
        max={1}
        className="mt-3 h-1 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand-amber-deep [&::-webkit-progress-bar]:bg-border-subtle [&::-webkit-progress-value]:bg-brand-amber-deep"
      >
        {/* Fallback text for a browser with no <progress> support. */}
        {Math.round(progress.fraction * 100)}%
      </progress>
    </div>
  );
}
