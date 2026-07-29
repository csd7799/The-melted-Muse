import { model } from '@medusajs/framework/utils'

import { Bundle } from './bundle'

/**
 * §21.3 — one component of a bundle.
 *
 * This is the row that makes "drawing stock from its component variants" true.
 * At checkout, `planReservation` in `@tmm/catalogue` replaces a bundle line with
 * one claim per component, multiplied by `quantity_per_bundle` and by the line
 * quantity, and the atomic reservation then claims those real variants. The
 * bundle itself never holds stock.
 */
export const BundleComponent = model.define('bundle_component', {
  id: model.id().primaryKey(),

  bundle: model.belongsTo(() => Bundle, { mappedBy: 'components' }),

  /**
   * The engine's `product_variant.id` this component draws from. Not a foreign
   * key — §4.2's module boundary, and the same trade the stock ledger makes: the
   * row must survive a variant being soft-deleted, or a discontinued component
   * silently empties every bundle that contained it.
   */
  variant_id: model.text(),

  /**
   * How many of this variant one bundle consumes.
   *
   * Defaults to 1 and exists because a gift set may contain two candles.
   * Assuming one survives until the first two-candle box and then oversells it:
   * four boxes and four candles make four one-candle bundles but only two
   * two-candle ones.
   */
  quantity_per_bundle: model.number().default(1),

  /** Display order on the bundle's PDP — "what's in the box", in the owner's order. */
  position: model.number().default(0),
})
  .indexes([
    // "Which bundles contain this variant?" — read when a variant runs out, to
    // name the bundles that just became unavailable (§21.3), and by the low-stock
    // alert so the message can say which sets are affected (§21.4).
    { on: ['variant_id'] },
    // The same variant listed twice in one bundle is two rows that should have
    // been one with quantity 2. Left unconstrained, expansion sums them and the
    // arithmetic is right by accident — until an editor deletes "the duplicate".
    { on: ['bundle_id', 'variant_id'], unique: true, where: 'deleted_at IS NULL' },
  ])
