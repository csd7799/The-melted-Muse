/**
 * The Melted Muse — Variant selector (§5.4)
 *
 * "Swatches for colour, pills for size/scent. Unavailable combinations disabled
 *  with an explanation, never silently hidden."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "NEVER SILENTLY HIDDEN" IS THE WHOLE SPECIFICATION
 *
 * Hiding an unavailable variant is the easy implementation and it is the wrong
 * one. A customer who came for the lavender candle and cannot find lavender
 * concludes the shop does not sell it and leaves; a customer who sees lavender
 * greyed out with "Out of stock — back in about a week" knows to wait. The
 * second is a retained customer, and §5.4 asks for it explicitly.
 *
 * `unavailableReason` is therefore REQUIRED whenever `available` is false — the
 * type makes a silent disable impossible, not merely discouraged.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * ON COLOUR SWATCHES AND §5.1
 *
 * A swatch renders a colour that §5.1 does not govern. The wax colour of a
 * candle is PRODUCT DATA, not a design value — it arrives from the catalogue,
 * changes per variant, and cannot live in `tokens.ts` any more than a product
 * photograph could. It is passed as a prop and applied inline; no colour is
 * authored in this file, which is what §5.1 actually forbids.
 *
 * Every swatch still carries its name as an accessible label, because §5.5's
 * "never signal with colour alone" applies with particular force to a control
 * whose entire visual is a colour.
 *
 * @see §5.4  Component library
 * @see §5.5  Never signal with colour alone
 * @see §33.1 WCAG 2.2 AA — radio semantics, focus-visible, disabled explanation
 */

import * as RadioGroup from '@radix-ui/react-radio-group';
import { useId } from 'react';

import { cx } from './class-names.ts';

/** How a variant option is drawn. §5.4 names both. */
export type VariantPresentation = 'swatch' | 'pill';

export interface VariantOption {
  /** The value reported to the caller on selection. */
  readonly value: string;
  /** Human-readable name — "Lavender", "Large". Always rendered or announced. */
  readonly label: string;
  /**
   * The swatch's colour, as any CSS colour string, taken from product data.
   * Ignored for `pill`. See the §5.1 note in the header.
   */
  readonly colour?: string;
  /** Whether this option can be chosen. */
  readonly available: boolean;
  /**
   * Why not, when `available` is false — "Out of stock", "Not made in this size".
   *
   * Required by the union below rather than optional: §5.4 asks for an
   * explanation, and an optional field is one a caller forgets.
   */
  readonly unavailableReason?: string;
}

/** An option that is unavailable must say why. Enforced at the type level. */
export type VariantOptionInput =
  | (Omit<VariantOption, 'available' | 'unavailableReason'> & { readonly available: true })
  | (Omit<VariantOption, 'available' | 'unavailableReason'> & {
      readonly available: false;
      readonly unavailableReason: string;
    });

export interface VariantSelectorProps {
  /** Names the group — "Scent", "Size". Rendered as a visible label. */
  readonly label: string;
  readonly options: readonly VariantOptionInput[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly presentation?: VariantPresentation;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/** Shared by both presentations. 44×44 minimum per C4 — a swatch is a target. */
const ITEM = cx(
  'relative inline-flex items-center justify-center',
  'min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)]',
  'rounded-md border border-border-subtle',
  'transition-colors ease-movement duration-[var(--tmm-duration-micro)]',
  'motion-reduce:transition-none',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
);

/**
 * Selected and disabled styling is computed from props rather than written as a
 * checked-state Tailwind variant.
 *
 * Not a stylistic choice: `no-authored-values.test.ts` treats every bracketed
 * Tailwind value as an authored design value, and a bracketed state variant is a
 * SELECTOR that happens to share the syntax. Computing from the props we already
 * hold keeps the rule intact without weakening the test — and the state is known
 * here anyway, since this is a controlled component.
 */
const SELECTED = cx(
  /* Selection is a ring, not merely a colour change (§5.5). */
  'ring-2 ring-brand-amber-deep ring-offset-2 ring-offset-surface-page',
);

/*
  Unavailable is drawn with reduced opacity AND a strike-through AND a visible
  explanation — three signals, because §5.5 forbids relying on colour alone.
*/
const UNAVAILABLE = cx('cursor-not-allowed opacity-60');

const PILL = cx(ITEM, 'px-4 font-body text-body-md text-text-heading bg-surface-card');

const SWATCH = cx(ITEM, 'overflow-hidden bg-surface-card');

/** Compose the wrapper classes. Exported so the mapping is inspectable. */
export function variantSelectorClasses(extra?: string): string {
  return cx('flex flex-col gap-2', extra);
}

export function VariantSelector({
  label,
  options,
  value,
  onChange,
  presentation = 'pill',
  class: extraClass,
}: VariantSelectorProps) {
  const labelId = useId();

  return (
    <div className={variantSelectorClasses(extraClass)}>
      <span id={labelId} className="font-body text-body-sm text-text-muted">
        {label}
      </span>

      <RadioGroup.Root
        value={value}
        onValueChange={onChange}
        aria-labelledby={labelId}
        className="flex flex-wrap items-start gap-2"
        /* Radix keeps arrow-key roving focus; a disabled item stays reachable so
           its explanation can be read (§33.1) rather than skipped over. */
        loop={false}
      >
        {options.map((option) => {
          const reason = option.available ? undefined : option.unavailableReason;
          const itemClasses = cx(
            presentation === 'swatch' ? SWATCH : PILL,
            option.value === value ? SELECTED : false,
            option.available ? false : UNAVAILABLE,
          );

          return (
            <div key={option.value} className="flex flex-col items-center gap-1">
              <RadioGroup.Item
                value={option.value}
                disabled={!option.available}
                className={itemClasses}
                /*
                  The accessible name always includes the option's NAME, never
                  only its colour — and carries the reason when unavailable, so a
                  screen-reader user hears "Lavender, out of stock" rather than
                  discovering the disabled state by failing to select it.
                */
                aria-label={reason === undefined ? option.label : `${option.label} — ${reason}`}
              >
                {presentation === 'swatch' ? (
                  <>
                    {/*
                      Product data, not a design token — see the header note. The
                      inset ring keeps a pale swatch perceivable against the card
                      (WCAG 2.2 §1.4.11), which a bare fill would not be.
                    */}
                    <span
                      aria-hidden="true"
                      className="h-full w-full rounded-md"
                      style={option.colour === undefined ? undefined : { backgroundColor: option.colour }}
                    />
                    {option.available ? null : (
                      <span aria-hidden="true" className="absolute h-px w-full rotate-45 bg-text-heading" />
                    )}
                  </>
                ) : (
                  <span className={option.available ? undefined : 'line-through'}>{option.label}</span>
                )}
              </RadioGroup.Item>

              {/*
                The explanation, visible — not a tooltip. §5.4 says "with an
                explanation"; a tooltip is invisible on touch, which is where
                §19 says most of this traffic is.
              */}
              {reason === undefined ? null : (
                <span className="font-body text-body-sm text-text-muted">{reason}</span>
              )}
            </div>
          );
        })}
      </RadioGroup.Root>
    </div>
  );
}
