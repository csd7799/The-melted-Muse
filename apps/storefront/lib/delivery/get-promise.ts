'use server';

import type { DeliveryPromise } from '@tmm/delivery-promise';

import { staticCatalogueEnabled } from '@/lib/catalogue/static-catalogue.ts';

import { computeStaticDeliveryPromise } from './static-promise.ts';

/**
 * The delivery estimate, fetched from the backend that owns its inputs.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS FILE USED TO BE, AND WHY IT IS NOT THAT ANY MORE
 *
 * Until E6's data landed, this file computed the promise here, in the storefront,
 * from three `PROVISIONAL` constants: a six-entry pincode table keyed by
 * three-digit prefix, an empty capacity array with `capability: null`, and a
 * hard-coded 14:00 cut-off. That was honest scaffolding — every stand-in was
 * marked — but it had three real problems, and all three are now fixed:
 *
 *   1. **The numbers lived in a deployable artefact.** §38.3's warning is that
 *      these are exactly the values somebody changes in a hurry during a festive
 *      week; changing them meant a release, and nobody could see what they had
 *      been. They are rows in `delivery_setting`, `delivery_cutoff`,
 *      `pincode_serviceability` and `production_capacity` now.
 *
 *   2. **Capacity was passed empty with a null capability**, which the engine
 *      reads as "packing, not production". Correct for a stocked candle and
 *      wrong for an embroidered teddy in a festive week — the promise ignored
 *      the workshop entirely.
 *
 *   3. **It was a second implementation waiting to happen.** §21.4 requires the
 *      date on the PDP to be the date enforced at checkout, and checkout runs on
 *      the server. One HTTP call to one endpoint is what makes that structural
 *      rather than a matter of discipline.
 *
 * THE PINCODE IS STILL VALIDATED HERE
 *
 * Not as a substitute for the server's check — the route validates it too, and
 * §27.2 is explicit that client-side validation is a convenience — but because a
 * malformed pincode should be a field error in the same paint, not a round trip.
 *
 * NO DEFAULT IS EVER INVENTED
 *
 * A backend that is down produces `status: 'error'`, never a plausible date.
 * §12.2 asks for a date rather than a duration because a date is a promise, and
 * a promise produced by a fallback is not one anybody made.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2 — a date, not a duration
 * @see §21.4 — one implementation for PDP, cart and checkout
 * @see §27.4 — the backend caches this by pincode + lead-time class
 */

/** Six digits, first non-zero — the actual shape of an Indian PIN. */
const PINCODE = /^[1-9][0-9]{5}$/u;

export type PromiseResult =
  | { readonly status: 'ok'; readonly promise: DeliveryPromise }
  | { readonly status: 'invalid_pincode' }
  | { readonly status: 'error'; readonly message: string };

export interface PromiseRequest {
  readonly pincode: string;
  /** The variant being bought. The date depends on what it is and whether it is in stock. */
  readonly variantId: string;
  /** Whether this line will carry a design — it adds the proof-turnaround allowance. */
  readonly personalised?: boolean;
}

/** The published `DeliveryEstimate` schema (`packages/contracts/openapi.yaml`). */
interface StoreDeliveryEstimate {
  serviceable: boolean;
  promised_date?: string;
  reason?: 'pincode_not_serviceable' | 'no_capacity_within_horizon';
  cod_available?: boolean;
  basis?: {
    dispatch_date: string;
    transit_days: number;
    production_lead_days: number;
    proof_turnaround_days: number;
    capacity_constrained: boolean;
    misses_festive_date?: { date: string; name: string };
  };
}

/**
 * Where the backend lives, and the key that gets past its store guard.
 *
 * Read at call time rather than at module load, for the same reason
 * `lib/catalogue/get-product.ts` does it: Next inlines module-scope
 * `process.env` reads into the build, which would bake a build-machine URL into
 * a production bundle.
 */
function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

/** The message shown when we cannot answer. Stated once so every surface says the same thing. */
const UNAVAILABLE = 'We could not work out a date for this order. Message us and we will confirm one.';

export async function getDeliveryPromise(request: PromiseRequest): Promise<PromiseResult> {
  const pincode = request.pincode.trim();

  if (!PINCODE.test(pincode)) {
    return { status: 'invalid_pincode' };
  }

  if (staticCatalogueEnabled()) {
    return computeStaticDeliveryPromise({
      pincode,
      ...(request.personalised === undefined ? {} : { personalised: request.personalised }),
    });
  }

  const { url, key } = backend();

  const query = new URLSearchParams({
    pincode,
    variant_id: request.variantId,
    personalised: request.personalised === true ? 'true' : 'false',
  });

  let response: Response;

  try {
    response = await fetch(`${url}/store/delivery-estimate?${query.toString()}`, {
      headers: key === undefined ? {} : { 'x-publishable-api-key': key },
      /*
       * `no-store`. The backend already caches this in Redis by pincode +
       * lead-time class with a short TTL (§27.4), which is the cache that can be
       * invalidated by the people who own the inputs. A second cache here would
       * hold a date past the moment the workshop's capacity changed, and Next's
       * data cache is keyed by URL — so one customer's pincode would answer
       * another's.
       */
      cache: 'no-store',
    });
  } catch {
    // A network failure is not an unserviceable pincode. Saying so would send
    // the customer to change an address that was never the problem.
    return { status: 'error', message: UNAVAILABLE };
  }

  if (response.status === 422) {
    return { status: 'invalid_pincode' };
  }

  if (!response.ok) {
    return { status: 'error', message: UNAVAILABLE };
  }

  const body = (await response.json()) as StoreDeliveryEstimate;

  return { status: 'ok', promise: toPromise(body) };
}

/**
 * The wire shape back into the engine's own discriminated union.
 *
 * The conversion exists so every surface — this zone, the cart, checkout —
 * consumes `DeliveryPromise` rather than the transport's snake_case, and so the
 * order-level fold in `@tmm/delivery-promise` can take these values unchanged.
 *
 * A `serviceable: true` body with no `promised_date` is malformed rather than
 * merely incomplete: the contract's whole point is that `serviceable` is the
 * discriminator. It is reported as unserviceable-for-capacity rather than
 * crashing the page, and the shape of the bug is recoverable from that.
 */
function toPromise(body: StoreDeliveryEstimate): DeliveryPromise {
  if (!body.serviceable || body.promised_date === undefined || body.basis === undefined) {
    return {
      serviceable: false,
      reason: body.reason ?? 'no_capacity_within_horizon',
    };
  }

  return {
    serviceable: true,
    promisedDate: body.promised_date,
    codAvailable: body.cod_available ?? false,
    basis: {
      dispatchDate: body.basis.dispatch_date,
      transitDays: body.basis.transit_days,
      productionLeadDays: body.basis.production_lead_days,
      proofTurnaroundDays: body.basis.proof_turnaround_days,
      capacityConstrained: body.basis.capacity_constrained,
      ...(body.basis.misses_festive_date === undefined
        ? {}
        : { missesFestiveDate: body.basis.misses_festive_date }),
    },
  };
}
