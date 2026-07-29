'use server';

import {
  computeDeliveryPromise,
  DeliveryDataError,
  type DeliveryPromise,
  type IsoDate,
  type Serviceability,
  type WorkingCalendar,
} from '@tmm/delivery-promise';

/**
 * The PDP's delivery estimate, computed on the server.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ENGINE IS REAL; TWO OF ITS INPUTS ARE NOT YET
 *
 * `@tmm/delivery-promise` is built, pure and covered (roadmap E6, gap G3), so
 * this zone computes a genuine date rather than displaying a stub. What is not
 * built is where two of its inputs come from:
 *
 *   - **Serviceability** should come from the courier's pincode API (E11). The
 *     table below stands in for it.
 *   - **Capacity** should come from `production_capacity` (E5.10). Passed empty,
 *     with `capability: null`, which the engine treats as "needs packing, not
 *     production" — correct for a stocked item and wrong for a personalised one
 *     during a festive week, which is exactly what §38.3 warns about.
 *
 * Both are marked below. Neither is hidden behind a plausible-looking default,
 * because the failure mode of a delivery promise is a customer planning a
 * birthday around a date we invented.
 *
 * THIS RUNS ON THE SERVER, DELIBERATELY
 *
 * The engine takes no clock — it is handed the shop-local date — and the shop's
 * clock is not the customer's. A browser in London computing an Asia/Kolkata
 * cut-off gets yesterday, and the §36.1 cut-off is the whole mechanism. So the
 * date is stamped here, server-side, where the timezone is ours.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2 — the customer sees a date, not a duration
 * @see §36.1 — the daily dispatch cut-off
 */

/** PROVISIONAL — replaced by the courier's serviceability API in E11. */
const PINCODE_TABLE: ReadonlyMap<string, Serviceability> = new Map([
  ['411', { serviceable: true, transitDays: 1, codAvailable: true }],
  ['400', { serviceable: true, transitDays: 2, codAvailable: true }],
  ['560', { serviceable: true, transitDays: 2, codAvailable: true }],
  ['110', { serviceable: true, transitDays: 3, codAvailable: true }],
  ['700', { serviceable: true, transitDays: 4, codAvailable: false }],
  ['682', { serviceable: true, transitDays: 4, codAvailable: false }],
]);

/**
 * PROVISIONAL — the studio's real closures belong in the backend (E5.10).
 *
 * Sunday only. Stating it as `[0]` rather than `[0, 6]` is a decision, not an
 * omission: the studio works Saturdays, and assuming a Western week would
 * silently add a day to every promise.
 */
const CALENDAR: WorkingCalendar = { weeklyOffDays: [0], holidays: [] };

/** §36.1's daily dispatch cut-off. 14:00 shop-local. PROVISIONAL — owner input. */
const DISPATCH_CUTOFF_MINUTES = 14 * 60;

/** The shop's timezone. The promise is computed in it, whoever is asking. */
const SHOP_TIME_ZONE = 'Asia/Kolkata';

interface ShopClock {
  readonly date: IsoDate;
  readonly minutes: number;
}

/**
 * The current shop-local date and minutes-past-midnight.
 *
 * Uses `Intl` rather than an offset constant. India is UTC+5:30 and does not
 * observe daylight saving, so a constant would work today — but it is the kind
 * of assumption that is invisible until it is wrong, and `Intl` costs nothing.
 */
function shopClock(now: Date): ShopClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const part = (type: string): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '00';

  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

export type PromiseResult =
  | { readonly status: 'ok'; readonly promise: DeliveryPromise }
  | { readonly status: 'invalid_pincode' }
  | { readonly status: 'error'; readonly message: string };

export interface PromiseRequest {
  readonly pincode: string;
  /** Working days of production. 0 for a stocked item that only needs packing. */
  readonly productionLeadDays: number;
  /** Calendar days for the customer to approve a proof. 0 when not personalised. */
  readonly proofTurnaroundDays: number;
}

export async function getDeliveryPromise(request: PromiseRequest): Promise<PromiseResult> {
  const pincode = request.pincode.trim();

  // Six digits, first not zero — the actual shape of an Indian PIN. Validated
  // here as well as in the field, because §27.2 is explicit that client-side
  // validation is a convenience and the server is where it counts.
  if (!/^[1-9][0-9]{5}$/u.test(pincode)) {
    return { status: 'invalid_pincode' };
  }

  const serviceability = PINCODE_TABLE.get(pincode.slice(0, 3));
  if (serviceability === undefined) {
    return {
      status: 'ok',
      promise: { serviceable: false, reason: 'pincode_not_serviceable' },
    };
  }

  const clock = shopClock(new Date());

  try {
    return {
      status: 'ok',
      promise: computeDeliveryPromise({
        placedOn: clock.date,
        placedAtMinutes: clock.minutes,
        dispatchCutoffMinutes: DISPATCH_CUTOFF_MINUTES,
        serviceability,
        calendar: CALENDAR,
        productionLeadDays: request.productionLeadDays,
        proofTurnaroundDays: request.proofTurnaroundDays,
        // PROVISIONAL — E5.10's production_capacity. `null` means "no production
        // pool to consume", which is right for a stocked item and optimistic for
        // a personalised one in a festive week (§38.3).
        capability: null,
        capacity: [],
      }),
    };
  } catch (error) {
    /*
     * `DeliveryDataError` means OUR data is malformed, not the customer's input.
     * It is reported as an error rather than as an unserviceable pincode, so it
     * cannot be mistaken for a courier limitation and quietly lose an order.
     */
    if (error instanceof DeliveryDataError) {
      return { status: 'error', message: 'We could not work out a date for this order.' };
    }
    throw error;
  }
}
