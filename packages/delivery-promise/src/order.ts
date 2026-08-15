/**
 * The Melted Muse — the **order-level** delivery promise (roadmap E6)
 *
 * `computeDeliveryPromise` answers for one line. E6 requires the answer to be
 * "surfaced on PDP, cart, and checkout", and a cart is not one line — it is a
 * candle that ships tomorrow next to an embroidered cushion that needs a proof
 * approved and four working days of stitching.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CART ARRIVES ONCE, ON ITS SLOWEST LINE
 *
 * The alternative — split the shipment so the fast line arrives first — is a
 * real business decision, not a default. It doubles the courier cost on every
 * mixed basket and it turns one gift into two parcels arriving on two days,
 * which for a gifting brand is worse than late. §12.2's promise is a date; one
 * order gets one date, and it is the last of its lines'.
 *
 * WHY THIS IS AGGREGATION AND NOT A SECOND ENGINE
 *
 * Every field below is folded from line promises that `computeDeliveryPromise`
 * produced. Nothing here recomputes a date, consults a calendar, or knows what a
 * cut-off is. §21.4 requires the PDP's date to be the date enforced at checkout,
 * and the only structural guarantee of that is that checkout's number came out
 * of the same function the PDP's did.
 *
 * THE PESSIMISTIC FOLD IS THE POINT
 *
 * Date: the latest. COD: only if every line allows it (§20.1 — one custom line
 * in the basket is enough to withdraw it). Capacity-constrained: if any line
 * was. Missed festive date: the earliest festival any line misses, because
 * "your order will not arrive before Diwali" is true of the whole order the
 * moment it is true of one line in it.
 *
 * Every one of those folds is the direction that under-promises. That asymmetry
 * is deliberate: §16.1 names deadline risk the #1 conversion barrier, and the
 * cost of a date one day later than necessary is a conversation, while the cost
 * of a date one day earlier than possible is a birthday.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2 A date, not a duration
 * @see §18.1 Cart — pincode estimate
 * @see §18.2 Checkout — the date is enforced, not restated
 * @see §21.4 One implementation for PDP, cart and checkout
 */

import { isAfter } from './calendar.ts'
import {
  DeliveryDataError,
  type DeliveryPromise,
  type FestiveDate,
  type IsoDate,
} from './types.ts'

/**
 * One line's promise, labelled well enough to say *which* line is the slow one.
 *
 * The label exists because §18.1's cart shows a thumbnail per line, and "arrives
 * Tuesday" beside a basket where one item arrives Friday is a promise the cart
 * itself contradicts. Naming the line that sets the date is what lets the cart
 * say "the cushion is what makes it Friday" — which is also the sentence that
 * gets a customer to remove it and buy the candle today.
 */
export interface OrderLinePromise {
  /** The caller's own identifier — a cart line id, a variant id, whatever it needs back. */
  readonly lineId: string
  /** Shown to the customer beside the date. */
  readonly label: string
  readonly promise: DeliveryPromise
}

export type OrderPromise =
  | {
      readonly serviceable: true
      /** The order's date: the latest of its lines'. A date, not a duration (§12.2). */
      readonly promisedDate: IsoDate
      /** Only when EVERY line allows it (§20.1). */
      readonly codAvailable: boolean
      /** Any line whose production had to wait for a slot — the §38.3 festive signal. */
      readonly capacityConstrained: boolean
      /** The earliest festival the order misses, if it misses one (§38.2). */
      readonly missesFestiveDate?: FestiveDate
      /**
       * The line that sets the date. Never `undefined` on a serviceable order,
       * because an order with no lines is refused below rather than promised.
       */
      readonly slowestLine: { readonly lineId: string; readonly label: string }
      /** Lines that share the order's date, for a cart that wants to mark them. */
      readonly lineDates: readonly {
        readonly lineId: string
        readonly label: string
        readonly promisedDate: IsoDate
      }[]
    }
  | {
      readonly serviceable: false
      readonly reason: 'pincode_not_serviceable' | 'no_capacity_within_horizon'
      /**
       * The lines that cannot be promised. §33.2 — state the problem *and* the
       * remedy, and "we cannot deliver the cushion to this pincode" is a
       * sentence the customer can act on. "This order cannot be delivered" is
       * not.
       */
      readonly blockingLines: readonly { readonly lineId: string; readonly label: string }[]
    }

/**
 * Fold line promises into the order's.
 *
 * **One unserviceable line makes the order unserviceable.** It is tempting to
 * promise the rest and let checkout sort it out, but §18.2's checkout is a
 * single scrollable page with one delivery date on it, and an order that is
 * partly undeliverable has no such date. Naming the blocking lines is what makes
 * that recoverable — the customer removes the cushion and the order becomes
 * promisable.
 */
export function computeOrderPromise(lines: readonly OrderLinePromise[]): OrderPromise {
  if (lines.length === 0) {
    throw new DeliveryDataError(
      'computeOrderPromise needs at least one line — an empty cart has no delivery date, and inventing one would put a promise on a page that has nothing to promise.',
    )
  }

  const blocking = lines.filter((line) => !line.promise.serviceable)

  if (blocking.length > 0) {
    /*
     * Which reason to report when the lines disagree. `pincode_not_serviceable`
     * wins because it is the one the customer can do something about — a
     * different address fixes it, whereas "fully booked beyond our scheduling
     * window" is ours to fix and would send them to change an address that was
     * never the problem.
     */
    const firstUnserviceablePincode = blocking.find(
      (line) => !line.promise.serviceable && line.promise.reason === 'pincode_not_serviceable',
    )

    return {
      serviceable: false,
      reason:
        firstUnserviceablePincode === undefined
          ? 'no_capacity_within_horizon'
          : 'pincode_not_serviceable',
      blockingLines: blocking.map((line) => ({ lineId: line.lineId, label: line.label })),
    }
  }

  // Narrowed by the guard above; the filter cannot express that to the checker.
  const promised = lines as readonly (OrderLinePromise & {
    promise: Extract<DeliveryPromise, { serviceable: true }>
  })[]

  let slowest = promised[0] as (typeof promised)[number]
  let codAvailable = true
  let capacityConstrained = false
  let missed: FestiveDate | undefined

  for (const line of promised) {
    if (isAfter(line.promise.promisedDate, slowest.promise.promisedDate)) slowest = line

    codAvailable &&= line.promise.codAvailable
    capacityConstrained ||= line.promise.basis.capacityConstrained

    const lineMissed = line.promise.basis.missesFestiveDate
    // The EARLIEST missed festival, not the first line's. A cart that misses
    // Raksha Bandhan and Diwali has a Raksha Bandhan problem first, and that is
    // the deadline the customer is closest to losing.
    if (lineMissed !== undefined && (missed === undefined || isAfter(missed.date, lineMissed.date))) {
      missed = lineMissed
    }
  }

  return {
    serviceable: true,
    promisedDate: slowest.promise.promisedDate,
    codAvailable,
    capacityConstrained,
    ...(missed === undefined ? {} : { missesFestiveDate: missed }),
    slowestLine: { lineId: slowest.lineId, label: slowest.label },
    lineDates: promised.map((line) => ({
      lineId: line.lineId,
      label: line.label,
      promisedDate: line.promise.promisedDate,
    })),
  }
}

/**
 * §27.4's lead-time class — the half of the cache key that is not the pincode.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CLASS IS WHY THE CACHE WORKS, AND WHY THE CART IS CHEAP
 *
 * The key is pincode + lead-time class, never pincode + product. Two products
 * with the same production lead time and the same proof allowance produce
 * byte-identical promises for a given pincode, so they share one entry. Keying
 * by product would give one entry per product per pincode and a hit rate near
 * zero on the day it matters most (§38.3).
 *
 * The same fact is what makes an order-level promise affordable: a ten-line cart
 * usually holds two or three distinct classes, so it is two or three lookups,
 * not ten.
 *
 * The capability is NOT folded in here — `deliveryCacheKey` takes it as its own
 * component, because two lines with identical lead times drawing on different
 * capacity pools get different answers the moment one pool fills (§21.4). This
 * function exists so no caller invents its own spelling of the class and halves
 * the hit rate by accident.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function leadTimeClass(input: {
  readonly productionLeadDays: number
  readonly proofTurnaroundDays: number
}): string {
  for (const [label, value] of [
    ['productionLeadDays', input.productionLeadDays],
    ['proofTurnaroundDays', input.proofTurnaroundDays],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new DeliveryDataError(`${label} must be a non-negative integer, got ${String(value)}.`)
    }
  }

  // `p` and `t` rather than a bare `0-0`: the key ends up in Redis and in logs,
  // and a key nobody can read is a key nobody can invalidate deliberately.
  return `p${String(input.productionLeadDays)}t${String(input.proofTurnaroundDays)}`
}
