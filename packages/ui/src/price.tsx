/**
 * The Melted Muse — Price display (§5.4)
 *
 * "Current price, strikethrough compare-at, per-unit hint for bundles,
 *  tax-inclusive note."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * MONEY IS AN INTEGER IN MINOR UNITS. THERE IS NO OPTION.
 *
 * Every amount this component accepts is paise, as an integer, with an explicit
 * currency — TECHNICAL_ARCHITECTURE.md §5.6 and §43.4 both state it, and this is
 * the component where the rule is most likely to be broken, because a designer
 * thinks in rupees and a `number` prop happily accepts `1499.5`.
 *
 * So the props are named `…Minor`, a non-integer throws in development, and the
 * single division by 100 happens at the display boundary and nowhere else. A
 * float never enters the system; it only ever leaves it, formatted.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * TABULAR FIGURES ARE NOT DECORATION
 *
 * §5.2: "Prices, quantities, order numbers, countdowns — so digits do not shift
 * width as they change." A price that reflows as a quantity stepper increments
 * is the jitter §29.1's CLS budget is about.
 *
 * @see §5.2  Numerals — tabular figures
 * @see §5.4  Component library
 * @see §43.4 Money is an integer in minor units with an explicit currency
 */

import type { ReactNode } from 'react';

import { cx } from './class-names.ts';
import { formatMoney, type Currency } from './money.ts';

export interface PriceProps {
  /** The current price, in paise. Must be an integer. */
  readonly amountMinor: number;
  readonly currency?: Currency;
  /**
   * The struck-through "was" price, in paise. Omitted when there is no
   * reduction — never passed equal to `amountMinor` to force a fake saving,
   * which §6.1 forbids ("no manufactured urgency, no fake scarcity").
   */
  readonly compareAtMinor?: number;
  /** e.g. "per candle" on a bundle (§21.3). */
  readonly perUnitLabel?: string;
  /** e.g. "Inclusive of all taxes". Rendered quietly beneath. */
  readonly taxNote?: ReactNode;
  readonly size?: 'sm' | 'md' | 'lg';
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const SIZE: Readonly<Record<NonNullable<PriceProps['size']>, string>> = {
  sm: 'text-body-sm',
  md: 'text-body-md',
  lg: 'text-heading-sm',
};

export function Price({
  amountMinor,
  currency = 'INR',
  compareAtMinor,
  perUnitLabel,
  taxNote,
  size = 'md',
  class: extraClass,
}: PriceProps) {
  const showCompareAt = compareAtMinor !== undefined && compareAtMinor > amountMinor;

  return (
    <span className={cx('inline-flex flex-col gap-1 font-body tabular-nums', extraClass)}>
      <span className="inline-flex items-baseline gap-2">
        <span className={cx('font-medium text-text-heading', SIZE[size])}>
          {formatMoney(amountMinor, currency)}
        </span>

        {/*
          `<s>` rather than a line-through class: the strikethrough must survive
          into the accessibility tree, and a CSS decoration does not. §5.5's
          "never signal with colour alone" applies to a reduction too — the
          semantics carry it, not the styling.
        */}
        {showCompareAt ? (
          <s className="text-body-sm text-text-muted">
            <span className="sr-only">Was </span>
            {formatMoney(compareAtMinor, currency)}
          </s>
        ) : null}
      </span>

      {perUnitLabel ? (
        <span className="text-body-sm text-text-muted">{perUnitLabel}</span>
      ) : null}

      {taxNote ? <span className="text-body-sm text-text-muted">{taxNote}</span> : null}
    </span>
  );
}
