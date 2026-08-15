import { model } from "@medusajs/framework/utils"

/**
 * `notification_log` — §5.5: *"Channel, template, recipient hash, status,
 * provider id, retries — plus the central frequency cap (§23.2)."*
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS TABLE IS BOTH THE EVIDENCE AND THE MECHANISM
 *
 * Most logs are written and read by nobody. This one is **read on every send**:
 * `decideDispatch` in `@tmm/messaging` consults it for all four of its policies —
 * hard suppression, duplicate detection, the §23.2 frequency cap, and the record
 * of what was suppressed and why. The cap is not a counter kept somewhere else; it
 * is a query over these rows.
 *
 * Which is why `suppressed` is a first-class state rather than an absent row. A
 * message that policy refused is a fact somebody will need: "why did the customer
 * not get the proof reminder" has an answer only if the refusal was written down.
 * With WhatsApp deferred (D15), email is the only automated attempt, and roadmap
 * **R14** makes a silent non-send the failure most likely to end in a C1
 * cancel-and-refund nobody saw coming.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NOT append-only, unlike `audit_log` and `stock_ledger`: a provider webhook moves
 * a row from `sent` to `delivered` to `bounced`, and that is the same row's story
 * rather than three facts.
 *
 * @see packages/messaging/src/dispatch.ts — the policy that reads this
 */
export const NotificationLog = model.define("notification_log", {
  id: model.id().primaryKey(),

  /** The §23.1 message. A closed vocabulary, mirrored from `MESSAGE_EVENTS`. */
  event: model.text(),

  /**
   * `whatsapp` remains a legal value while D15 has the channel disabled, for the
   * same reason the consent type does: reinstating it must be an adapter, not a
   * migration.
   */
  channel: model.enum(["email", "whatsapp"]).default("email"),

  /** Versioned template id, e.g. `email.proof_ready.v1`. */
  template_id: model.text(),

  /** The same hash `consent_record` uses. Never an address (§19, §5.5). */
  recipient_hash: model.text(),

  /**
   * What this message is about — an order, a line item, a variant.
   *
   * Duplicate suppression needs it: two proofs for two lines of one order are two
   * messages, and a replayed webhook for one line is not a second one.
   */
  entity_id: model.text().nullable(),

  status: model
    .enum(["queued", "sent", "delivered", "bounced", "complained", "failed", "suppressed"])
    .default("queued"),

  /** The provider's id, for a support conversation with Resend. */
  provider_message_id: model.text().nullable(),

  attempts: model.number().default(0),

  /** From `SUPPRESSION_REASONS`. Null unless `status = 'suppressed'`. */
  suppression_reason: model.text().nullable(),

  /**
   * When the send was attempted or the suppression decided — the timestamp every
   * policy window is measured from, which is why it is not `created_at`.
   */
  occurred_at: model.dateTime(),
})

export default NotificationLog
