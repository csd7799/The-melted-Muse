/**
 * Integer paise, and the one place a rupee amount is split without losing a
 * paisa.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS HERE AND NOT IMPORTED FROM `@tmm/checkout`
 *
 * `@tmm/checkout` has its own `MinorUnits` and its own `assertMinor`, and so
 * does `@tmm/personalisation-core`. That repetition is deliberate and it is the
 * repository's existing pattern: these are *primitives*, not rules — `number`
 * with a name, and one predicate that says "whole and safe". A rule with two
 * implementations has two behaviours; a type alias with two declarations has
 * one.
 *
 * What is emphatically **not** duplicated is `apportion`. Splitting one amount
 * across several lines so the parts sum exactly is a rule, it is subtle, and two
 * implementations of it would eventually disagree by a paisa on a statutory
 * document. It lives here, in the package that issues the document, and nowhere
 * else in the system.
 *
 * Keeping it here is also what lets both packages stay zero-dependency, which is
 * what lets the whole of `packages/` run under `node --test` with nothing
 * installed and nothing built.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { TaxDataError } from './place-of-supply.ts'

/**
 * Integer paise. §43.4: money is an integer in minor units with an explicit
 * currency, at every layer. ₹1,299 is `129_900`.
 */
export type MinorUnits = number

export function assertMinor(value: number, what: string): void {
  if (!Number.isInteger(value)) {
    throw new TaxDataError(
      `${what} is ${value}, which is not an integer. §43.4: money is an integer in paise — a ` +
        'float here becomes a rounding difference on a tax return.',
    )
  }
  if (!Number.isSafeInteger(value)) {
    throw new TaxDataError(`${what} is ${value}, beyond the safe integer range.`)
  }
}

/**
 * Split `amount` across `weights` so that the parts sum **exactly** to `amount`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NOT A ONE-LINER
 *
 * A ₹100 order discount across three lines of ₹33.33 cannot be divided into
 * three equal integer paise. Rounding each share independently loses or invents
 * a paisa — and that paisa lands on a **GST invoice**, where the tax lines must
 * sum to the invoice total or the return does not reconcile (§30.4).
 *
 * The largest-remainder method fixes it: floor every share, then hand the
 * leftover paise out one at a time to the lines with the largest discarded
 * fraction. Deterministic, order-stable, and exact.
 *
 * Used for the order-level discount, for shipping and gift wrap on a composite
 * supply, and for a partial credit note — all of which are charged once and must
 * be taxed per line.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function apportion(
  amount: MinorUnits,
  weights: readonly MinorUnits[],
): readonly MinorUnits[] {
  assertMinor(amount, 'Amount to apportion')
  if (amount < 0) {
    throw new TaxDataError('Cannot apportion a negative amount.')
  }
  if (weights.length === 0) {
    throw new TaxDataError('Cannot apportion across zero weights; there is nowhere to put it.')
  }
  for (const weight of weights) {
    assertMinor(weight, 'Apportionment weight')
    if (weight < 0) throw new TaxDataError('Apportionment weights must not be negative.')
  }

  const total = weights.reduce((running, weight) => running + weight, 0)

  // Every weight is zero — a fully-discounted order, say. Spread evenly rather
  // than dividing by zero; the alternative is a NaN that reaches an invoice.
  if (total === 0) {
    const base = Math.floor(amount / weights.length)
    const shares = weights.map(() => base)
    let leftover = amount - base * weights.length
    for (let index = 0; leftover > 0; index += 1, leftover -= 1) {
      shares[index] = (shares[index] ?? 0) + 1
    }
    return shares
  }

  const exact = weights.map((weight) => (amount * weight) / total)
  const shares = exact.map((value) => Math.floor(value))
  let leftover = amount - shares.reduce((running, share) => running + share, 0)

  // Largest discarded fraction first; ties broken by original position, so the
  // result is stable across runs and reproducible from the stored order.
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => (b.fraction === a.fraction ? a.index - b.index : b.fraction - a.fraction))

  for (const { index } of order) {
    if (leftover <= 0) break
    shares[index] = (shares[index] ?? 0) + 1
    leftover -= 1
  }

  return shares
}
