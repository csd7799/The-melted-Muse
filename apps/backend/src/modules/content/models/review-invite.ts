import { model } from '@medusajs/framework/utils'

/**
 * `review_invite` — the verified-purchase mechanism, addressed by signed token.
 *
 * The token pattern is `proof_token`'s, deliberately: **the hash is stored, never
 * the token.** A leaked table must not hand somebody the ability to post as a
 * verified buyer, and D6 already establishes that a single-purpose expiring link
 * outside auth entirely is the right shape for asking a customer to do one thing.
 *
 * `eligible_at` is computed by `@tmm/reviews`' `inviteEligibility` from the
 * delivery date and the product's capability — a candle has to be burned before it
 * can be judged, a teddy does not. It is stored rather than recomputed because the
 * row is what a Phase 2 scheduler will cursor over, and a scheduler that
 * recomputes eligibility on every pass reads the whole order history nightly.
 *
 * `kind` records which question was asked. §8.1's gift flags mean the buyer often
 * never saw the product; asking them to rate its scent produces a guess, and
 * asking how the sending went produces something true. Both are verified
 * purchases, and the review needs to know which question it answers.
 *
 * **One invite per line item, ever** — enforced by a unique index, not by the
 * scheduler remembering.
 */
export const ReviewInvite = model.define('review_invite', {
  id: model.id().primaryKey(),

  order_id: model.text(),
  order_line_item_id: model.text(),
  product_id: model.text(),

  kind: model.enum(['product', 'gifting']).default('product'),

  /** SHA-256 of the token. The token itself exists only in the email. */
  token_hash: model.text(),

  /** When the settling period ends. Before this, the link is not usable. */
  eligible_at: model.dateTime(),

  /** Null until the §23.2 dispatch policy actually let it out. */
  sent_at: model.dateTime().nullable(),

  expires_at: model.dateTime(),

  /** Single use. Set when the review is submitted, not when the link is opened. */
  consumed_at: model.dateTime().nullable(),
})

export default ReviewInvite
