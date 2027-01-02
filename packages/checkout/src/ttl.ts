/**
 * §27.2 / §43.3 — the reservation TTL, and its release.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TTL IS A PROMISE TO THE *NEXT* CUSTOMER
 *
 * §43.3's first row reserves stock with a TTL that "releases itself if payment
 * never confirms". The reservation protects the customer on the Razorpay page;
 * the TTL protects everyone behind them. Without it, one abandoned checkout on
 * the last unit of a product takes it off sale permanently — and during a
 * festive rush, dozens do.
 *
 * The window is a genuine trade and both ends of it are expensive:
 *
 *   too short  a customer switching to their banking app to approve a UPI
 *              mandate comes back to a released reservation and, if someone
 *              else took the unit, an order that can no longer be fulfilled —
 *              **after paying**. That is a refund and an apology.
 *   too long   the last unit of a bestseller is unsellable for an hour because
 *              somebody opened the checkout page and closed the tab.
 *
 * The default is 30 minutes, and it is a default rather than a constant because
 * §43.3 does not state a figure — see `docs/archive/OPEN_QUESTIONS.md` **OQ28**.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Nothing here reads a clock. `now` is a parameter, as it is throughout
 * `@tmm/delivery-promise`, so the sweeper's behaviour at a boundary is testable
 * without waiting thirty minutes for it.
 */

import { CheckoutDataError, isPrepaid, type PaymentMethod } from './types.ts'

export type ReservationTtlPolicy = {
  /** How long a `pending_payment` order holds its stock. */
  readonly prepaid_ttl_minutes: number

  /**
   * Extra time the sweeper waits past expiry before releasing.
   *
   * This is not slack in the TTL; it is a defence against a specific race. A
   * customer who pays at T+29:58 produces a Razorpay webhook that may land at
   * T+30:03 — after expiry. Releasing on the stroke of the TTL means the
   * reservation for a **paid** order is released, and the goods can be sold
   * twice.
   *
   * The webhook still wins on its own merits (it moves the order out of
   * `pending_payment`, and the sweeper only touches orders that are still in
   * it), so this is a second line of defence rather than the only one. It is
   * cheap and the failure it prevents is not.
   */
  readonly release_grace_seconds: number
}

/**
 * The launch policy. Thirty minutes, ninety seconds of grace.
 *
 * Thirty is chosen against the slowest legitimate path we can name: UPI intent
 * on a phone, where the customer leaves the browser for their banking app, fails
 * a PIN, and retries. Ninety seconds of grace is several multiples of Razorpay's
 * observed webhook latency without being long enough to matter to the next
 * customer.
 */
export const DEFAULT_TTL_POLICY: ReservationTtlPolicy = Object.freeze({
  prepaid_ttl_minutes: 30,
  release_grace_seconds: 90,
})

const MS_PER_MINUTE = 60_000

/**
 * When this order's hold expires — or `null` for a hold with no expiry.
 *
 * **COD returns `null`, and that is the point of the branch.** A COD order is
 * confirmed the moment it is placed; there is no payment to wait for, so there
 * is nothing for a TTL to time out. Giving it one would release the stock of a
 * confirmed order half an hour after the customer placed it, and the first
 * anyone would know is a picker finding an empty shelf.
 *
 * A COD hold ends the way every other confirmed hold ends: `consumed` on
 * dispatch, or `released` on cancellation.
 */
export function reservationExpiry(
  method: PaymentMethod,
  placed_at: Date,
  policy: ReservationTtlPolicy = DEFAULT_TTL_POLICY,
): Date | null {
  assertPolicy(policy)
  assertDate(placed_at, 'placed_at')

  if (!isPrepaid(method)) return null

  return new Date(placed_at.getTime() + policy.prepaid_ttl_minutes * MS_PER_MINUTE)
}

/**
 * Has this hold expired *and* passed the grace window?
 *
 * A hold with no expiry never has. That is not an oversight to guard against at
 * the call site — it is the COD and paid-order case, and answering `false` is
 * the correct answer for both.
 */
export function isReleasable(
  expires_at: Date | null,
  now: Date,
  policy: ReservationTtlPolicy = DEFAULT_TTL_POLICY,
): boolean {
  assertPolicy(policy)
  assertDate(now, 'now')
  if (expires_at === null) return false
  assertDate(expires_at, 'expires_at')

  return now.getTime() >= expires_at.getTime() + policy.release_grace_seconds * 1_000
}

/** The minimum the sweeper needs to know about a hold. */
export type ExpirableReservation = {
  readonly order_id: string
  readonly expires_at: Date | null
}

/**
 * Which of these holds the sweeper should release, deduplicated by order.
 *
 * By order rather than by reservation row because release is an order-level
 * event: it moves the order to `payment_failed`, releases *all* of its
 * reservations, and triggers one recovery message. Releasing three rows of the
 * same order independently sends the customer three "your order failed" emails,
 * which is how a recovery flow becomes a spam complaint.
 *
 * The result is sorted, so a sweeper batch is reproducible and its logs diff.
 */
export function ordersDueForRelease(
  reservations: readonly ExpirableReservation[],
  now: Date,
  policy: ReservationTtlPolicy = DEFAULT_TTL_POLICY,
): readonly string[] {
  const due = new Set<string>()

  for (const reservation of reservations) {
    if (isReleasable(reservation.expires_at, now, policy)) {
      due.add(reservation.order_id)
    }
  }

  return [...due].sort()
}

function assertPolicy(policy: ReservationTtlPolicy): void {
  if (!Number.isInteger(policy.prepaid_ttl_minutes) || policy.prepaid_ttl_minutes < 1) {
    throw new CheckoutDataError(
      `Reservation TTL is ${policy.prepaid_ttl_minutes} minutes. It must be a positive whole ` +
        'number of minutes — a TTL of zero releases the hold before the customer has seen the ' +
        'payment page.',
    )
  }
  if (!Number.isInteger(policy.release_grace_seconds) || policy.release_grace_seconds < 0) {
    throw new CheckoutDataError(
      `Release grace is ${policy.release_grace_seconds} seconds. It must be a whole number of ` +
        'seconds, and not negative — a negative grace releases holds early, which is the exact ' +
        'race it exists to prevent.',
    )
  }
}

function assertDate(value: Date, what: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new CheckoutDataError(`\`${what}\` is not a valid Date.`)
  }
}
