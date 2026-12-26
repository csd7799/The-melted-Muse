import {
  CAPABILITIES,
  addDays,
  computeDeliveryPromise,
  type CapacitySlot,
  type DeliveryPromise,
  type IsoDate,
} from '@tmm/delivery-promise';

/** Six digits, first non-zero — standard Indian PIN code shape. */
const INDIAN_PINCODE = /^[1-9][0-9]{5}$/u;

/** Workshop calendar: Mumbai workshop operates Monday–Saturday (Sunday off). */
const WORKSHOP_CALENDAR = {
  weeklyOffDays: [0],
  holidays: [] as readonly IsoDate[],
} as const;

/** Daily dispatch cut-off: 14:00 IST (840 minutes past midnight). */
const DISPATCH_CUTOFF_MINUTES = 14 * 60;

/**
 * Current IST (`Asia/Kolkata`, UTC+05:30) date and minutes past midnight.
 * Passed explicitly into `@tmm/delivery-promise` so the pure engine never reads a clock.
 */
export function currentIstClock(now: Date = new Date()): {
  readonly placedOn: IsoDate;
  readonly placedAtMinutes: number;
} {
  const istMs = now.getTime() + 330 * 60_000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return {
    placedOn: `${String(year)}-${month}-${day}`,
    placedAtMinutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

/**
 * Derive conservative courier transit days from Mumbai (400xxx/401xxx) by PIN prefix.
 */
export function transitDaysForPincode(pincode: string): number {
  const prefix2 = pincode.slice(0, 2);
  if (pincode.startsWith('400') || pincode.startsWith('401')) return 2;
  if (['40', '41', '42', '43', '44'].includes(prefix2)) return 3;
  if (['11', '38', '39', '50', '56', '60', '70'].includes(prefix2)) return 4;
  return 5;
}

/**
 * Honest made-to-order delivery promise for static-catalogue mode when no Medusa
 * backend is deployed. Uses `@tmm/delivery-promise`'s pure engine.
 */
export function computeStaticDeliveryPromise(input: {
  readonly pincode: string;
  readonly personalised?: boolean;
  readonly now?: Date;
}): { readonly status: 'ok'; readonly promise: DeliveryPromise } | { readonly status: 'invalid_pincode' } {
  const pincode = input.pincode.trim();
  if (!INDIAN_PINCODE.test(pincode)) {
    return { status: 'invalid_pincode' };
  }

  const { placedOn, placedAtMinutes } = currentIstClock(input.now);
  const personalised = input.personalised === true;

  const capacity: CapacitySlot[] = [];
  for (let offset = 0; offset < 30; offset += 1) {
    capacity.push({
      date: addDays(placedOn, offset),
      capability: CAPABILITIES.POUR,
      slotsTotal: 24,
      slotsUsed: 0,
    });
  }

  const promise = computeDeliveryPromise({
    placedOn,
    placedAtMinutes,
    dispatchCutoffMinutes: DISPATCH_CUTOFF_MINUTES,
    serviceability: {
      serviceable: true,
      transitDays: transitDaysForPincode(pincode),
      codAvailable: !personalised,
    },
    calendar: WORKSHOP_CALENDAR,
    productionLeadDays: 2,
    proofTurnaroundDays: personalised ? 2 : 0,
    capability: CAPABILITIES.POUR,
    capacity,
  });

  return { status: 'ok', promise };
}
