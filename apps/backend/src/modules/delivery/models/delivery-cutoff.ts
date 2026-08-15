import { model } from '@medusajs/framework/utils'

/**
 * §5.4 — `delivery_cutoff`: "daily dispatch cut-off and festive cut-off calendar
 * (§36.1, §38.2)".
 *
 * One table, three kinds of day, because they are all *the same fact about a
 * date* and splitting them into three tables would mean three queries per
 * estimate and three admin screens for one calendar.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE KINDS, AND WHY A FESTIVE DATE IS NOT A CLOSURE
 *
 * `closure` — the workshop is shut. Diwali day itself, a public holiday, the
 *   week the studio moves. Feeds `WorkingCalendar.holidays`; production and
 *   dispatch skip it.
 *
 * `cutoff_override` — open, but the van leaves at a different time. §36.1's
 *   cut-off is normally one number in `delivery_setting`; the day before a
 *   festival it is 11:00, not 14:00. Feeds `dispatchCutoffMinutes`.
 *
 * `festive` — a date the customer is **buying for**. Not a closure and not a
 *   cut-off: nothing about our operations changes, but if the promise lands
 *   after it the storefront must say so plainly rather than show a date that
 *   quietly misses Diwali. Feeds `FestiveDate[]`, and §38.2 is explicit that
 *   this is said out loud.
 *
 * Conflating the third with the first is the mistake this discriminator exists
 * to prevent, and it is an easy one: both are "Diwali" in the calendar, and one
 * of them closes the workshop while the other is the reason anybody is ordering.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §36.1 — the daily dispatch cut-off
 * @see §38.2 — festive cut-offs, stated rather than hidden
 */
export const DeliveryCutoff = model.define('delivery_cutoff', {
  id: model.id().primaryKey(),

  /** `YYYY-MM-DD`, shop-local. Text for the same reason as `production_capacity.date`. */
  date: model.text(),

  kind: model.enum(['closure', 'cutoff_override', 'festive']),

  /**
   * Minutes past shop-local midnight. Required for `cutoff_override`, null for
   * the other two — the migration's `CHECK` enforces that pairing, because a
   * `cutoff_override` with no time is a row that changes nothing and reads like
   * one that does.
   */
  dispatch_cutoff_minutes: model.number().nullable(),

  /**
   * What to call it. Customer-visible for `festive` — this is the string in
   * "that is after Diwali" — and staff-visible for the other two, which is why
   * it is required rather than optional: an unexplained closed day is a support
   * ticket in three months.
   */
  label: model.text(),
})
  .indexes([
    // The estimate reads the whole window in one query: "every calendar fact
    // between today and the horizon".
    { on: ['date'] },

    // One row per kind per date. Two closures for one day are a duplicate; two
    // cut-off overrides are two answers to what time the van leaves.
    { on: ['date', 'kind'], unique: true, where: 'deleted_at IS NULL' },
  ])
