import { model } from '@medusajs/framework/utils'

/**
 * §5.3 / §21.4 — `production_capacity`: how much the workshop can make on a day.
 *
 * > "date, capability, slots_total, slots_used. `capability ∈ pour | embroidery
 * >  | print`. Unique on (date, capability). Read by delivery promise,
 * >  decremented on transition to `in_production` (§21.4)."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IT LIVES HERE BECAUSE THIS IS WHAT READS IT
 *
 * The roadmap files this as **E5.10**, inside the proofing and production
 * pipeline, and the dependency graph reads `E5.10 capacity ──► E6 delivery
 * promise`. E5 has not been built; E6 has. A table that only its future writer
 * owns is a table the delivery promise cannot read, which is precisely the gap
 * this work closes.
 *
 * So the delivery module owns the rows and E5's pipeline will decrement them
 * through this module's service (§4.2 — a module's only public surface is its
 * index). That is the right way round in any case: capacity exists to be
 * *promised against*, and the writer arriving later does not change who the
 * table is for.
 *
 * A DAY WITH NO ROW IS CLOSED, NOT UNLIMITED
 *
 * The engine treats a missing row as no capacity, and this table is deliberately
 * not backfilled with an optimistic default. Capacity is planned for the days
 * someone thought about; the days nobody thought about are the ones that must
 * not accept work. §38.3 names the opposite default — a festive week quietly
 * over-promising — as the #1 seasonal failure mode.
 *
 * The cost is real and is accepted: a horizon that runs out silently stops
 * promising dates. `DeliveryModuleService.capacityHorizon` reports how far the
 * calendar is planned so the admin can say so out loud.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §21.4, §38.3
 * @see IMPLEMENTATION_ROADMAP.md E5.10 — the pipeline that will decrement this
 */
export const ProductionCapacity = model.define('production_capacity', {
  id: model.id().primaryKey(),

  /**
   * `YYYY-MM-DD`, shop-local (Asia/Kolkata). **Text, not a date column.**
   *
   * A `timestamptz` would be normalised to UTC, and 2026-11-08 in Asia/Kolkata
   * is 2026-11-07T18:30Z — so a naive read back gives the day before, on every
   * row, forever. `@tmm/delivery-promise` works in shop-local ISO date strings
   * for the same reason, and matching it means no conversion sits between the
   * planner's calendar and the promise.
   */
  date: model.text(),

  /** §21.4's three pools. Mirrors `CAPABILITIES` in `@tmm/delivery-promise`. */
  capability: model.enum(['pour', 'embroidery', 'print']),

  /** What the workshop can take on that day. Zero means planned-and-closed. */
  slots_total: model.number().default(0),

  /**
   * What is already committed. Incremented on the transition to `in_production`
   * (§21.4) — never by the delivery promise, which only reads.
   */
  slots_used: model.number().default(0),

  /** Why the number is the number: "Diwali surge staff", "Ravi on leave". */
  note: model.text().nullable(),
})
  .indexes([
    // §5.3's stated constraint, and the read the promise performs for every
    // capacity-gated line: "this capability's slots across the search horizon".
    { on: ['date', 'capability'], unique: true, where: 'deleted_at IS NULL' },

    // The planner's view and the horizon check: "everything from today onward".
    { on: ['date'] },
  ])
