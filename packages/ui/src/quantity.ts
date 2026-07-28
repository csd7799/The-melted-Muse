/**
 * The Melted Muse — quantity rules (§5.4, Quantity stepper)
 *
 * §5.4: *"Minimum 44×44px touch targets; respects stock limits and per-order
 * maximums."*
 *
 * The rules live here rather than in `quantity-stepper.tsx` because Node's
 * native type stripping cannot import JSX — logic inside a `.tsx` is logic no
 * test in this package can reach. Keeping it in a `.ts` module is what makes
 * "respects stock limits" an assertion instead of a claim.
 *
 * Nothing here is React-aware. Same inputs, same outputs, no DOM.
 *
 * @see §5.4  Component library
 * @see §33.2 A limit must state the problem AND the remedy
 * @see §5.5  Never signal with colour alone
 */

/** The constraints a quantity must satisfy. */
export interface QuantityLimits {
  /** Fewest units orderable. Defaults to 1 — zero means "remove", not "quantity". */
  readonly min?: number;
  /** Units in stock. `undefined` when stock is not tracked for this item. */
  readonly stock?: number;
  /**
   * Per-order cap, independent of stock.
   *
   * §5.4 names this separately from stock on purpose: a made-to-order candle may
   * be capped at 10 per order by production capacity while stock is irrelevant.
   */
  readonly perOrderMax?: number;
}

/** Why a requested quantity could not be used verbatim. */
export type QuantityRefusal = 'below_minimum' | 'stock_limited' | 'per_order_limited';

/** The outcome of applying the limits to a requested quantity. */
export interface QuantityResult {
  /** The quantity to use. Always within the limits. */
  readonly value: number;
  /** `null` when the request was already legal. */
  readonly refusal: QuantityRefusal | null;
  /**
   * What to tell the customer, or `null` when nothing was changed.
   *
   * §33.2 requires a limit to state the problem AND the remedy — "Only 4 left in
   * stock" tells someone what happened; it does not tell them what they now
   * have. Every message here does both.
   */
  readonly message: string | null;
}

/** The default floor. Zero is a removal, which a stepper does not express. */
export const DEFAULT_MINIMUM = 1;

/**
 * The effective ceiling: the tighter of stock and the per-order cap.
 *
 * `undefined` when neither applies — an untracked, uncapped item has no ceiling,
 * and inventing one here would silently cap a product nobody meant to cap.
 */
export function effectiveMaximum(limits: QuantityLimits): number | undefined {
  const candidates = [limits.stock, limits.perOrderMax].filter(
    (candidate): candidate is number => candidate !== undefined,
  );
  return candidates.length === 0 ? undefined : Math.min(...candidates);
}

/**
 * Apply the limits to a requested quantity.
 *
 * Clamps rather than rejects. A stepper that refuses to move leaves the customer
 * guessing; one that stops at the ceiling and says why does not. The refusal
 * code is returned alongside so the caller can distinguish "we have four" from
 * "you may order four" — §5.4 lists them separately because they mean different
 * things to a customer, and merging them produces the wrong message.
 *
 * A non-finite or fractional request is floored to the minimum rather than
 * throwing: this runs on typed input, where `NaN` is one keystroke away.
 */
export function clampQuantity(requested: number, limits: QuantityLimits = {}): QuantityResult {
  const min = limits.min ?? DEFAULT_MINIMUM;
  const max = effectiveMaximum(limits);

  if (!Number.isFinite(requested)) {
    return { value: min, refusal: 'below_minimum', message: messageForMinimum(min) };
  }

  const whole = Math.floor(requested);

  if (whole < min) {
    return { value: min, refusal: 'below_minimum', message: messageForMinimum(min) };
  }

  if (max !== undefined && whole > max) {
    /**
     * Stock is reported first when both bind at the same number. "Only 4 left"
     * is the more actionable of the two — it tells the customer the constraint
     * may disappear, where a per-order cap will not.
     */
    const stockBinds = limits.stock !== undefined && limits.stock === max;

    return stockBinds
      ? { value: max, refusal: 'stock_limited', message: messageForStock(max) }
      : { value: max, refusal: 'per_order_limited', message: messageForPerOrder(max) };
  }

  return { value: whole, refusal: null, message: null };
}

/** Whether the quantity can go no lower. */
export function atMinimum(value: number, limits: QuantityLimits = {}): boolean {
  return value <= (limits.min ?? DEFAULT_MINIMUM);
}

/** Whether the quantity can go no higher. */
export function atMaximum(value: number, limits: QuantityLimits = {}): boolean {
  const max = effectiveMaximum(limits);
  return max !== undefined && value >= max;
}

/* ========================================================================== *
 * MESSAGES
 *
 * Plain sentences, not codes. §33.2's rule is that the customer is told what
 * happened and what to do about it; a component that renders `stock_limited`
 * has satisfied a type checker and nobody else.
 * ========================================================================== */

function units(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

function messageForMinimum(min: number): string {
  return `The smallest order is ${units(min)}. Quantity set to ${min}.`;
}

function messageForStock(max: number): string {
  return `Only ${units(max)} left in stock. Quantity set to ${max}.`;
}

function messageForPerOrder(max: number): string {
  return `A maximum of ${units(max)} can be ordered at once. Quantity set to ${max}.`;
}
