import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `qc_record`. Roadmap **E5** (§36.3).
 *
 * > "order_line_item_id, checklist_version, passed, failed_checks[], actor_id.
 * >  §36.3's checklist as data, so §34's remake rate has a cause attached."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CLAUSE THAT JUSTIFIES THE TABLE
 *
 * *"so §34's remake rate has a cause attached."*
 *
 * §43.3 already routes a QC failure to `remake` and records its cost. A rate with
 * a cost and no cause is a number that can only be watched, not acted on: 6%
 * remakes tells the owner to worry, and `failed_checks: ['registration_offset']`
 * on nineteen of twenty-two of them tells them to recalibrate one machine.
 *
 * `checklist_version` is here for the same reason. A checklist changes — items are
 * added the first time something is missed — and a `passed: true` from March is a
 * weaker claim than one from November if four checks were added in between.
 * Without the version, the rate silently improves every time the checklist is
 * shortened.
 *
 * FOR EMBROIDERY, THIS IS THE ONLY COMPARISON THERE IS
 *
 * D3's stated consequence: the teddy proof is a *rendered simulation*, and §36.2
 * step 8's QC compares the physical stitch-out to the approved proof, **not to a
 * file**. For a printed line, a QC failure can be traced back to the artefact; for
 * an embroidered one, this row is the whole record of that judgement.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §36.3, §36.2 step 8, §34, DECISIONS.md D3
 */
export const QcRecord = model.define('qc_record', {
  id: model.id().primaryKey(),

  /** The engine's ids. Not foreign keys — §4.2. */
  order_line_item_id: model.text(),
  order_id: model.text(),

  /**
   * The proof the physical unit was compared against.
   *
   * Nullable, because a non-personalised line passes through QC too and has no
   * proof. For a personalised one it is required by a CHECK in the migration:
   * "passed QC" without naming what it was checked against is not a check.
   */
  proof_id: model.text().nullable(),

  /**
   * Which revision of §36.3's checklist was applied. e.g. `2026-11-a`.
   *
   * Text rather than an integer so it can carry a date, which is what somebody
   * comparing two quarters actually needs to see.
   */
  checklist_version: model.text(),

  passed: model.boolean(),

  /**
   * The check ids that failed, as a JSON array. Empty on a pass.
   *
   * An array rather than a single `failure_reason`, because a unit that failed
   * registration *and* has a colour shift has two causes and recording one of them
   * makes the other invisible to §34.
   *
   * The pairing with `passed` is enforced by a CHECK: a pass with failures listed,
   * or a failure with none, is a row that means nothing.
   */
  failed_checks: model.json().nullable(),

  /**
   * Who inspected it. Never a system actor — §36.3's checklist is a person
   * looking at an object, and a `system` value here would be an inspection that
   * did not happen.
   */
  actor_id: model.text(),

  inspected_at: model.dateTime(),

  /**
   * The attempt number. 1 for the first pass through production, 2 after a remake.
   *
   * §34's remake rate is a ratio and this is its denominator's other half: two
   * failures on one line is one remade unit, not two, and without this the rate
   * counts inspections rather than units.
   */
  attempt: model.number().default(1),

  /** A photograph of the failure. What makes a cause reviewable rather than asserted. */
  photo_url: model.text().nullable(),

  notes: model.text().nullable(),
})
  .indexes([
    // §34's reports: failures over a period, and the remake rate's numerator.
    // Partial on failures, because passes are the overwhelming majority and are
    // never what the report is looking for.
    { on: ['inspected_at'], where: 'passed = false AND deleted_at IS NULL' },

    // "What happened to this unit?" — including across remakes, which is why the
    // attempt is in the key rather than the row being replaced.
    { on: ['order_line_item_id', 'attempt'] },

    { on: ['order_id'] },

    // "Has the checklist change made things look better or worse?" — the read that
    // stops a shortened checklist reading as an improvement.
    { on: ['checklist_version', 'passed'] },
  ])
