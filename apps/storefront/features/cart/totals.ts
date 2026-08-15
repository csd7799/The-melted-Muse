/**
 * §18.1's cart arithmetic.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS COMPUTED HERE, AND WHAT IS NOT
 *
 * §27.2 puts price on the server: "the browser never sends a price", and the
 * commerce engine owns the line totals, the tax and the shipping cost. Nothing
 * in this file recomputes any of them.
 *
 * What it does compute is the **presentation arithmetic** §18.1 asks for —
 * "add ₹250 more for free shipping" — which is a subtraction on a number the
 * server already sent. That is a different thing from pricing, and putting it in
 * a pure function means the same rule renders in the cart, in the mini-cart and
 * in the checkout summary rather than being written three times with three
 * off-by-one errors.
 *
 * EVERY AMOUNT IS INTEGER PAISE (§43.4). A float rupee amount is how ₹1,299.00
 * becomes ₹1,298.99 between the cart and the invoice.
 *
 * NO CLOCK, NO FETCH, NO REACT. Testable at its boundaries, which for a
 * free-shipping threshold is the whole of the behaviour: one paisa under and one
 * paisa over are the only two cases that matter, and they are the two nobody
 * checks by hand.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.1 Cart
 * @see §43.4 Integer minor units everywhere
 */

/**
 * §18.1's free-shipping threshold, in paise.
 *
 * ₹999, matching the announcement bar and the PDP's shipping copy. It is a
 * merchandising number rather than a cost recovery one, so it belongs where a
 * merchandiser can see it — here today, in the admin when E8 builds it.
 *
 * Stated once. The failure mode of three copies is a bar that says ₹999, a cart
 * that says ₹1,000 and a checkout that charges for delivery on an order of
 * ₹999.50 — which is the kind of thing a customer screenshots.
 */
export const FREE_SHIPPING_THRESHOLD_MINOR = 99_900;

export interface FreeShippingProgress {
  /** Has the order already qualified? */
  readonly qualified: boolean;
  /** Paise still to add. `0` once qualified. */
  readonly remainingMinor: number;
  /** 0–1, for the progress bar's width. Clamped, never above 1. */
  readonly fraction: number;
  readonly thresholdMinor: number;
}

/**
 * "Add ₹250 more for free shipping" (§18.1).
 *
 * `subtotalMinor` is the goods total **before** shipping and after discounts —
 * which is the number a customer can act on. Including shipping would make the
 * bar move as the estimate loads; including tax would make the threshold
 * effectively lower for one state than another, and a threshold that varies by
 * where you live is one the announcement bar cannot state.
 *
 * The boundary is inclusive: an order of exactly ₹999 qualifies. §18.1 says
 * "free shipping over ₹999" nowhere — the copy everywhere else in the site says
 * "over ₹999", and this is the one place that ambiguity has to be resolved. It
 * is resolved in the customer's favour, because the alternative is a cart that
 * shows ₹0.00 remaining and still charges for delivery.
 */
export function freeShippingProgress(
  subtotalMinor: number,
  thresholdMinor: number = FREE_SHIPPING_THRESHOLD_MINOR,
): FreeShippingProgress {
  const subtotal = Math.max(0, Math.trunc(subtotalMinor));
  const threshold = Math.max(0, Math.trunc(thresholdMinor));

  // A threshold of zero means free shipping always. Dividing by it below would
  // produce NaN and a progress bar with no width, so it is answered first.
  if (threshold === 0 || subtotal >= threshold) {
    return { qualified: true, remainingMinor: 0, fraction: 1, thresholdMinor: threshold };
  }

  return {
    qualified: false,
    remainingMinor: threshold - subtotal,
    fraction: subtotal / threshold,
    thresholdMinor: threshold,
  };
}

/** One line's contribution, for the summary. */
export interface LineAmount {
  readonly unitPriceMinor: number;
  /** §14.3 — personalisation is priced per line, server-side (E4.6). */
  readonly personalisationMinor: number;
  readonly quantity: number;
}

export interface CartTotals {
  /** Goods, including personalisation, before shipping and discounts. */
  readonly subtotalMinor: number;
  /** §18.2 — "personalisation charges itemised". Summed across every line. */
  readonly personalisationMinor: number;
  readonly itemCount: number;
  readonly lineCount: number;
}

/**
 * Sum the lines.
 *
 * Personalisation is summed **separately as well as into the subtotal**, because
 * §18.2 requires the order summary to itemise it: "including personalisation
 * charges itemised, taxes, and shipping. No surprises at the final step." A
 * total that folds a ₹149 personalisation charge into a line price is a total
 * the customer cannot reconcile against the price they saw on the PDP.
 *
 * Multiplication before addition, on integers throughout. Three lines of ₹333.33
 * summed as rupees and then converted lose a paisa; summed as paise they cannot.
 */
export function cartTotals(lines: readonly LineAmount[]): CartTotals {
  let subtotalMinor = 0;
  let personalisationMinor = 0;
  let itemCount = 0;

  for (const line of lines) {
    const quantity = Math.max(0, Math.trunc(line.quantity));
    subtotalMinor += (line.unitPriceMinor + line.personalisationMinor) * quantity;
    personalisationMinor += line.personalisationMinor * quantity;
    itemCount += quantity;
  }

  return { subtotalMinor, personalisationMinor, itemCount, lineCount: lines.length };
}
