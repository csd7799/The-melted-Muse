'use client';

import { VariantSelector, type VariantOptionInput } from '@tmm/ui/variant-selector';

import type { VariantChoice, VariantGroup } from '@/lib/catalogue/product-view.ts';

import { useProductSelection } from '../selection-context.tsx';
import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 3 — Variants (§12.1).
 *
 * "Scent, size / burn time, jar type for candles. Size, colour, outfit for
 *  teddies. Size, colour, fit for t-shirts. Unavailable combinations disabled
 *  with a reason."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE AXES COME FROM THE PRODUCT, NOT FROM THIS FILE
 *
 * §12.1 lists three different sets of axes for three categories, and a teddy's
 * "outfit" is not a candle's "jar". Hard-coding them would put the catalogue's
 * shape into the storefront and make every new category a code change. The view
 * model carries `variantGroups`; this zone renders whatever is there.
 *
 * "DISABLED WITH A REASON" IS ENFORCED BY THE TYPE, NOT BY THIS COMPONENT
 *
 * `VariantOptionInput` is a discriminated union: `available: false` *requires*
 * `unavailableReason`. So the adapter below cannot produce an unexplained
 * disabled option — it would not compile. That is the §5.4 rule held at the
 * boundary where bad data enters, rather than as a runtime check that renders
 * "Unavailable" and moves on.
 *
 * The view model's own `VariantChoice` is the looser shape, because it mirrors
 * what a database row can hold. Narrowing happens here, once.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * Narrow a catalogue option to the component's stricter input.
 *
 * An option that is unavailable and carries no reason is treated as unavailable
 * with a generic one rather than silently shown as buyable. Wrong-and-vague
 * beats wrong-and-sellable: the second takes money for something we cannot make.
 */
function toOptionInput(choice: VariantChoice): VariantOptionInput {
  const base = {
    value: choice.value,
    label: choice.label,
    ...(choice.colour === undefined ? {} : { colour: choice.colour }),
  };

  return choice.available
    ? { ...base, available: true }
    : {
        ...base,
        available: false,
        unavailableReason: choice.unavailableReason ?? 'Unavailable',
      };
}

export interface VariantsProps {
  readonly groups: readonly VariantGroup[];
}

export function Variants({ groups }: VariantsProps) {
  const { values, select } = useProductSelection();

  if (groups.length === 0) {
    // A product with one configuration has no choice to present. Rendering an
    // empty "Options" heading would imply there is something to decide.
    return null;
  }

  return (
    <ZoneSection id="variants" heading="Options">
      <div className="flex flex-col gap-6">
        {groups.map((group) => (
          <VariantSelector
            key={group.id}
            label={group.label}
            presentation={group.presentation}
            options={group.options.map(toOptionInput)}
            value={values[group.id] ?? group.defaultValue}
            onChange={(value) => select(group.id, value)}
          />
        ))}
      </div>
    </ZoneSection>
  );
}
