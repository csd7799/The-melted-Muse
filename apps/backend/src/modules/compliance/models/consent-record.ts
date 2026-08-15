import { model } from "@medusajs/framework/utils"

/**
 * `consent_record` — §30.3, and §5.5's own sentence: **"three independent
 * consents … Consent is data, not a boolean."**
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ROWS AND NOT THREE COLUMNS ON `customer`
 *
 * A column holds only the current value, and there are three questions a column
 * cannot answer — each of which arrives as an email from somebody who is annoyed:
 *
 *   1. **"Was this customer opted in on 4 October?"** The answer is in the
 *      history, so a withdrawal is a new row and never an update. Same reasoning
 *      as `audit_log`: a record that can be edited is not evidence.
 *   2. **"Where did they opt in?"** `source` is what separates a ticked box at
 *      checkout from a row somebody imported from a spreadsheet. The second is not
 *      consent, and the only way to know later is to have written it down.
 *   3. **"What did they agree to?"** `policy_version` pins the wording, against
 *      `content_document.published_version`. A policy rewritten in March does not
 *      retroactively describe what a customer accepted in January.
 *
 * `TRANSACTIONAL` is recorded even though it is not opt-in, because the record is
 * the evidence the customer was told what they would receive — and "we have no
 * record, but we are sure we told them" is not a defence.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **D15 keeps `whatsapp_marketing`** even though the channel is switched off:
 * *"the column is free today and a migration later is not."*
 *
 * Append-only, like its two neighbours in this module, and enforced the same way:
 * a database trigger is the guarantee and `service.ts`'s refusals are the error
 * message.
 *
 * @see packages/messaging/src/consent.ts — `consentAt`, `recordConsentChange`
 */
export const ConsentRecord = model.define("consent_record", {
  id: model.id().primaryKey(),

  /**
   * Null for a guest who consented at checkout without creating an account.
   *
   * §18.2 makes guest checkout require no identity at all, so a consent that
   * required a `customer_id` would be a consent guests could not give — which is
   * most of them.
   */
  customer_id: model.text().nullable(),

  /**
   * Hashed email or phone. **Never the plaintext address.**
   *
   * A consent table keyed on plaintext is a marketing list with extra steps, and
   * §19 keeps identifiers out of anything that does not strictly need them. The
   * dispatch policy compares hashes, so nothing is lost: `notification_log` uses
   * the same hash, which is what lets the two be joined without either holding an
   * address.
   */
  subject_hash: model.text(),

  /** §30.3's three, independently. */
  type: model.enum(["transactional", "marketing_email", "whatsapp_marketing"]),

  granted: model.boolean(),

  /** `checkout`, `newsletter_form`, `account_settings`, `unsubscribe_link`, `import`. */
  source: model.text(),

  /** The wording version actually agreed to. */
  policy_version: model.text(),

  /**
   * When the customer acted — not when the row was written.
   *
   * Distinct from `created_at` on purpose: a backfilled or replayed consent has a
   * `created_at` of today and an `occurred_at` of whenever it happened, and only
   * the second one answers question 1 above.
   */
  occurred_at: model.dateTime(),
})

export default ConsentRecord
