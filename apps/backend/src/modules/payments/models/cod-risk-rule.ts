import { model } from '@medusajs/framework/utils'

/**
 * §5.4 / §20.1 — `cod_risk_rule`: "value ceiling, pincode rules, blocklist. Cold
 * start is a value ceiling plus a manual list."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONLY INPUT TO THE COD DECISION THAT LEARNS
 *
 * `decideCod` in `@tmm/checkout` takes four inputs. Three are static facts about
 * a request — what is in the cart, what it costs, whether the courier carries COD
 * there. This table is the fourth, and it is the one that changes: §20.1 says RTO
 * outcomes feed back into it, *"so the list learns"*.
 *
 * A refused parcel costs the goods plus both legs of freight, and on a
 * personalised item the goods are unsellable. That is why the list exists at all,
 * and why it is data rather than a constant: a pincode that produced three
 * refusals in a festive week has to be blockable **that afternoon**, not in the
 * next deploy.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY ONE TABLE FOR TWO KINDS OF SUBJECT
 *
 * A pincode block and a repeat-refuser block are the same decision — "do not ship
 * unpaid goods on the strength of this" — recorded against different subjects.
 * `subject_type` says which. Two tables would need two reads on the checkout path
 * and two admin screens, for one rule.
 *
 * WHY THE CUSTOMER SUBJECT IS A HASH
 *
 * `subject_value` for a `customer` row holds a hash of the identity (email or
 * phone), never the identity. §19's redaction rules apply to anything persisted
 * for analysis, and this row is read on every COD checkout and logged with the
 * decision. The hash answers the only question §20.1 asks — *is this the person
 * who refused three parcels* — and answers nothing else, which is the point.
 *
 * A hash also survives the retention purge (§30.3) intact: the customer record can
 * be deleted and the risk signal remains, without holding personal data to do it.
 *
 * @see packages/checkout/src/cod.ts — the decision this feeds
 * @see IMPLEMENTATION_ROADMAP.md G15 — "COD/RTO risk inputs undefined"
 */
export const CodRiskRule = model
  .define('cod_risk_rule', {
    id: model.id().primaryKey(),

    /**
     * `pincode` — a delivery area we will not send unpaid goods to.
     * `customer` — §20.1's repeat-refuser list, keyed by identity hash.
     */
    subject_type: model.enum(['pincode', 'customer']),

    /** Six digits for a `pincode` row; a hash for a `customer` row. See the header. */
    subject_value: model.text(),

    /**
     * Why. Free text, and **required** — the migration forbids an empty string.
     *
     * Not decoration. A blocklist without reasons becomes unmaintainable within a
     * season: nobody dares remove an entry they cannot explain, so the list only
     * ever grows and eventually refuses COD to a city. The reason is what makes
     * removal a decision rather than a gamble.
     */
    reason: model.text(),

    /**
     * How many refused parcels are behind this row. Zero for a manual entry made
     * on judgement rather than history.
     *
     * Stored rather than counted from orders because the orders it counts may
     * have been purged by the time anyone asks (§30.3), and because the count is
     * what an operator sorts by when deciding what to review.
     */
    rto_count: model.number().default(0),

    /**
     * When the block lifts by itself. Null means indefinite.
     *
     * Expiry exists because a permanent block on a pincode is a decision nobody
     * revisits, and a courier's performance in an area genuinely changes. A dated
     * block is one the business is forced to re-take.
     */
    expires_at: model.dateTime().nullable(),

    /** Who added it (§30.1 — this is a decision with a commercial effect). */
    created_by: model.text().nullable(),
  })
  .indexes([
    /**
     * The checkout read: "is this subject blocked". Unique on the pair, because
     * two rows for one subject are two answers and nothing says which wins — and
     * because the admin's "block this pincode" must be idempotent when clicked
     * twice.
     */
    { on: ['subject_type', 'subject_value'], unique: true, where: 'deleted_at IS NULL' },

    /** The review queue: what is blocked, worst first. */
    { on: ['rto_count'] },
  ])

export default CodRiskRule
