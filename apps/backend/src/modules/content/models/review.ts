import { model } from '@medusajs/framework/utils'

/**
 * `review` — §15.2's trust set, and the schema half of E10's *"review engine
 * schema + verified-purchase invite mechanism"*.
 *
 * Two columns carry the weight, and both are about honesty rather than storage:
 *
 * **`order_line_item_id`** is what makes "verified purchase" a fact rather than a
 * badge. A review with no line item behind it is an opinion; displaying it beside
 * a verified one in identical styling is the quiet dishonesty §6.1 forbids in
 * another register. Nullable, because a review submitted outside the invite flow
 * is allowed to exist — it is simply never labelled verified.
 *
 * **`photo_consent`** is separate from the moderation state because §30.3 makes it
 * a second decision: *"customer photographs [are] access-controlled and never used
 * in marketing without separate explicit permission."* Publishing the words and
 * publishing the picture are two approvals, and `displayablePhotos` in
 * `@tmm/reviews` returns nothing without both.
 *
 * `author_display_name` is what the customer chose, never derived from the email
 * and never the name on the shipping address — §19's logging rule applied to a
 * public surface: a review page must not become a customer directory.
 */
export const Review = model.define('review', {
  id: model.id().primaryKey(),

  product_id: model.text(),

  /** Null when the review did not come through a consumed invite. Never "verified". */
  order_line_item_id: model.text().nullable(),

  /** 1–5. Half-stars are a display choice, never a stored value. */
  rating: model.number(),

  title: model.text().nullable(),
  body: model.text(),

  /** Storage keys, never URLs. Access-controlled per §10 and §30.3. */
  photo_keys: model.json(),

  /** §30.3's separate permission. Words and pictures are two decisions. */
  photo_consent: model.boolean().default(false),

  author_display_name: model.text(),

  /**
   * `flagged` is distinct from `pending` so the queue can sort by "a rule wants a
   * human" rather than by arrival. Nothing auto-publishes: a store with forty
   * reviews cannot absorb one bad actor, and §15.2's trust set is worth more than
   * the hours saved.
   */
  moderation_state: model.enum(['pending', 'flagged', 'published', 'rejected']).default('pending'),

  /**
   * Why it was flagged, from `@tmm/reviews`' closed list.
   *
   * An enum list rather than free text, for the same reason the stock ledger's
   * `reason` is an enum: a queue whose reasons are typed by hand cannot answer
   * "how many do we reject for containing a phone number", which is the question
   * that says whether the rule is worth keeping.
   */
  flags: model.json(),

  submitted_at: model.dateTime(),
  decided_at: model.dateTime().nullable(),
  decided_by: model.text().nullable(),
})

export default Review
