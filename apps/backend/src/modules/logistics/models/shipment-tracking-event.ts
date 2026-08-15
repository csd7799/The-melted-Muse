import { model } from '@medusajs/framework/utils'

/**
 * `shipment_tracking_event` — every courier update, kept.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE WHOLE FEED IS STORED WHEN ONLY THE LATEST STATE IS DISPLAYED
 *
 * Three reasons, and the first two are things that will happen:
 *
 *   1. **The feed arrives out of order and repeats itself.** §27.2 makes replay
 *      normal. `reduceTrackingFeed` can only produce a correct answer from an
 *      unordered feed if the feed still exists — otherwise a late-arriving
 *      `in_transit` is judged against a state whose history has been overwritten.
 *   2. **"Where was it on Tuesday" is a support question**, asked by a customer
 *      whose gift did not arrive for an occasion with a date on it. The courier's
 *      own portal loses this within weeks.
 *   3. **`provider_status` verbatim** is what a support call with the courier is
 *      conducted in. Our mapped state is the wrong vocabulary for that
 *      conversation, and a mapping we did ourselves is not evidence to them.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Append-only in practice, and enforced by a unique index on
 * `provider_event_id` rather than by a trigger: the duplicate a retry produces is
 * refused at insert, which is cheaper and more obvious than a mutation refusal —
 * the row that already exists is the row that was wanted.
 */
export const ShipmentTrackingEvent = model.define('shipment_tracking_event', {
  id: model.id().primaryKey(),

  shipment_id: model.text(),

  /**
   * The courier's own event id, which is the only thing that identifies "this
   * update" across retries. `webhookIdempotencyKey` refuses a payload without one
   * rather than hashing the body — see `packages/shipping/src/webhook.ts`.
   */
  provider_event_id: model.text(),

  awb: model.text(),

  /** Our mapped state. */
  state: model.enum([
    'awaiting_pickup',
    'picked_up',
    'in_transit',
    'out_for_delivery',
    'delivered',
    'undelivered',
    'returned_to_origin',
    'lost',
    'cancelled',
  ]),

  /** The courier's own string, unmapped. The vocabulary a support call uses. */
  provider_status: model.text(),

  location: model.text().nullable(),

  /** The NDR reason, when the courier gives one. §36.1's exception queue reads it. */
  reason: model.text().nullable(),

  /**
   * Whether this event actually moved the shipment.
   *
   * False for a replay or an out-of-order arrival the monotonic rule declined.
   * Recorded rather than discarded: "the courier sent us `in_transit` after
   * `delivered` fourteen times" is a fact worth having when a courier's feed is
   * misbehaving, and it is invisible if ignored events are dropped.
   */
  applied: model.boolean().default(true),

  occurred_at: model.dateTime(),
})

export default ShipmentTrackingEvent
