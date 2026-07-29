'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import type { VariantGroup } from '@/lib/catalogue/product-view.ts';

/**
 * What the customer has chosen on this page, shared across the zones that care.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS RATHER THAN LOCAL STATE IN EACH ZONE
 *
 * §12.1 spreads one decision across four zones that are not adjacent. Choosing
 * "350 g" in Variants (zone 3) has to change the price in the Title block (zone
 * 2, *above* it), the personalisation delta (zone 4), the estimate in Delivery
 * (zone 5) and the button in Add to cart (zone 7). Lifting the state into the
 * page is the alternative, but the page is a server component — §25.1 requires
 * the product data in the initial HTML — and a server component cannot hold
 * `useState`.
 *
 * So the selection lives in a client provider that wraps the server-rendered
 * zones as children. The zones stay server components; only the provider and
 * the interactive zones cross into the client bundle, which is what §29.2's
 * budget is protecting.
 *
 * THE PROVIDER HOLDS SELECTION, NOT PRODUCT DATA
 *
 * The product itself is never put in here. It is server data, it does not
 * change, and passing it through a client context would serialise the whole
 * view model into the RSC payload a second time — measurable on a page with a
 * gallery and thirty-eight reviews.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ProductSelection {
  /** Group id → chosen option value. Seeded from each group's `defaultValue`. */
  readonly values: Readonly<Record<string, string>>;
  readonly quantity: number;
  readonly select: (groupId: string, value: string) => void;
  readonly setQuantity: (quantity: number) => void;
}

const SelectionContext = createContext<ProductSelection | undefined>(undefined);

export interface ProductSelectionProviderProps {
  readonly groups: readonly VariantGroup[];
  readonly children: ReactNode;
}

export function ProductSelectionProvider({ groups, children }: ProductSelectionProviderProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(groups.map((group) => [group.id, group.defaultValue])),
  );
  const [quantity, setQuantity] = useState(1);

  const select = useCallback((groupId: string, value: string) => {
    setValues((current) => ({ ...current, [groupId]: value }));
  }, []);

  const value = useMemo<ProductSelection>(
    () => ({ values, quantity, select, setQuantity }),
    [values, quantity, select],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

/**
 * Read the selection.
 *
 * Throws rather than returning a default when there is no provider. A silent
 * fallback here would mean a variant selector that appears to work and adds the
 * wrong SKU to the cart — the failure would surface as a wrong item in a
 * customer's parcel, which is a long way from the bug.
 */
export function useProductSelection(): ProductSelection {
  const context = useContext(SelectionContext);
  if (context === undefined) {
    throw new Error(
      'useProductSelection must be used inside <ProductSelectionProvider>. ' +
        'The PDP wraps its zones in one; a zone rendered outside the product page needs its own.',
    );
  }
  return context;
}

/** The chosen options as a human string — "350 g · Amber glass". */
export function selectionLabel(
  groups: readonly VariantGroup[],
  values: Readonly<Record<string, string>>,
): string {
  return groups
    .map((group) => group.options.find((option) => option.value === values[group.id])?.label)
    .filter((label): label is string => label !== undefined)
    .join(' · ');
}
