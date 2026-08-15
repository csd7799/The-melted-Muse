/**
 * The provider status map, and the two rules that keep a tracking feed from
 * corrupting an order.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A MAP AND NOT A SWITCH IN THE WEBHOOK ROUTE
 *
 * Shiprocket sends numeric status codes and a free-text label, and it sends them
 * **out of order** — webhooks are not ordered, retries are normal (§27.2), and a
 * `delivered` can and does arrive before the `out_for_delivery` that preceded it.
 * Two rules follow, and both live here rather than in a route:
 *
 *   1. **Monotonic progression.** {@link applyTrackingEvent} refuses to move a
 *      shipment backwards. Without it, a replayed `in_transit` un-delivers a
 *      delivered order — and D4 makes `lifecycle_state` the operational truth, so
 *      that is not a cosmetic error: it re-opens a closed order.
 *   2. **An unknown code is not a state.** A provider that adds a code must not
 *      silently map to `in_transit` because that was the default arm of a switch.
 *      {@link mapProviderStatus} returns `null`, the route logs it, and the
 *      shipment keeps the state it had.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NDR IS THE STATE THAT ACTUALLY NEEDS A HUMAN. A failed delivery attempt is not
 * a terminal state and not a transit state — §36.1 gives it an exception queue,
 * because the resolution is somebody phoning the recipient. It is the one status
 * whose arrival must raise an alert rather than update a page.
 */

import { SHIPMENT_STATES, type ShipmentState, type TrackingEvent } from './types.ts'

/**
 * Shiprocket's status codes, mapped.
 *
 * **This is the only provider-specific table in the package**, which is what
 * keeps the `CourierProvider` port (§3.4) honest: swapping to Delhivery-direct
 * means adding a second table here and changing nothing else.
 *
 * Codes are the documented Shiprocket set. Several distinct codes collapse onto
 * one of our states on purpose — "Shipment booked", "Pickup scheduled" and
 * "Pickup generated" are three provider events and one fact about the order.
 */
export const SHIPROCKET_STATUS_MAP: Readonly<Record<string, ShipmentState>> = Object.freeze({
  '1': SHIPMENT_STATES.AWAITING_PICKUP,
  '2': SHIPMENT_STATES.AWAITING_PICKUP,
  '3': SHIPMENT_STATES.AWAITING_PICKUP,
  '4': SHIPMENT_STATES.AWAITING_PICKUP,
  '5': SHIPMENT_STATES.CANCELLED,
  '6': SHIPMENT_STATES.IN_TRANSIT,
  '7': SHIPMENT_STATES.DELIVERED,
  '8': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '9': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '10': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '11': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '12': SHIPMENT_STATES.LOST,
  '13': SHIPMENT_STATES.UNDELIVERED,
  '14': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '15': SHIPMENT_STATES.RETURNED_TO_ORIGIN,
  '17': SHIPMENT_STATES.UNDELIVERED,
  '18': SHIPMENT_STATES.IN_TRANSIT,
  '19': SHIPMENT_STATES.OUT_FOR_DELIVERY,
  '20': SHIPMENT_STATES.IN_TRANSIT,
  '38': SHIPMENT_STATES.PICKED_UP,
  '42': SHIPMENT_STATES.PICKED_UP,
})

/**
 * Map a provider code, or refuse.
 *
 * `null` rather than a default: a code this build does not know is a provider
 * change, and the correct response to an unknown status is to keep the state the
 * shipment already had and tell somebody.
 */
export function mapProviderStatus(code: string): ShipmentState | null {
  return SHIPROCKET_STATUS_MAP[code] ?? null
}

/**
 * How far along a state is. Higher never goes back to lower.
 *
 * The three failure states share rank 90 rather than being ordered against each
 * other: a parcel that is `undelivered` and then `returned_to_origin` has
 * progressed, but one that is `lost` and then `undelivered` has not, and pretending
 * to know which came first from a feed that arrives out of order would be
 * inventing information. Equal rank means "an update, not a regression" —
 * see {@link applyTrackingEvent}.
 */
const PROGRESSION: Readonly<Record<ShipmentState, number>> = Object.freeze({
  [SHIPMENT_STATES.AWAITING_PICKUP]: 10,
  [SHIPMENT_STATES.PICKED_UP]: 20,
  [SHIPMENT_STATES.IN_TRANSIT]: 30,
  [SHIPMENT_STATES.OUT_FOR_DELIVERY]: 40,
  [SHIPMENT_STATES.UNDELIVERED]: 90,
  [SHIPMENT_STATES.RETURNED_TO_ORIGIN]: 90,
  [SHIPMENT_STATES.LOST]: 90,
  [SHIPMENT_STATES.CANCELLED]: 95,
  [SHIPMENT_STATES.DELIVERED]: 100,
})

export function isTerminal(state: ShipmentState): boolean {
  return (
    state === SHIPMENT_STATES.DELIVERED ||
    state === SHIPMENT_STATES.RETURNED_TO_ORIGIN ||
    state === SHIPMENT_STATES.LOST ||
    state === SHIPMENT_STATES.CANCELLED
  )
}

export type TrackingApplication = {
  readonly state: ShipmentState
  readonly changed: boolean
  /** §36.1's exception queue — a human has to act. */
  readonly needs_attention: boolean
  /**
   * The §43.3 lifecycle event this update owes, or `null`.
   *
   * A **name**, not a write. D4 makes `/admin/orders/:id/transition` the only
   * writer of `lifecycle_state`, and this package deliberately does not call it —
   * the same division `@tmm/order-lifecycle` uses when it names effects and
   * performs none of them.
   */
  readonly lifecycle_event: 'mark_shipped' | 'mark_delivered' | null
  readonly ignored_reason: string | null
}

/**
 * Apply one tracking event to a shipment's current state.
 *
 * Pure, and takes the current state as an argument — so an out-of-order feed can
 * be replayed in any order in a test and the answer is the same.
 */
export function applyTrackingEvent(
  current: ShipmentState,
  event: TrackingEvent,
): TrackingApplication {
  const incoming = event.state

  if (PROGRESSION[incoming] < PROGRESSION[current]) {
    return {
      state: current,
      changed: false,
      needs_attention: false,
      lifecycle_event: null,
      ignored_reason:
        `\`${incoming}\` is behind \`${current}\`. Webhooks arrive out of order and replay is ` +
        'normal (§27.2); moving a delivered shipment back to in-transit would re-open a closed order.',
    }
  }

  if (incoming === current) {
    return {
      state: current,
      changed: false,
      needs_attention: incoming === SHIPMENT_STATES.UNDELIVERED,
      lifecycle_event: null,
      ignored_reason: null,
    }
  }

  return {
    state: incoming,
    changed: true,
    needs_attention: incoming === SHIPMENT_STATES.UNDELIVERED || incoming === SHIPMENT_STATES.LOST,
    lifecycle_event: lifecycleEventFor(incoming),
    ignored_reason: null,
  }
}

function lifecycleEventFor(state: ShipmentState): 'mark_shipped' | 'mark_delivered' | null {
  switch (state) {
    case SHIPMENT_STATES.PICKED_UP:
      return 'mark_shipped'
    case SHIPMENT_STATES.DELIVERED:
      return 'mark_delivered'
    default:
      return null
  }
}

/**
 * A per-AWB reduction over a whole feed, in whatever order it arrived.
 *
 * Events are sorted by `occurred_at` first — the provider's own timestamp is more
 * trustworthy than the order the webhooks landed in — and the monotonic rule then
 * catches whatever the timestamps get wrong.
 */
export function reduceTrackingFeed(
  initial: ShipmentState,
  events: readonly TrackingEvent[],
): TrackingApplication {
  const ordered = [...events].sort(
    (a, b) =>
      a.occurred_at.getTime() - b.occurred_at.getTime() ||
      a.provider_event_id.localeCompare(b.provider_event_id),
  )

  let state = initial
  let changed = false
  let needsAttention = false
  let lifecycleEvent: 'mark_shipped' | 'mark_delivered' | null = null

  for (const event of ordered) {
    const applied = applyTrackingEvent(state, event)
    state = applied.state
    changed = changed || applied.changed
    needsAttention = needsAttention || applied.needs_attention
    // The furthest event wins: a feed containing both pickup and delivery owes
    // `mark_delivered`, and the lifecycle machine's own guards handle the
    // intermediate transition.
    lifecycleEvent = applied.lifecycle_event ?? lifecycleEvent
  }

  return { state, changed, needs_attention: needsAttention, lifecycle_event: lifecycleEvent, ignored_reason: null }
}
