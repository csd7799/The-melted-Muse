/**
 * The Melted Muse — Quantity stepper (§5.4)
 *
 * "Minimum 44×44px touch targets; respects stock limits and per-order maximums."
 *
 * NO VALUE IS AUTHORED IN THIS FILE. Every colour, radius, duration and target
 * size is a Tailwind utility resolving to a `--tmm-*` custom property, or a
 * `var()` reference to one (§5.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NOT `<input type="number">`
 *
 * A number input brings native spinners that are far below 44×44 and cannot be
 * resized, accepts `e`, `+` and `-` as valid keystrokes, and on several mobile
 * browsers silently discards the value on a scroll gesture over the field. The
 * §5.4 requirement is a stepper with real touch targets, which is what the two
 * buttons are for; the field itself is text with a numeric keypad hint.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §5.4  Component library
 * @see §19   Mobile — 44×44 touch targets (ruling C4)
 * @see §33.1 WCAG 2.2 AA — focus-visible, keyboard operation, live regions
 * @see §33.2 A limit states the problem AND the remedy
 */

import { useId, useState, type ChangeEvent } from 'react';

import { cx } from './class-names.ts';
import { atMaximum, atMinimum, clampQuantity, type QuantityLimits } from './quantity.ts';

export interface QuantityStepperProps extends QuantityLimits {
  /** The current quantity. This component is controlled. */
  readonly value: number;
  /** Called with an already-clamped, legal quantity. */
  readonly onChange: (value: number) => void;
  /**
   * Names the group for assistive technology — "Quantity, Vanilla Amber candle".
   * A page listing six products otherwise presents six identical "Quantity"
   * controls with nothing to tell them apart.
   */
  readonly label?: string;
  readonly disabled?: boolean;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/**
 * A stepper button.
 *
 * `min-w`/`min-h` read the target token directly rather than a Tailwind step, so
 * the house 44×44 standard cannot drift from `target.recommended` in `tokens.ts`.
 */
const STEP_BUTTON = cx(
  'inline-flex items-center justify-center',
  'min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)]',
  'rounded-md border border-border-subtle bg-surface-card',
  'text-text-heading',
  'transition-colors ease-movement duration-[var(--tmm-duration-micro)]',
  'motion-reduce:transition-none',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
  'hover:bg-border-subtle',
  'disabled:cursor-not-allowed disabled:opacity-60',
);

const FIELD = cx(
  'min-h-[var(--tmm-target-recommended)] w-16',
  'rounded-md border border-border-subtle bg-surface-card',
  'text-center font-body text-body-md text-text-body',
  'tabular-nums',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
  'disabled:cursor-not-allowed disabled:opacity-60',
);

/** Compose the wrapper classes. Exported for the same reason `buttonClasses` is. */
export function quantityStepperClasses(extra?: string): string {
  return cx('inline-flex items-center gap-2', extra);
}

export function QuantityStepper({
  value,
  onChange,
  label = 'Quantity',
  disabled = false,
  class: extraClass,
  ...limits
}: QuantityStepperProps) {
  /**
   * The last clamp message, announced politely.
   *
   * §33.2: a customer who types 99 and sees the field snap to 4 has been told
   * nothing. The live region is what turns a silent correction into an
   * explanation — and it is `polite`, not `assertive`, because this interrupts
   * nothing the customer is currently doing (§33.1).
   */
  const [notice, setNotice] = useState<string | null>(null);
  const noticeId = useId();

  function commit(requested: number): void {
    const result = clampQuantity(requested, limits);
    setNotice(result.message);
    if (result.value !== value) {
      onChange(result.value);
    }
  }

  function handleField(event: ChangeEvent<HTMLInputElement>): void {
    const digits = event.target.value.replace(/[^0-9]/gu, '');
    /**
     * An empty field is a keystroke on the way to another number, not a request
     * for zero. Clamping it immediately would fight the customer's typing.
     */
    if (digits === '') {
      return;
    }
    commit(Number(digits));
  }

  const lowest = atMinimum(value, limits);
  const highest = atMaximum(value, limits);

  return (
    <div className={quantityStepperClasses(extraClass)} role="group" aria-label={label}>
      <button
        type="button"
        className={STEP_BUTTON}
        onClick={() => commit(value - 1)}
        disabled={disabled || lowest}
        /* §5.5 — never signal with colour alone: the state is in the accessible
           name and the disabled semantics, not only in the reduced opacity. */
        aria-label={`Decrease ${label.toLowerCase()}`}
      >
        <span aria-hidden="true">−</span>
      </button>

      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        className={FIELD}
        value={String(value)}
        onChange={handleField}
        disabled={disabled}
        aria-label={label}
        aria-describedby={notice === null ? undefined : noticeId}
      />

      <button
        type="button"
        className={STEP_BUTTON}
        onClick={() => commit(value + 1)}
        disabled={disabled || highest}
        aria-label={`Increase ${label.toLowerCase()}`}
      >
        <span aria-hidden="true">+</span>
      </button>

      {/*
        Always rendered, never conditionally mounted. A live region inserted at
        the moment it gains content is frequently not announced at all — the
        assistive technology has to be observing the node before the text
        arrives. This is the single most common way a correct-looking live
        region silently does nothing.
      */}
      <span id={noticeId} role="status" aria-live="polite" className="sr-only">
        {notice ?? ''}
      </span>
    </div>
  );
}
