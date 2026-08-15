import { model } from '@medusajs/framework/utils'

/**
 * `gift_finder_shortlist` — §13.2's shareable shortlist, as an **analytics**
 * record rather than as the thing a link resolves against.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE URL DOES NOT NEED THIS ROW
 *
 * `@tmm/gift-finder` derives the shortlist code from the answers, so
 * `/gift-finder/s/birthday-sibling-under-1000-warm` renders from the code alone.
 * The page is therefore cacheable at the edge and works even if this table is
 * empty — a shared link cannot 404 because a row was purged.
 *
 * The row exists for the other half of §13.2: *"instrumented by step"*. It
 * records what the finder actually produced for a given brief so the owner can
 * answer questions the funnel cannot — which briefs return a thin shortlist,
 * which relaxations fire most often, and therefore what the catalogue is missing.
 * A brief that constantly relaxes the budget upward is a price gap; one that
 * constantly drops the recipient is a tagging gap.
 *
 * `share_count` is incremented, not appended to, and carries no identity. Who
 * shared a gift shortlist is nobody's business; how often the feature is used is.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const GiftFinderShortlist = model.define('gift_finder_shortlist', {
  id: model.id().primaryKey(),

  /**
   * The derived code, unique. Two customers with the same brief share a row —
   * which is the point: the row is about the *brief*, not about a session.
   */
  code: model.text().unique(),

  /** The answers, as given. Occasion, recipient, budget, and mood if answered. */
  answers: model.json(),

  /** Product ids in the order the shortlist showed them, frozen at first build. */
  product_ids: model.json(),

  /**
   * What the finder had to give up to fill the list. An empty array means the
   * brief was met exactly; anything else is a catalogue gap with a name on it.
   */
  relaxations: model.json(),

  /** How many products it managed to find. Zero is the most interesting value here. */
  result_count: model.number().default(0),

  /** Times this brief has been run. A counter, with no session attached. */
  run_count: model.number().default(1),

  /** Times the share action was used on it. §13.2's shareability, measured. */
  share_count: model.number().default(0),

  first_built_at: model.dateTime(),
  last_built_at: model.dateTime(),
})

export default GiftFinderShortlist
