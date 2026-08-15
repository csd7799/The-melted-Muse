import { model } from '@medusajs/framework/utils'

/**
 * `shipment` — our courier-side record, beside Medusa's `fulfillment` rather than
 * instead of it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A SECOND TABLE, WHEN §5.1 SAYS DO NOT REBUILD THE ENGINE'S ENTITIES
 *
 * §5.1 is right and this does not violate it. Medusa's `fulfillment` records
 * **that** an order was fulfilled; what it has no concept of is the four things
 * E11 needs:
 *
 *   - the **AWB** and the courier actually booked, with the freight we were
 *     quoted, so a margin report can compare quoted against billed;
 *   - the **billable weight** we computed, because the courier will bill on their
 *     own measurement and the difference is a dispute somebody has to argue;
 *   - whether the booking **compromised the promised date** (§12.2), which is the
 *     row §36.1's exception queue reads;
 *   - the courier's **own state**, which is not the order's state — D4 makes
 *     `order.lifecycle_state` the single operational machine, and a parcel that is
 *     `undelivered` has not moved the order anywhere.
 *
 * That last distinction is why `state` here is a `ShipmentState` from
 * `@tmm/shipping` and not a lifecycle state. The mapping between them is
 * `applyTrackingEvent`, which *names* the lifecycle event owed and writes nothing —
 * `/admin/orders/:id/transition` remains the only writer of `lifecycle_state`.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const Shipment = model.define('shipment', {
  id: model.id().primaryKey(),

  order_id: model.text(),

  /** Medusa's fulfilment, when one exists. Null for a shipment booked ahead of it. */
  fulfillment_id: model.text().nullable(),

  /** The courier's tracking number. Unique — two shipments cannot share an AWB. */
  awb: model.text().nullable(),

  courier_id: model.text().nullable(),
  courier_name: model.text().nullable(),

  /** What we were quoted, integer paise (§43.4). */
  quoted_freight_minor: model.number().nullable(),

  /** What the courier actually billed. The gap is the reconciliation question. */
  billed_freight_minor: model.number().nullable(),

  /** Greater of actual and volumetric, rounded to the slab — `billableWeightGrams`. */
  billable_weight_g: model.number().nullable(),

  /**
   * True when no courier could meet the promised date and the fastest was booked
   * anyway. §36.1's exception queue selects on this: the customer was shown a date
   * (§12.2) and somebody needs to tell them before the tracking page does.
   */
  promise_compromised: model.boolean().default(false),

  /** How many days short the booking is. Null unless compromised. */
  shortfall_days: model.number().nullable(),

  /** The courier's state, from `@tmm/shipping`. Never an order lifecycle state. */
  state: model
    .enum([
      'awaiting_pickup',
      'picked_up',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'undelivered',
      'returned_to_origin',
      'lost',
      'cancelled',
    ])
    .default('awaiting_pickup'),

  /** The date the customer was promised, carried here so the gap is queryable. */
  promised_delivery_date: model.dateTime().nullable(),

  picked_up_at: model.dateTime().nullable(),
  delivered_at: model.dateTime().nullable(),

  /** Set when a tracking update needs a person — an NDR, or a lost parcel. */
  needs_attention: model.boolean().default(false),
})

export default Shipment
