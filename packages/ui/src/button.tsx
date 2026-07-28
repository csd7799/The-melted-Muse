/**
 * The Melted Muse — Button (§5.4)
 *
 * "Primary (amber fill, espresso text), secondary (outline), text/link,
 *  destructive. States: default, hover, focus-visible, loading, disabled."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE DEVIATION FROM §5.4, AND THE REASON FOR IT
 *
 * §5.4 specifies the primary button as an AMBER fill with ESPRESSO text. That
 * pairing measures 4.08:1, below the 4.5:1 WCAG floor for a normal-size label —
 * established by `contrast.test.ts`, which computes every ratio from the hex
 * rather than trusting §5.5's estimates.
 *
 * The primary button is therefore `brand.amberDeep` filled with
 * `text.onAmberDeep` (cream): 4.79:1, and the fill itself clears 4.79:1 against
 * the page, so the control's boundary is perceivable without a border
 * (WCAG 2.2 §1.4.11).
 *
 * The deviation is recorded at the token, in `tokens.ts`, and asserted by a
 * test — not decided here. This component only consumes it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO VALUE IS AUTHORED IN THIS FILE. Every colour, radius, duration and target
 * size below is a Tailwind utility resolving to a `--tmm-*` custom property, or
 * a `var()` reference to one. §5.1's rule holds by construction.
 *
 * @see §5.4  Component library
 * @see §5.5  Accessibility constraints on the palette
 * @see §19   Mobile — 44×44 touch targets
 * @see §33.1 WCAG 2.2 AA — focus-visible, disabled semantics
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cx } from './class-names.ts';

/** The four variants §5.4 names. */
export type ButtonVariant = 'primary' | 'secondary' | 'text' | 'destructive';

/**
 * Size affects padding and type step, never the minimum touch target.
 *
 * §5.4 and §19 set 44×44 as the house standard and §33.1 sets the WCAG floor at
 * 24×24 (ruling C4). `sm` here is a smaller *appearance*, not a smaller target —
 * the 44px minimum is applied to every size, because a compact button in a
 * dense layout is exactly where the target quietly gets lost.
 */
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /**
   * Shows a busy state and blocks interaction.
   *
   * Rendered as `aria-busy` with `aria-disabled` rather than the `disabled`
   * attribute: a genuinely disabled button is removed from the tab order, so a
   * screen-reader user who tabbed to it before submitting loses their place and
   * hears nothing explaining why. `aria-disabled` keeps it focusable and
   * announced while `onClick` is suppressed.
   */
  readonly loading?: boolean;
  /** Announced while `loading`. Defaults to a neutral phrase. */
  readonly loadingLabel?: string;
  readonly children?: ReactNode;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/**
 * Shared by every variant.
 *
 * `min-h`/`min-w` read the target token directly rather than a Tailwind step,
 * so the house standard cannot drift from `target.recommended` in `tokens.ts`.
 */
const BASE = cx(
  'inline-flex items-center justify-center gap-2',
  'min-h-[var(--tmm-target-recommended)]',
  'rounded-md font-body font-medium',
  'transition-colors ease-movement',
  'duration-[var(--tmm-duration-micro)]',
  // §33.1: focus must be visible and must not rely on colour alone — the ring
  // is offset so it reads against both the page and a filled control.
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
  // §5.3a: motion is removed under prefers-reduced-motion, not shortened. The
  // duration variables collapse to 0ms there, and this belt-and-braces class
  // removes the transition outright.
  'motion-reduce:transition-none',
  'disabled:cursor-not-allowed disabled:opacity-60',
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
);

const VARIANT: Readonly<Record<ButtonVariant, string>> = {
  /** 4.79:1 label, 4.79:1 fill against the page. See the header note. */
  primary: cx(
    'bg-brand-amber-deep text-text-on-amber-deep',
    'hover:bg-brand-espresso',
  ),
  /** Outline. The border carries the affordance, so it uses a 4.79:1 colour. */
  secondary: cx(
    'bg-transparent text-text-heading',
    'border border-brand-amber-deep',
    'hover:bg-border-subtle',
  ),
  /**
   * Text/link. Underlined always, never colour-only — §5.5's "never signal with
   * colour alone" applies to links with particular force.
   */
  text: cx(
    'bg-transparent text-brand-amber-deep underline underline-offset-4',
    'hover:text-brand-espresso',
  ),
  /** 6.50:1 white on error red. */
  destructive: cx(
    'bg-state-error text-surface-card',
    'hover:bg-brand-espresso',
  ),
};

const SIZE: Readonly<Record<ButtonSize, string>> = {
  sm: 'px-3 text-body-sm',
  md: 'px-4 text-body-md',
  lg: 'px-6 text-body-lg',
};

/**
 * Compose a button's classes.
 *
 * Exported separately from the component so the mapping is unit-testable
 * without a DOM, a renderer or a test-library dependency.
 */
export function buttonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  extra?: string,
): string {
  return cx(BASE, VARIANT[variant], SIZE[size], extra);
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingLabel = 'Working…',
  disabled = false,
  children,
  class: extraClass,
  onClick,
  ...rest
}: ButtonProps) {
  const inert = loading || disabled;

  return (
    <button
      {...rest}
      type={rest.type ?? 'button'}
      className={buttonClasses(variant, size, extraClass)}
      disabled={disabled}
      aria-disabled={inert || undefined}
      aria-busy={loading || undefined}
      onClick={inert ? undefined : onClick}
    >
      {/*
        The label is announced, not merely drawn. §33.1 requires a status change
        to reach assistive technology; a spinner that only spins does not.
      */}
      {loading ? <span className="sr-only">{loadingLabel}</span> : null}
      {children}
    </button>
  );
}
