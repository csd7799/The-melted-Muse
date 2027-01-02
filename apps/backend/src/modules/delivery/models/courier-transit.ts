import { model } from '@medusajs/framework/utils'

/**
 * Courier transit: dispatch → doorstep, per courier per zone.
 *
 * The second half of E6's "pincode serviceability and courier transit lookup".
 * `pincode_serviceability` says *whether* and *which zone*; this says *how long*.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE COUNT IS CALENDAR DAYS, AND THAT IS AN OPEN QUESTION (OQ7)
 *
 * `@tmm/delivery-promise` counts production and dispatch in OUR working days and
 * transit in calendar days, because couriers in India commonly deliver on
 * Saturdays and our holidays are not theirs. That default is still unverified:
 * Shiprocket's documentation does not state the calendar behind its own
 * estimate, and the answer differs per courier partner anyway.
 *
 * OQ7's re-scoped resolution is to stop counting days at all and read the
 * courier's `etd` date, which already carries that courier's calendar. This
 * table is shaped so that is a column addition rather than a rewrite: `days` is
 * what we have today, and it is explicitly named as the fallback rather than as
 * the answer.
 *
 * WHY A GUARANTEED MAXIMUM AND NOT AN AVERAGE
 *
 * `days` is the number the promise is made from. A courier's median transit is
 * the wrong input for a date a customer plans a birthday around — half of all
 * orders would be late by construction. §16.1 names deadline risk the #1
 * conversion barrier, and being a day pessimistic costs a conversation while
 * being a day optimistic costs the occasion.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see docs/archive/OPEN_QUESTIONS.md OQ7
 * @see IMPLEMENTATION_ROADMAP.md E11 — Shiprocket rates
 */
export const CourierTransit = model.define('courier_transit', {
  id: model.id().primaryKey(),

  courier_code: model.text(),

  /** Matches `pincode_serviceability.zone`. Not a foreign key — it is a label, not an entity. */
  zone: model.text(),

  /**
   * Calendar days from dispatch to doorstep, as a figure we are willing to
   * promise on. Zero is legal and means same-day, which is a real service in a
   * metro and must not be excluded by an over-eager `> 0` constraint.
   */
  days: model.number(),

  /**
   * `surface` or `air`, as the courier prices it. Present so a second service
   * level is a row rather than a schema change; the promise reads the fastest
   * level available for the zone.
   */
  service_level: model.enum(['surface', 'air']).default('surface'),
})
  .indexes([
    // The lookup, immediately after the pincode read. Unique per
    // (courier, zone, service level): two transit figures for one lane are two
    // promises, and the slower one would always be the one nobody meant.
    { on: ['courier_code', 'zone', 'service_level'], unique: true, where: 'deleted_at IS NULL' },
  ])
