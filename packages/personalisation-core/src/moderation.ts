/**
 * Automated pre-moderation — improvement **I5**, decision **C3**.
 *
 * > C3: "Automated NSFW/violence pre-screening runs before the proofing queue
 * >  and flags; **a human still decides** (§30.4). §30.3 notes uploads
 * >  frequently show children — reducing staff exposure to illegal content is a
 * >  duty-of-care matter, not only a UX one."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS IS FOR, STATED PLAINLY, BECAUSE IT CHANGES EVERY THRESHOLD BELOW
 *
 * This is **not** a content filter that decides what the business will print.
 * That decision belongs to a person in the proofing queue (§30.4), and C3 ruled
 * it that way deliberately: a classifier that quietly refuses a photograph ends
 * a sale with no explanation and no appeal, and it will do so most often to the
 * customers whose photographs are least like its training set.
 *
 * What it is for is narrower and more serious: **a staff member should not be
 * the first pair of eyes on illegal material.** The proofing queue opens
 * customer uploads in a staff browser, all day, at volume. §30.3 records that
 * these uploads frequently show children. Between those two facts sits a duty of
 * care that no amount of "we'll review it carefully" discharges.
 *
 * So the policy is asymmetric on purpose:
 *
 *   - Almost everything the classifier is unsure about → **flagged**. It reaches
 *     a person, with a note saying why, and the person decides.
 *   - One category → **rejected** without a human ever opening it, because
 *     looking at it *is* the harm this exists to prevent.
 *   - Nothing is auto-approved on the classifier's confidence alone in a way
 *     that skips the ordinary proofing review — `passed` here means "no reason
 *     to pull this forward", not "cleared".
 *
 * AND THE MOST IMPORTANT NUANCE: **a photograph of a child is the normal case.**
 * The product is personalised gifts. Customers upload their children constantly,
 * and they are supposed to. A `minor_present` signal on its own is not a flag,
 * not a concern, and not a data point staff should be shown — treating it as
 * suspicious would turn the ordinary use of the product into a queue of alerts,
 * and a queue of false alerts is a queue nobody reads.
 *
 * It matters only in combination, and that combination is the one category
 * above.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Pure and zero-dependency. The classifier itself is a port the backend
 * resolves — no vendor is chosen yet (G11's sibling question), and this file is
 * the policy that any vendor's scores are read through, so swapping providers
 * cannot quietly move a threshold.
 *
 * @see packages/personalisation-core/src/pipeline.ts — step 6
 * @see IMPLEMENTATION_ROADMAP.md I5, DECISIONS.md C3
 */

/* ========================================================================== *
 * CATEGORIES
 * ========================================================================== */

/**
 * The signals a classifier is read for.
 *
 * A closed list rather than "whatever the provider returns", because a provider
 * adding a category should be a decision someone takes, not a new way for
 * uploads to be rejected that nobody noticed shipping.
 */
export const MODERATION_CATEGORIES = {
  /** Nudity and sexual content. */
  ADULT: 'adult',
  /** Weapons, fighting, threatening imagery. */
  VIOLENCE: 'violence',
  /** Injury, blood, medical graphic content. */
  GORE: 'gore',
  /** Extremist and hate symbols. */
  HATE_SYMBOL: 'hate_symbol',
  /**
   * A child appears in the image.
   *
   * **This is not a concern signal.** See the header: it is the ordinary case
   * for this business, and it carries no weight on its own. It exists in this
   * list for exactly one reason — the combination rule in `moderationStatusFor`
   * — and `THRESHOLDS` gives it no flag threshold at all so that it cannot
   * contribute to one by itself.
   */
  MINOR_PRESENT: 'minor_present',
} as const

export type ModerationCategory =
  (typeof MODERATION_CATEGORIES)[keyof typeof MODERATION_CATEGORIES]

export const ALL_MODERATION_CATEGORIES: readonly ModerationCategory[] = Object.freeze(
  Object.values(MODERATION_CATEGORIES),
) as readonly ModerationCategory[]

/* ========================================================================== *
 * THE VERDICT A CLASSIFIER RETURNS
 * ========================================================================== */

/**
 * Confidence per category, `0`–`1`. Absent categories read as `0`.
 *
 * Partial because no provider returns every category, and defaulting a missing
 * score to zero is the right reading: "the provider did not report this" and
 * "the provider reported no evidence of this" are the same thing to a policy
 * that only ever escalates on evidence.
 */
export type ModerationScores = Readonly<Partial<Record<ModerationCategory, number>>>

export interface ModerationVerdict {
  /**
   * `false` when the classifier could not be reached, timed out, or returned
   * something unreadable.
   *
   * A separate field rather than an empty score set, because those two must not
   * behave the same way: empty scores mean "nothing found" and an unavailable
   * classifier means "nothing was looked at", and the second one must not
   * produce `passed`. See `FAIL_CLOSED` below.
   */
  readonly available: boolean
  readonly scores: ModerationScores
  /** Recorded so a threshold argued about later can be traced to what produced it. */
  readonly provider: string
}

/**
 * The verdict for a classifier that did not answer.
 *
 * **Fails closed to `flagged`, never to `passed` and never to `rejected`.**
 *
 * Not `passed`, because an outage would otherwise be a period during which
 * pre-moderation silently did not happen — and outages are exactly when nobody
 * is watching. Not `rejected`, because a vendor timeout is not evidence about a
 * customer's photograph, and refusing their upload for our infrastructure
 * problem is both wrong and invisible to us.
 *
 * `flagged` costs a staff review, which is the correct party to bear the cost.
 */
export function classifierUnavailable(provider: string): ModerationVerdict {
  return { available: false, scores: {}, provider }
}

/* ========================================================================== *
 * THE POLICY
 * ========================================================================== */

/**
 * Where each signal escalates.
 *
 * `flagAt` — at or above this confidence, a person is asked to look.
 * `rejectAt` — `null` for every category but one. See the header, and see the
 * comment on `ADULT` below for why the single exception is a combination rule
 * rather than a number on this table.
 *
 * The numbers are deliberately low. A false flag costs one staff glance; a
 * missed flag costs the thing this system exists to prevent, and the asymmetry
 * between those two is the whole argument. They are stated here, once, so that
 * "we tightened moderation" is a diff on a constant rather than an adjustment
 * inside a vendor's dashboard where it is invisible to review.
 */
export const MODERATION_THRESHOLDS: Readonly<
  Record<ModerationCategory, { readonly flagAt: number; readonly rejectAt: number | null }>
> = Object.freeze({
  /*
   * Adult content does not auto-reject on its own score, and that is C3 being
   * followed rather than an oversight. A high adult score on a personalised-gift
   * upload is far more often a beach photograph, a piece of classical art, or a
   * breastfeeding picture than it is anything the business would refuse — and a
   * human can tell those apart in two seconds, where a classifier demonstrably
   * cannot.
   */
  [MODERATION_CATEGORIES.ADULT]: { flagAt: 0.5, rejectAt: null },

  [MODERATION_CATEGORIES.VIOLENCE]: { flagAt: 0.6, rejectAt: null },
  [MODERATION_CATEGORIES.GORE]: { flagAt: 0.6, rejectAt: null },
  [MODERATION_CATEGORIES.HATE_SYMBOL]: { flagAt: 0.5, rejectAt: null },

  /*
   * No flag threshold at all — `Infinity` rather than `1`, so that even a
   * classifier returning perfect confidence that a child is present cannot
   * flag on it. Customers uploading photographs of their children is the
   * product working. See the header.
   */
  [MODERATION_CATEGORIES.MINOR_PRESENT]: { flagAt: Infinity, rejectAt: null },
})

/**
 * The one combination that is refused without a human opening it.
 *
 * Sexual content and a child in the same image. Both thresholds are lower than
 * either category's own flag threshold, because the cost of being wrong runs
 * the other way here: a false positive is a customer told to choose a different
 * photograph, which is recoverable in one message; a false negative is a staff
 * member shown child sexual abuse material as part of their working day, and
 * that is not recoverable at all.
 *
 * `ESCALATE` is the second half and it is not optional. This is the one
 * moderation outcome that is not merely a business decision — it carries a legal
 * reporting obligation, and the driver is required to raise it rather than
 * simply setting a column. A rejection that nobody is told about is this rule
 * doing half its job.
 */
export const ILLEGAL_COMBINATION = Object.freeze({
  categories: [MODERATION_CATEGORIES.ADULT, MODERATION_CATEGORIES.MINOR_PRESENT] as const,
  adultAt: 0.35,
  minorAt: 0.35,
})

export type ModerationStatus = 'pending' | 'passed' | 'flagged' | 'rejected'

/**
 * Scores → the status written on `design_asset.moderation_status`.
 *
 * Never returns `pending`: this function is only called when a classifier has
 * been asked, and "asked and got nothing" is `flagged`, not "not yet asked".
 */
export function moderationStatusFor(verdict: ModerationVerdict): ModerationStatus {
  if (!verdict.available) return 'flagged'

  if (
    scoreOf(verdict, MODERATION_CATEGORIES.ADULT) >= ILLEGAL_COMBINATION.adultAt &&
    scoreOf(verdict, MODERATION_CATEGORIES.MINOR_PRESENT) >= ILLEGAL_COMBINATION.minorAt
  ) {
    return 'rejected'
  }

  for (const category of ALL_MODERATION_CATEGORIES) {
    const threshold = MODERATION_THRESHOLDS[category]
    const score = scoreOf(verdict, category)

    if (threshold.rejectAt !== null && score >= threshold.rejectAt) return 'rejected'
    if (score >= threshold.flagAt) return 'flagged'
  }

  return 'passed'
}

/**
 * Does this verdict require the legal escalation described on
 * `ILLEGAL_COMBINATION`?
 *
 * Separate from the status so the driver cannot satisfy the rule by writing a
 * column. A `rejected` status and an escalation are two different obligations
 * and only one of them is discharged by a database write.
 */
export function requiresEscalation(verdict: ModerationVerdict): boolean {
  return (
    verdict.available &&
    scoreOf(verdict, MODERATION_CATEGORIES.ADULT) >= ILLEGAL_COMBINATION.adultAt &&
    scoreOf(verdict, MODERATION_CATEGORIES.MINOR_PRESENT) >= ILLEGAL_COMBINATION.minorAt
  )
}

/**
 * Why this asset is in the staff queue, in a sentence.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE REVIEWER IS TOLD *WHAT* WAS FLAGGED, AND NEVER THE `minor_present` SCORE
 *
 * Two reasons, and the second is the one that matters.
 *
 * The first is warning: a reviewer about to open something a classifier thought
 * was violent should know that before the image renders, not after.
 *
 * The second is that surfacing "a child was detected" alongside a moderation
 * alert invites a reviewer to read the two together, on the ordinary
 * photographs that make up nearly all of this queue. That is the exact
 * misreading this whole file is arranged to prevent, and the way to prevent it
 * is not to print the number. Where the combination genuinely fires, the asset
 * is `rejected` and escalated — it never appears in this queue at all.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function explainVerdict(verdict: ModerationVerdict): string {
  if (!verdict.available) {
    return (
      `Automated pre-screening did not run (${verdict.provider} was unavailable), so this image ` +
      'has not been checked by anything before you. Review it as you would an unscreened upload.'
    )
  }

  const triggered = ALL_MODERATION_CATEGORIES.filter(
    (category) =>
      category !== MODERATION_CATEGORIES.MINOR_PRESENT &&
      scoreOf(verdict, category) >= MODERATION_THRESHOLDS[category].flagAt,
  )

  if (triggered.length === 0) {
    return 'Automated pre-screening found nothing to raise.'
  }

  return (
    `Automated pre-screening raised: ${triggered.map(describeCategory).join(', ')}. ` +
    'It is often wrong about this — you decide (§30.4).'
  )
}

function describeCategory(category: ModerationCategory): string {
  switch (category) {
    case MODERATION_CATEGORIES.ADULT:
      return 'possible nudity or sexual content'
    case MODERATION_CATEGORIES.VIOLENCE:
      return 'possible violent imagery'
    case MODERATION_CATEGORIES.GORE:
      return 'possible graphic injury'
    case MODERATION_CATEGORIES.HATE_SYMBOL:
      return 'a possible hate symbol'
    case MODERATION_CATEGORIES.MINOR_PRESENT:
      // Unreachable — filtered out above. Present so the switch stays exhaustive
      // and adding a category is a compile error rather than a silent omission.
      return 'a child in the image'
  }
}

/**
 * A score, clamped and defaulted.
 *
 * A provider returning `1.4`, `NaN` or a string is our problem to contain, not
 * a reason to throw in the middle of the pipeline — but it must never be
 * *permissive*. An unreadable score reads as `0` for flagging and the verdict's
 * `available` flag is what catches a provider that is broken rather than merely
 * imprecise.
 */
function scoreOf(verdict: ModerationVerdict, category: ModerationCategory): number {
  const raw = verdict.scores[category]
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0
  return Math.min(1, Math.max(0, raw))
}
