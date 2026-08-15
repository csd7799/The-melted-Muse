import { model } from '@medusajs/framework/utils'

/**
 * The handful of numbers the promise needs that are not per-date and not
 * per-pincode: which weekdays the studio is closed, what time the van leaves on
 * an ordinary day, how far ahead to look, and how long a customer gets to
 * approve a proof.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A TABLE AND NOT A CONSTANT
 *
 * Every one of these is a number the owner changes in a hurry during a festive
 * week — §38.3's whole warning — and a constant means a deploy. They were
 * `PROVISIONAL` comments in the storefront until now, which is worse: the value
 * that determined a customer's delivery date lived in a client bundle, where
 * changing it required a release and nobody could see what it had been.
 *
 * WHY KEY/VALUE AND NOT FOUR COLUMNS
 *
 * A four-column single-row table needs a "there is exactly one row" constraint
 * that nothing enforces, and adding the fifth setting is a migration. The
 * trade-off is that the value is untyped in the database — so the `CHECK` below
 * closes the key set, and `DeliveryModuleService` parses each value and refuses
 * a malformed one rather than falling back. A setting that silently reverts to a
 * default when someone fat-fingers it is how a cut-off becomes wrong for a week
 * without anyone noticing.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §36.1 — the daily dispatch cut-off
 * @see §37.1 — the proof-response SLA the allowance comes from
 */
export const DeliverySetting = model.define('delivery_setting', {
  id: model.id().primaryKey(),

  /**
   * A closed set, enforced by `CHECK` in the migration:
   *
   * - `weekly_off_days` — JSON array of `getUTCDay()` numbers. `[0]`, not
   *   `[0,6]`: the studio works Saturdays, and assuming a Western week silently
   *   adds a day to every promise.
   * - `default_dispatch_cutoff_minutes` — §36.1, minutes past midnight.
   * - `default_proof_turnaround_days` — §37.1's allowance, in CALENDAR days.
   * - `max_search_days` — how far forward the capacity search runs before it
   *   gives up and says so.
   */
  key: model.text(),

  /**
   * A JSON **string**, so an array and a number can share one column:
   * `"[0]"`, `"840"`.
   *
   * Text rather than `jsonb`, and the reason is the ORM rather than the
   * database. Medusa types a `json()` column as `Record<string, unknown>` — an
   * object — so neither `[0]` nor `840` can be written to one without a cast,
   * and the natural way out is to wrap every value in a pointless envelope
   * (`{ value: [0] }`) that every reader then has to unwrap.
   *
   * Storing the JSON text keeps the values themselves honest and puts the
   * parsing where it was always going to be anyway: `DeliveryModuleService`
   * parses each one and REFUSES a malformed value rather than falling back —
   * see `readInteger` and `readDayList` there for why that asymmetry matters.
   */
  value: model.text(),

  /** For the admin screen. The reason a number is that number outlives whoever set it. */
  note: model.text().nullable(),
}).indexes([{ on: ['key'], unique: true, where: 'deleted_at IS NULL' }])
