/**
 * What the checkout form will accept (§18.2, §33.2, roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * PURE, SO THE SERVER CAN RUN IT — WHICH IS THE ONLY VALIDATION THAT COUNTS
 *
 * §27.2: validate again on the server. The browser's own `required` and
 * `type="email"` are a courtesy to the customer, nothing more — a form post is
 * a request like any other and arrives however the sender likes. So these
 * functions run inside the server action, and the same module is importable by
 * a client component that wants to show the error before the round trip.
 *
 * `@tmm/ui`'s `quantity.ts` is the precedent and states the reason: "a rule that
 * only exists inside a React component is a rule the server cannot apply".
 *
 * EVERY MESSAGE STATES THE REMEDY
 *
 * §33.2 — "errors state the problem and the remedy". Not "Invalid pincode":
 * "Enter the 6-digit pincode we should deliver to". The difference is whether a
 * customer on a phone can act on it, and this is the screen where they give up.
 *
 * INDIA-SHAPED, BECAUSE §1 SAYS SO
 *
 * A 6-digit pincode whose first digit is not zero, and a 10-digit mobile number
 * beginning 6–9. Both are the real ranges, not a length check: a pincode
 * starting 0 does not exist, and a "phone number" of 1111111111 is the shape a
 * customer types when they do not want to give one — which becomes a failed
 * delivery, and §20.1 calls RTO a top-three margin risk.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.2 Checkout · §20.1 COD and RTO · §27.2 validate on the server
 * @see §33.2 Errors state the problem and the remedy
 */

/** Field name → the message to render beneath it. */
export type FieldErrors = Readonly<Record<string, string>>;

export interface CheckoutDetails {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly province: string;
  readonly postalCode: string;
  readonly phone: string;
}

export type CheckoutValidation =
  | { readonly ok: true; readonly details: CheckoutDetails }
  | { readonly ok: false; readonly errors: FieldErrors };

/**
 * Deliberately permissive.
 *
 * "Something, an @, something with a dot in it." A stricter pattern rejects
 * addresses that work — new top-level domains, plus-addressing, the long tail of
 * RFC 5322 — and the only way to actually know an address is real is to send to
 * it. Rejecting a customer's working email at the last step of a purchase costs
 * more than accepting a typo, which a confirmation screen catches anyway.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** §1 — India. Six digits, never starting zero. */
const PINCODE = /^[1-9][0-9]{5}$/;

/** An Indian mobile number: ten digits, first is 6–9. */
const MOBILE = /^[6-9][0-9]{9}$/;

/**
 * Strip everything a customer reasonably types around a phone number.
 *
 * `+91`, a leading `0`, spaces and hyphens. All four are how people write their
 * own number, and rejecting the format rather than reading it is the checkout
 * telling the customer they filled in their own phone number wrong.
 */
export function normalisePhone(raw: string): string {
  const digits = raw.replace(/[\s()+-]/g, '');
  if (digits.startsWith('91') && digits.length === 12) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return digits.slice(1);
  return digits;
}

/** Collapse runs of whitespace and trim. Names and addresses arrive pasted. */
function tidy(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Validate one submitted checkout.
 *
 * Returns *every* failing field rather than the first. A form that reveals one
 * error at a time turns a single correction into four round trips, and on the
 * checkout screen each one is a chance to leave.
 */
export function validateCheckout(input: Readonly<Record<string, string>>): CheckoutValidation {
  const errors: Record<string, string> = {};

  const email = tidy(input['email'] ?? '');
  if (email === '') {
    errors['email'] = 'Enter an email address so we can send your order confirmation.';
  } else if (!EMAIL.test(email)) {
    errors['email'] = 'Enter a complete email address, like name@example.com.';
  }

  const firstName = tidy(input['firstName'] ?? '');
  if (firstName === '') errors['firstName'] = 'Enter the first name for the delivery.';

  const lastName = tidy(input['lastName'] ?? '');
  if (lastName === '') errors['lastName'] = 'Enter the last name for the delivery.';

  const line1 = tidy(input['line1'] ?? '');
  if (line1 === '') {
    errors['line1'] = 'Enter the flat or house number and the street.';
  }

  const city = tidy(input['city'] ?? '');
  if (city === '') errors['city'] = 'Enter the town or city.';

  const province = tidy(input['province'] ?? '');
  if (province === '') errors['province'] = 'Enter the state.';

  const postalCode = tidy(input['postalCode'] ?? '');
  if (postalCode === '') {
    errors['postalCode'] = 'Enter the 6-digit pincode we should deliver to.';
  } else if (!PINCODE.test(postalCode)) {
    errors['postalCode'] = 'A pincode is 6 digits and does not start with 0 — check and re-enter it.';
  }

  const phone = normalisePhone(input['phone'] ?? '');
  if (phone === '') {
    errors['phone'] = 'Enter a mobile number — the courier calls it before delivery.';
  } else if (!MOBILE.test(phone)) {
    errors['phone'] = 'Enter a 10-digit Indian mobile number, starting 6, 7, 8 or 9.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const line2 = tidy(input['line2'] ?? '');

  return {
    ok: true,
    details: {
      email,
      firstName,
      lastName,
      line1,
      ...(line2 === '' ? {} : { line2 }),
      city,
      province,
      postalCode,
      phone,
    },
  };
}

/**
 * A quantity arriving from a form.
 *
 * `Number()` on `"3abc"` is `NaN` and on `""` is `0`, and both would otherwise
 * reach Medusa as a line quantity. The ceiling is not a stock check — the server
 * does that and is the only place that can — it is a bound on what is worth
 * sending at all.
 */
export function parseQuantity(raw: string | undefined, limit = 99): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > limit) return undefined;
  return value;
}
