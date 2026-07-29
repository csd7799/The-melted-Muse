import { model } from '@medusajs/framework/utils'

/**
 * §21.4 / §27.2 — a stock reservation.
 *
 * > "Stock is reserved when an order is placed and released if payment fails or
 * >  the order is cancelled. Prevents overselling during festive peaks." (§21.4)
 *
 * One row per (order, variant). A bundle produces one row per *component*, never
 * one for the bundle itself — the bundle holds no stock (§21.3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS TABLE IS THE CLAIM. THE LEDGER IS THE HISTORY.
 *
 * They are deliberately separate and both are needed. `stock_ledger` is
 * append-only and answers "how did the balance get here"; it is evidence, and it
 * is the wrong shape to ask "how much is spoken for right now" — that would be a
 * running sum over every movement the business has ever made, taken on every
 * add-to-cart.
 *
 * This table answers that question in one indexed read, and the invariant that
 * ties the two together is asserted inside the reservation transaction:
 *
 *     SUM(quantity WHERE state = 'held') ≤ stocked_quantity
 *
 * Nothing is deleted here either. A released reservation becomes `released`; a
 * fulfilled one becomes `consumed`. A row that vanished looks identical to one
 * that never existed, and those are very different things when a customer asks
 * why their order disappeared.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const StockReservation = model.define('stock_reservation', {
  id: model.id().primaryKey(),

  /**
   * The order this claim belongs to. Also the idempotency key: §27.2 requires
   * anything that moves stock be "safe to replay", and a payment provider that
   * retries must not reserve twice. A second call for an order that already
   * holds reservations returns the existing ones.
   */
  order_id: model.text(),

  /** The engine's `product_variant.id`. Not a foreign key — §4.2's module boundary. */
  variant_id: model.text(),

  /** Always positive. The sign lives in the ledger, not in the claim. */
  quantity: model.number(),

  /**
   * `held` — counted against available stock.
   * `released` — payment failed, order cancelled, or the TTL expired (§27.2).
   * `consumed` — the goods shipped; the claim became a permanent reduction.
   *
   * Only `held` participates in the availability sum. `released` and `consumed`
   * are kept for the same reason the ledger is: so the history is legible.
   */
  state: model.enum(['held', 'released', 'consumed']).default('held'),

  /**
   * When an unpaid hold stops counting. §43.3's machine names the effect
   * `reserve_stock_with_ttl`, and §27.2 lists "timeout" alongside payment failure
   * and cancellation as a release trigger.
   *
   * **Expiry does not release the row by itself.** A sweeper transitions it to
   * `released` and appends the compensating ledger entry, so the release is a
   * recorded event rather than a row quietly ageing out of a `WHERE` clause. The
   * availability sum therefore filters on `state`, not on this timestamp — one
   * definition of "held", not two that can disagree.
   */
  expires_at: model.dateTime().nullable(),
})
  .indexes([
    // THE HOT PATH. The availability sum inside the reservation transaction:
    // "how much of this variant is currently held?" It runs under an advisory
    // lock, so its cost is serialised contention on every checkout — a
    // sequential scan here would be felt on the busiest day of the year.
    { on: ['variant_id', 'state'] },

    // Release, expiry sweep, and "what is this order holding?" in the admin.
    { on: ['order_id'] },

    // One claim per order per variant. The uniqueness is what makes replay safe:
    // a retried checkout collides rather than doubling the hold. Reservation
    // planning aggregates a variant appearing in several cart lines into a single
    // demand before it gets here, so this constraint is reachable only by a
    // genuine replay.
    { on: ['order_id', 'variant_id'], unique: true, where: 'deleted_at IS NULL' },
  ])
