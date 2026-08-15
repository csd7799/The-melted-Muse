import { model } from '@medusajs/framework/utils'

/**
 * §5.4 — `pincode_serviceability`: "courier coverage, transit days, COD
 * availability — the delivery promise's first input".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * AN ABSENT ROW MEANS "NOT SERVICEABLE", NOT "PROBABLY FINE"
 *
 * India has roughly nineteen thousand delivery pincodes and no courier covers
 * all of them. This table holds the ones we have been told we can reach; a
 * pincode with no row is one nobody has confirmed, and the engine's own
 * capacity rule applies for the same reason (§38.3): the cases nobody thought
 * about are exactly the ones that must not accept work.
 *
 * The alternative — a national default of "3 days, COD available" — is a date a
 * customer plans a birthday around, invented by a fallback. §12.2 asks for a
 * date because a date is a promise.
 *
 * SIX DIGITS, NOT A PREFIX
 *
 * A three-digit prefix is a sorting district, not a delivery area: 400001 and
 * 400097 are both "Mumbai" and are not the same lane. Storing the full pincode
 * is what lets E11's Shiprocket serviceability sync write exactly what the
 * courier said, rather than an average of it.
 *
 * WHY TRANSIT IS NOT A COLUMN HERE
 *
 * Transit belongs to a courier × zone pair, not to a pincode — see
 * `courier-transit.ts`. Denormalising it into this table would mean nineteen
 * thousand rows to update when one courier changes one lane, which is how a
 * transit table stops being maintained.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §12.2, §20.1, §27.4
 * @see IMPLEMENTATION_ROADMAP.md E6 — "pincode serviceability and courier transit lookup"
 * @see IMPLEMENTATION_ROADMAP.md E11 — Shiprocket is what keeps this current
 */
export const PincodeServiceability = model.define('pincode_serviceability', {
  id: model.id().primaryKey(),

  /** Six digits, first non-zero. The `CHECK` is in the migration. */
  pincode: model.text(),

  /**
   * The courier's own zone name for this pincode — `metro`, `rest_of_india`,
   * `north_east`, and so on. Joined to `courier_transit` for the day count.
   */
  zone: model.text(),

  /**
   * Which courier serves it. Free text rather than an enum: §3's open/closed
   * principle says a new courier partner arrives as data behind an existing
   * port, not as a migration and an `if` branch.
   */
  courier_code: model.text(),

  /**
   * False for a pincode the courier has confirmed it does NOT reach. Distinct
   * from an absent row, which means "not yet known" — the customer sees the same
   * message either way, but only one of the two is a gap in our data, and a
   * nightly sync needs to be able to tell them apart.
   */
  serviceable: model.boolean().default(true),

  /**
   * §20.1 — COD is a per-pincode courier capability before it is a business
   * rule. The value ceiling and the custom-item flag are applied on top of this
   * at checkout; this column can only ever take COD away.
   */
  cod_available: model.boolean().default(false),

  /** When the courier last told us. A stale row is a promise made from old data. */
  verified_at: model.dateTime().nullable(),
})
  .indexes([
    // THE HOT PATH — one exact-match read per delivery estimate, on the PDP and
    // in the cart. Unique because two rows for one pincode are two answers, and
    // nothing here says which wins.
    { on: ['pincode'], unique: true, where: 'deleted_at IS NULL' },

    // The sync's own query: "everything this courier serves", to diff against
    // what it now says it serves.
    { on: ['courier_code', 'zone'] },
  ])
