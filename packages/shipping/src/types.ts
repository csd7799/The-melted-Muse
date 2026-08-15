/**
 * `@tmm/shipping` — the shared vocabulary.
 *
 * Roadmap **E11**, §26.4, §27.2, §36.1. Shiprocket is the provider (§3.4) and a
 * `CourierProvider` port keeps Delhivery-direct available later — so nothing in
 * this package names Shiprocket except the status map, which is provider-specific
 * by definition and says so.
 */

/** Integer paise (§43.4). */
export type MinorUnits = number

export type Grams = number

export type Dimensions = {
  readonly length_cm: number
  readonly breadth_cm: number
  readonly height_cm: number
}

/** One quote, as the provider returns it, normalised. */
export type CourierRate = {
  readonly courier_id: string
  readonly courier_name: string
  readonly freight_minor: MinorUnits
  /** Provider's own estimate, in days from pickup. Advisory — see `rates.ts`. */
  readonly estimated_days: number
  readonly supports_cod: boolean
  /** Shiprocket's courier performance score, 0–5. Used only to break a price tie. */
  readonly rating: number | null
  readonly is_surface: boolean
}

/**
 * §43.3's shipment-side lifecycle, as this package speaks it.
 *
 * Deliberately **not** the order lifecycle: D4 makes `order.lifecycle_state` the
 * single operational machine and the engine owns shipment status. These are the
 * *courier's* states, and `tracking.ts` maps them onto lifecycle events rather
 * than writing anything itself.
 */
export const SHIPMENT_STATES = {
  AWAITING_PICKUP: 'awaiting_pickup',
  PICKED_UP: 'picked_up',
  IN_TRANSIT: 'in_transit',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  /** A non-delivery report: the courier tried and failed. §36.1's exception queue. */
  UNDELIVERED: 'undelivered',
  RETURNED_TO_ORIGIN: 'returned_to_origin',
  LOST: 'lost',
  CANCELLED: 'cancelled',
} as const

export type ShipmentState = (typeof SHIPMENT_STATES)[keyof typeof SHIPMENT_STATES]

/** One normalised tracking update. */
export type TrackingEvent = {
  readonly provider_event_id: string
  readonly awb: string
  readonly state: ShipmentState
  /** The provider's own status string, kept verbatim for support calls. */
  readonly provider_status: string
  readonly location: string | null
  /** NDR reason, when the provider gives one. */
  readonly reason: string | null
  readonly occurred_at: Date
}

export class ShippingInputError extends Error {
  override readonly name = 'ShippingInputError'
}
