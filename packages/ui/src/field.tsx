/**
 * The Melted Muse — Form field (§5.4)
 *
 * "Label above, helper text, inline validation, error message tied to the input
 *  for screen readers."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE LAST CLAUSE IS THE WHOLE COMPONENT
 *
 * "Tied to the input for screen readers" is the requirement almost every
 * hand-rolled field fails. A red border and a message rendered beside the input
 * are, to a screen-reader user, an unlabelled control and an unrelated sentence
 * somewhere on the page.
 *
 * Three things make the tie real, and all three are structural here:
 *   • `aria-describedby` naming the helper and the error, so both are announced
 *     when focus lands on the control
 *   • `aria-invalid`, so the control announces itself as in error rather than
 *     relying on the message being noticed
 *   • `role="alert"` on the error, so a validation failure is announced when it
 *     appears rather than only on next focus
 *
 * §33.2 adds the rule this component exists to honour: an error must state the
 * problem AND the remedy. "Invalid" is not an error message.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY `id` IS REQUIRED RATHER THAN GENERATED
 *
 * `useId` would be tidier, and it would make this a client component — §25.1
 * requires server-rendered HTML and §29.2 budgets the JavaScript. A required
 * `id` keeps the field renderable on the server at no cost to the caller.
 *
 * @see §5.4  Component library
 * @see §33.1 WCAG 2.2 AA — labels, focus, error identification
 * @see §33.2 Errors state the problem and the remedy
 */

import type { InputHTMLAttributes, ReactNode } from 'react';

import { cx } from './class-names.ts';

export interface FieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id' | 'required'> {
  /** Required — it ties the label, helper and error to the control. */
  readonly id: string;
  /** Visible label. §5.4 places it above the input; it is never a placeholder. */
  readonly label: ReactNode;
  /** Guidance shown before anything goes wrong. */
  readonly helper?: ReactNode;
  /**
   * The error message. Its presence is what puts the field in the error state —
   * there is no separate `invalid` prop to fall out of sync with it.
   *
   * §33.2: state the problem and the remedy. "Enter a 6-digit pincode", not
   * "Invalid pincode".
   */
  readonly error?: ReactNode;
  readonly required?: boolean;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const INPUT_BASE = cx(
  'w-full rounded-sm bg-surface-card',
  'min-h-[var(--tmm-target-recommended)]',
  'px-3 font-body text-body-md text-text-body',
  'border transition-colors ease-movement',
  'duration-[var(--tmm-duration-micro)]',
  'motion-reduce:transition-none',
  'placeholder:text-text-muted',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
  'disabled:cursor-not-allowed disabled:opacity-60',
);

export function Field({
  id,
  label,
  helper,
  error,
  required = false,
  class: extraClass,
  ...rest
}: FieldProps) {
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const invalid = error !== undefined && error !== null && error !== false;

  /**
   * Only ids that actually exist are referenced. `aria-describedby` pointing at
   * a missing element is silently dropped by some screen readers and read as
   * empty by others — either way the helper text is lost.
   */
  const describedBy = cx(helper ? helperId : undefined, invalid ? errorId : undefined);

  return (
    <div className={cx('flex flex-col gap-1', extraClass)}>
      <label htmlFor={id} className="font-body text-body-sm font-medium text-text-heading">
        {label}
        {/*
          The asterisk is decorative; `required` on the input is what assistive
          technology announces. Marking it aria-hidden avoids "asterisk" being
          read aloud after the field has already announced itself as required.
        */}
        {required ? (
          <span aria-hidden="true" className="text-state-error">
            {' *'}
          </span>
        ) : null}
      </label>

      <input
        {...rest}
        id={id}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        className={cx(
          INPUT_BASE,
          invalid ? 'border-state-error' : 'border-border-subtle',
        )}
      />

      {helper ? (
        <span id={helperId} className="font-body text-body-sm text-text-muted">
          {helper}
        </span>
      ) : null}

      {/*
        `role="alert"` announces the message when it appears. Without it a
        validation failure is silent until the user happens to refocus the field.
      */}
      {invalid ? (
        <span id={errorId} role="alert" className="font-body text-body-sm text-state-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}
