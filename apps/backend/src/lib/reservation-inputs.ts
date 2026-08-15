import type { MedusaContainer } from '@medusajs/framework/types'
import type { BundleComponent } from '@tmm/catalogue'

import type CatalogueModuleService from '../modules/catalogue/service'

/**
 * The two lookups `planReservation` and `reserveAtomically` need, and nothing else.
 *
 * Both are deliberately small and deliberately here rather than inside the
 * catalogue module: `planReservation` is pure and takes its data as arguments (see
 * the division-of-labour note in `packages/catalogue/src/reservation.ts`), and
 * `reserveAtomically` takes `stocked` as a parameter *specifically* so that the
 * inventory tables — which belong to another module, §4.2 — are read by the caller
 * and the reservation stays testable against a fixture.
 *
 * This file is that caller.
 */

/**
 * Which of these variants are bundles, and what they draw stock from.
 *
 * §21.3: a bundle holds no stock of its own; it draws from its components, and its
 * availability is **derived, never stored**, so it is automatically correct during a
 * festive rush. `planReservation` expands a bundle line into component demand and
 * refuses a nested bundle outright.
 *
 * Variants absent from the returned map are ordinary products and claim themselves.
 * An empty map is the normal case for a catalogue with no bundles, and returning one
 * costs a single query rather than a branch at the call site.
 */
export async function bundleComponentMap(
  catalogue: CatalogueModuleService,
  variantIds: readonly string[],
): Promise<ReadonlyMap<string, readonly BundleComponent[]>> {
  const map = new Map<string, readonly BundleComponent[]>()

  if (variantIds.length === 0) return map

  const bundles = await catalogue.listBundles({ variant_id: [...variantIds] })

  if (bundles.length === 0) return map

  const components = await catalogue.listBundleComponents({
    bundle_id: bundles.map((bundle) => bundle.id),
  })

  for (const bundle of bundles) {
    const own = components.filter((component) => component.bundle_id === bundle.id)

    map.set(
      bundle.variant_id,
      own.map((component) => ({
        variant_id: component.variant_id,
        quantity_per_bundle: Number(component.quantity_per_bundle),
        /**
         * `available_quantity` and `lead_time_days` are part of `BundleComponent`
         * because §21.3's *availability derivation* needs them. `planReservation`
         * uses only `variant_id` and `quantity_per_bundle` — the guarded `UPDATE`
         * re-reads live stock, so a figure carried here would be stale by the time
         * it mattered.
         *
         * Zero rather than a fetched number, deliberately: a real-looking value
         * that nothing on this path reads is worse than an obviously inert one,
         * because the next reader assumes it is authoritative.
         */
        available_quantity: 0,
        lead_time_days: 0,
      })),
    )
  }

  return map
}

/**
 * `stocked_quantity` per variant, from the engine's inventory module.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS `stocked` AND NOT `available`
 *
 * `reserveAtomically` wants the **gross** count on the shelf. It subtracts our own
 * `held` reservations itself, inside the same transaction that takes the new hold —
 * which is the only place that subtraction can be done without a race.
 *
 * Passing Medusa's own `available_quantity` here would double-count: the engine
 * subtracts its `reservation_item` rows, and we would then subtract ours again,
 * making a shelf of ten look like a shelf of five and refusing perfectly sellable
 * orders during exactly the peak the reservation system exists for.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A variant with no inventory item is reported as **zero**, not omitted.
 * `checkReservationFeasible` throws on a missing level — "a missing level is a
 * variant created outside the catalogue path, and treating it as zero would hide
 * that" — but the *guarded update* needs an entry to compare against, and zero is
 * the safe reading on the path that actually moves stock: it refuses the sale
 * rather than granting an unlimited one.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A VARIANT THAT DOES NOT MANAGE INVENTORY IS UNCONSTRAINED, NOT SOLD OUT
 *
 * Zero is the safe reading for a variant that *has* a shelf and nothing on it.
 * It is the wrong reading for one that has no shelf at all.
 *
 * `manage_inventory: false` is how this catalogue models made to order, and
 * `api/store/delivery-estimate/route.ts` says so in as many words: *"A variant
 * that does not manage inventory is made to order by definition (§21.4 tracks
 * those by daily capacity rather than by unit stock)."* Such a variant has no
 * `inventory_level` row, so the sum below is 0 and the feasibility check refused
 * it — which meant **no made-to-order product could be added to a cart at all**,
 * on a store whose whole proposition is made-to-order gifts. The refusal read
 * `insufficient_stock … available: 0` on a candle that is poured when ordered.
 *
 * Unit reservation and capacity gating are two different mechanisms for two
 * different kinds of scarcity. This one is units; a made-to-order line is not
 * scarce in units, it is scarce in workshop days, and that is the delivery
 * promise's `production_capacity` — which E6 already enforces, and which is why
 * granting an unlimited unit count here does not grant an unlimited promise.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function stockedQuantities(
  container: MedusaContainer,
  variantIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const stocked = new Map<string, number>()

  if (variantIds.length === 0) return stocked

  for (const id of variantIds) stocked.set(id, 0)

  const query = container.resolve('query')

  /**
   * The variant → inventory-item hop, through the module link Medusa maintains.
   *
   * Queried through `query` rather than by resolving the inventory module directly,
   * because the relationship between a product variant and an inventory item is a
   * *link* between two modules and only the query layer can traverse one (§4.2 is
   * the reason the modules cannot reach into each other).
   */
  const { data } = await query.graph({
    entity: 'product_variant',
    fields: ['id', 'manage_inventory', 'inventory_items.inventory.location_levels.stocked_quantity'],
    filters: { id: [...variantIds] },
  })

  for (const variant of data as VariantWithInventory[]) {
    /*
     * No shelf, so no unit constraint. See the header note: this is the
     * made-to-order case, and it is gated by `production_capacity` in the
     * delivery promise rather than by a count here.
     *
     * `MAX_SAFE_INTEGER` rather than `Infinity` because this number is compared,
     * subtracted from and — on the reservation path — written into a guarded
     * `UPDATE`. An `Infinity` reaching SQL is `NaN` in one direction and a type
     * error in the other; a very large integer behaves like every other value on
     * every path that touches it.
     */
    if (variant.manage_inventory === false) {
      stocked.set(variant.id, Number.MAX_SAFE_INTEGER)
      continue
    }

    let total = 0

    for (const item of variant.inventory_items ?? []) {
      for (const level of item.inventory?.location_levels ?? []) {
        total += Number(level.stocked_quantity ?? 0)
      }
    }

    /**
     * Summed across locations. One location today (§17.2 is a single operator with
     * one workshop), and the sum is written rather than `[0]` so a second location
     * does not silently halve the catalogue's availability the day it is added.
     */
    stocked.set(variant.id, total)
  }

  return stocked
}

/** The shape `query.graph` returns for the fields selected above. */
type VariantWithInventory = {
  readonly id: string
  /** `false` means made to order — no shelf, so no unit constraint. */
  readonly manage_inventory?: boolean
  readonly inventory_items?: readonly {
    readonly inventory?: {
      readonly location_levels?: readonly { readonly stocked_quantity?: number }[]
    }
  }[]
}
