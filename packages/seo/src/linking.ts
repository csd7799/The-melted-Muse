/**
 * §25.3 — automated internal linking.
 *
 * The mechanism is unglamorous and it is one of the few SEO levers a small
 * catalogue actually controls: a product page that links to its occasion page,
 * its category and one relevant journal post passes signal to pages that would
 * otherwise be reachable only from a menu — and it does it on every product,
 * without anybody remembering to.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT "AUTOMATED" MUST NOT BECOME
 *
 * The failure mode of automated linking is a footer block of forty links on
 * every page. It dilutes every link on the page, it reads as spam to a human,
 * and Google has discounted that pattern for a decade. So:
 *
 *   - **Capped** at {@link MAX_INTERNAL_LINKS} per page, and the cap is low.
 *   - **Earned**: a link needs overlap above a threshold, not merely non-zero.
 *     A candle sharing the tag `personalisable` with three hundred products is
 *     not a relevant link, it is a tautology.
 *   - **Deterministic**: same inputs, same links, same order. A block that
 *     reshuffles per request is a block that never gets cached and never gets
 *     reviewed.
 *   - **Never self-linking**, and never linking twice to one destination.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** A page that can be linked to. */
export type LinkTarget = {
  readonly path: string
  readonly title: string
  /** Tag values, category slugs — whatever the page is *about*. */
  readonly topics: readonly string[]
  /**
   * How many products or posts share this topic set. Used to discount a topic
   * that everything carries: a link is worth more when it is specific.
   */
  readonly corpus_frequency: number
}

export type InternalLink = {
  readonly path: string
  readonly title: string
  readonly score: number
  readonly shared_topics: readonly string[]
}

/** The cap. Low on purpose — see the header. */
export const MAX_INTERNAL_LINKS = 4

/**
 * A topic carried by more than this share of the corpus buys nothing.
 *
 * 0.4 rather than something tighter because a launch catalogue is small: with
 * forty products, three sharing a tag is 7.5% and genuinely relevant, while a
 * tag on half of them is `personalisable` and tells a reader nothing.
 */
export const UBIQUITOUS_TOPIC_SHARE = 0.4

/** Below this, the overlap is not worth a link. */
export const MIN_LINK_SCORE = 1

/**
 * Choose the internal links for one page.
 *
 * Scoring is inverse-frequency: a shared topic is worth `1 / frequency` of a
 * point, so two pages sharing a narrow topic beat two pages sharing a broad one.
 * That is the whole ranking, it is one line, and it is the right shape — a
 * fuller TF-IDF would need a corpus this package has no business holding.
 */
export function chooseInternalLinks(
  page: { readonly path: string; readonly topics: readonly string[] },
  targets: readonly LinkTarget[],
  options: { readonly corpus_size: number; readonly limit?: number },
): readonly InternalLink[] {
  const limit = options.limit ?? MAX_INTERNAL_LINKS
  const topics = new Set(page.topics)
  const seen = new Set<string>([page.path])

  return targets
    .filter((target) => !seen.has(target.path))
    .map((target) => {
      const shared = target.topics.filter((topic) => topics.has(topic))

      const score = shared.reduce((total, topic) => {
        const share =
          options.corpus_size === 0 ? 1 : target.corpus_frequency / options.corpus_size
        if (share > UBIQUITOUS_TOPIC_SHARE) return total
        return total + 1 / Math.max(1, target.corpus_frequency)
      }, 0)

      return { path: target.path, title: target.title, score, shared_topics: shared }
    })
    .filter((link) => link.shared_topics.length > 0 && link.score * 10 >= MIN_LINK_SCORE)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.shared_topics.length - a.shared_topics.length ||
        a.path.localeCompare(b.path),
    )
    .slice(0, limit)
}

/**
 * Pages nothing links to.
 *
 * The other half of §25.3, and the half that gets forgotten. An occasion page
 * with no inbound internal links is a page Google finds once from the sitemap
 * and then treats as unimportant forever — and it is invisible in every report
 * except this one.
 */
export function orphanTargets(
  targets: readonly LinkTarget[],
  linkedPaths: readonly string[],
): readonly string[] {
  const linked = new Set(linkedPaths)
  return targets
    .filter((target) => !linked.has(target.path))
    .map((target) => target.path)
    .sort()
}
