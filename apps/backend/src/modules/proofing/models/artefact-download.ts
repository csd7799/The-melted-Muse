import { model } from '@medusajs/framework/utils'

/**
 * §5.3 — `artefact_download`. Roadmap **E5.9**.
 *
 * > "artefact_id, actor_id, downloaded_at, ip. §27.3 requires print-file download
 * >  to be audit-logged."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE ROW PER COPY THAT LEFT THE BUILDING
 *
 * This is not a permission check and it is not a convenience log. §30.1 names
 * print-file downloads explicitly in its audit list, and the reason is what the
 * file *is*: the customer's photograph of their child, and a commercially
 * reusable artwork file. The question asked afterwards is never "was that person
 * allowed to" — `@tmm/rbac`'s `DOWNLOAD_PRODUCTION_ARTEFACT` answered that at the
 * time — it is **"who took a copy, and when"**.
 *
 * So `decideArtefactDownload` returns the row *inside* its success case. There is
 * no shape of its result that grants access without also handing the caller the
 * row it must write, and the route writes this before it mints the signed URL.
 * "Allowed but unlogged" is not representable.
 *
 * APPEND-ONLY, LIKE `audit_log` AND FOR THE SAME REASON
 *
 * A download record that can be edited is not a record. The migration revokes
 * UPDATE and DELETE at the role level, exactly as I10 does for `audit_log` and
 * `stock_ledger`, and the service overrides the generated mutators to throw with
 * an explanation — the trigger is the guarantee, the override is the error message.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/download.ts, §27.3, §30.1, packages/rbac
 */
export const ArtefactDownload = model.define('artefact_download', {
  id: model.id().primaryKey(),

  /** Same-module reference, so a real FK in the migration. */
  artefact_id: model.text(),

  /**
   * The version that was taken, copied rather than joined.
   *
   * The join would answer "which version does that artefact row hold *now*",
   * which is a different question once a v4 exists. What this log has to be able
   * to say is which bytes the person actually received.
   */
  artefact_version: model.number(),

  /**
   * Never null and never a placeholder. `decideArtefactDownload` throws on an
   * empty actor rather than recording `unknown` — §27.3 asks who took a copy, and
   * "unknown" is not an answer that can be given three weeks later.
   */
  actor_id: model.text(),

  /** §30.1's six roles, as the audit log records them. */
  actor_role: model.enum(['owner', 'manager', 'staff', 'production', 'customer', 'system']),

  /**
   * Mirrors `DOWNLOAD_PURPOSES`. A closed list, not a note.
   *
   * The value of this column is in aggregate: "how many artefacts were
   * re-downloaded for a remake last month" is §34's remake rate with a cause
   * attached, and free text cannot be counted. Free text also invites the empty
   * string.
   */
  purpose: model.enum(['production', 'remake', 'supplier', 'investigation']),

  /**
   * True when an older version was fetched deliberately.
   *
   * Recorded because the refusal it bypasses matters: serving a superseded file to
   * somebody about to load a machine is how a correction gets ignored, so asking
   * for one is an explicit act and the log says it was.
   */
  historical: model.boolean().default(false),

  downloaded_at: model.dateTime(),

  /** Recorded as null when the request arrived without one. Never as a placeholder. */
  ip: model.text().nullable(),
})
  .indexes([
    // "Who has taken a copy of this file?" — the read a dispute or a DSAR makes.
    { on: ['artefact_id', 'downloaded_at'] },

    // "What has this person downloaded?" — the read an offboarding or an incident
    // makes, and the one §30.1's least-privilege review is actually checked against.
    { on: ['actor_id', 'downloaded_at'] },

    // §34's remake-rate attribution: downloads by purpose over a period.
    { on: ['purpose', 'downloaded_at'] },
  ])
