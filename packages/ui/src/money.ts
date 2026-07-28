/**
 * The Melted Muse — money formatting
 *
 * Split out of `price.tsx` for one reason: §32 requires high coverage on money
 * logic, and a `.tsx` module cannot be imported by Node's native test runner
 * because type stripping does not handle JSX. Logic that must be tested does not
 * live in a file that cannot be.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * MONEY IS AN INTEGER IN MINOR UNITS. THERE IS NO OPTION.
 *
 * TECHNICAL_ARCHITECTURE.md §5.6 and §43.4: "Money is an integer in minor units
 * (paise) with an explicit currency, everywhere — including analytics payloads.
 * No floating point at any layer."
 *
 * This is where that rule is most easily broken, because a designer thinks in
 * rupees and a `number` parameter accepts `1499.5` without complaint. So a
 * non-integer throws rather than rendering something plausible, and the single
 * division by 100 happens here at the display boundary and nowhere else.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Currencies the store prices in. One today; the type is the extension point. */
export type Currency = 'INR';

/** Minor units per major unit. 100 paise to the rupee. */
const MINOR_UNITS_PER_MAJOR = 100;

/**
 * Format an integer minor-unit amount for display.
 *
 * The only place a division by 100 is permitted.
 *
 * @throws TypeError when given a non-integer — a rupee value has reached a
 *         boundary that accepts only paise, and rendering it would hide a bug
 *         that surfaces later as a payment mismatch.
 *
 * @example formatMoney(149900) // "₹1,499"
 */
export function formatMoney(amountMinor: number, currency: Currency = 'INR'): string {
  assertMinorUnits(amountMinor);

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amountMinor / MINOR_UNITS_PER_MAJOR);
}

/**
 * Throw unless the value is a legal minor-unit amount.
 *
 * Exported so any boundary that accepts money can apply the same check — the
 * cart, the studio's surcharge display, an analytics payload (§34.2 requires
 * minor units there too).
 */
export function assertMinorUnits(amountMinor: number): void {
  if (!Number.isInteger(amountMinor)) {
    throw new TypeError(
      `Money must be an integer in minor units (paise). Received ${amountMinor}. ` +
        `A rupee value reached a boundary that only accepts paise.`,
    );
  }
}
