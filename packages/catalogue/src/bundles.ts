/**
 * §21.3 — bundles.
 *
 * > "Bundles are real products, not a cart trick. A bundle has its own page, its
 * >  own photography, its own SEO, and its own price — while drawing stock from
 * >  its component variants so inventory stays accurate."
 *
 * THE SENTENCE THIS FILE EXISTS FOR:
 *
 * > "When a component runs out the bundle is automatically marked unavailable —
 * >  **this must be automatic, because it will not be caught manually during a
 * >  festive rush.**"
 *
 * So availability is *derived on read*, never stored. The ERD says the same
 * thing in the schema (`bundle.availability` is marked "DERIVED, never stored").
 * A stored flag is a flag that is correct until the moment it matters most —
 * the moment two orders land on the last teddy inside ninety seconds.
 */

import {
  CatalogueDataError,
  type BundleComponent,
  type CatalogueProduct,
} from './types.ts'

/** §21.3's two kinds. Carried on the bundle row; both derive the same way. */
export const BUNDLE_KINDS = {
  /** Curated by the owner, photographed as a set. */
  FIXED: 'fixed',
  /** Customer picks a candle plus an item plus a box, priced from components. */
  BUILD_YOUR_OWN: 'build_your_own',
} as const

export type BundleKind = (typeof BUNDLE_KINDS)[keyof typeof BUNDLE_KINDS]

export type BundleAvailability = {
  /** §21.3's automatic flag, computed every time it is asked for. */
  readonly in_stock: boolean

  /**
   * How many complete bundles the components can currently make. Surfaced on the
   * PDP as the quantity cap, so a customer never adds six of something that can
   * make four — §18.1's cart is where that discovery is most expensive.
   */
  readonly max_purchasable: number

  /**
   * The component(s) at the bottom. This is what the low-stock alert (§21.4)
   * names: "Diwali Set is unavailable" is not actionable, "Diwali Set is
   * unavailable — the 12in blue teddy is out" is.
   */
  readonly limiting_variant_ids: readonly string[]
}

function assertUsable(component: BundleComponent): void {
  if (!Number.isInteger(component.quantity_per_bundle) || component.quantity_per_bundle < 1) {
    throw new CatalogueDataError(
      `Component \`${component.variant_id}\` has quantity_per_bundle ` +
        `${component.quantity_per_bundle}. A bundle containing none of something is not a component ` +
        'of it; remove the row instead.',
    )
  }
  if (!Number.isInteger(component.available_quantity) || component.available_quantity < 0) {
    throw new CatalogueDataError(
      `Component \`${component.variant_id}\` reports available_quantity ` +
        `${component.available_quantity}. Negative available stock means the reservation path was ` +
        'bypassed — that is a bug to find, not a number to floor at zero here.',
    )
  }
  if (!Number.isInteger(component.lead_time_days) || component.lead_time_days < 0) {
    throw new CatalogueDataError(
      `Component \`${component.variant_id}\` has lead_time_days ${component.lead_time_days}.`,
    )
  }
}

/**
 * §21.3's stock logic: "purchasable only while **every** component is in stock".
 *
 * The count is the floor of the worst ratio, not of the worst absolute count —
 * four boxes and four candles make four one-candle bundles but only two
 * two-candle ones, and the difference is an oversell.
 */
export function deriveBundleAvailability(
  components: readonly BundleComponent[],
): BundleAvailability {
  if (components.length === 0) {
    throw new CatalogueDataError(
      'A bundle with no components has no derivable availability. §21.3 derives both availability ' +
        'and lead time from the components; the publish gate refuses this product for the same reason.',
    )
  }

  let max_purchasable = Number.POSITIVE_INFINITY
  for (const component of components) {
    assertUsable(component)
    max_purchasable = Math.min(
      max_purchasable,
      Math.floor(component.available_quantity / component.quantity_per_bundle),
    )
  }

  const limiting_variant_ids = components
    .filter(
      (component) =>
        Math.floor(component.available_quantity / component.quantity_per_bundle) ===
        max_purchasable,
    )
    .map((component) => component.variant_id)

  return { in_stock: max_purchasable > 0, max_purchasable, limiting_variant_ids }
}

/**
 * §21.3's lead time: "a bundle inherits the **longest** lead time of its
 * components. A bundle containing a personalised teddy ships on the teddy's
 * schedule."
 *
 * `own_lead_time_days` is the bundle's own assembly and gift-wrapping time, and
 * it participates in the maximum rather than being added to it — the box is
 * packed while the teddy is being embroidered, not afterwards. If that ever
 * stops being true it is a change to this line, made deliberately, with the
 * delivery promise (§E6) recomputed.
 */
export function bundleLeadTimeDays(
  components: readonly BundleComponent[],
  own_lead_time_days = 0,
): number {
  if (components.length === 0) {
    throw new CatalogueDataError('A bundle with no components has no lead time to inherit.')
  }
  for (const component of components) assertUsable(component)

  return components.reduce(
    (longest, component) => Math.max(longest, component.lead_time_days),
    Math.max(0, own_lead_time_days),
  )
}

/**
 * §11.2a's constraint on bundles, from the "what it must not do" column:
 *
 * > Bundles must not "exist as a bundle of supporting items with no hero in
 * >  them".
 *
 * The reasoning is §11.2a's whole argument — bundles exist to "raise average
 * order value by pairing the hero with a supporting item". A teddy-and-t-shirt
 * box is a general gift shop's product, and §4.3 exists to prevent this brand
 * becoming one.
 *
 * Returns `true` when the composition breaks the rule, so the caller can block
 * publication. `component_is_hero` is supplied by the caller because whether a
 * variant belongs to the hero collection is a catalogue fact, not a stock one.
 */
export function bundleOmitsHero(
  components: readonly { readonly component_is_hero: boolean }[],
): boolean {
  return components.length > 0 && !components.some((component) => component.component_is_hero)
}

/**
 * Project a bundle onto the shape the collection rules read.
 *
 * The two derived fields are the point: `in_stock` comes from the components, so
 * a bundle whose teddy ran out drops out of "Gifts under ₹1,000" on the next
 * request rather than on the next time someone remembers to check.
 */
export function bundleAsCatalogueProduct(
  base: Omit<CatalogueProduct, 'in_stock' | 'is_bundle'>,
  components: readonly BundleComponent[],
): CatalogueProduct {
  return {
    ...base,
    is_bundle: true,
    in_stock: deriveBundleAvailability(components).in_stock,
  }
}
