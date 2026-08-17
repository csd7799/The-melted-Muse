/**
 * §10.1 and §10.1a's homepage section orders, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY BOTH ORDERS EXIST, AND WHY NEITHER IS THE SEQUENCE OF JSX IN page.tsx
 *
 * §10.1a proposes moving the craft story from position 9 to position 3 and
 * states the trade honestly: doing so "delays the first product link by roughly
 * one screen on mobile, and for a visitor who arrived from a paid ad with
 * intent, that is a real conversion cost". It then says what to do about the
 * disagreement:
 *
 *   > "Both orders should be built, because the only difference between them is
 *   >  the sequence of two CMS blocks, and the question should be settled by the
 *   >  test in §35.4 rather than by whoever argues hardest. Until there is enough
 *   >  traffic to resolve it, ship the order above."
 *
 * Roadmap **I9** turns that into a flag rather than an A/B test, because §35.2
 * forbids A/B testing below roughly 5,000 sessions a month — a split test at
 * this traffic reports noise with a p-value attached. A flag lets the owner
 * switch by hand and observe sequentially, which is the method §35.2 permits.
 *
 * "The order above" in that quotation is §10.1a's revised table, so `revised` is
 * the default. That is the single most likely thing to be read backwards in this
 * file, and `section-order.test.ts` asserts it.
 *
 * THE PAGE RENDERS BY MAPPING ONE OF THESE LISTS
 *
 * The same arrangement `features/product/zone-order.ts` uses for §12.1, and for
 * the same reason: written only as JSX, a section order is unverifiable, and
 * §10.2's "maximum eleven sections in Phase 1" is a rule that erodes one
 * reasonable-sounding addition at a time. Written here it is a test, and a
 * twelfth section fails CI and has to be argued for.
 *
 * PHASE 2 AND 3 ROWS ARE LISTED, NOT DELETED
 *
 * §10.1's table has seventeen rows. Keeping the later ones makes the phase gate
 * legible — the difference between "we decided this is Phase 2" and "we forgot
 * it" is invisible once the rows are gone — and gives the Phase 2 sprint its
 * list already written.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §10.1  Section order and phasing
 * @see §10.1a Revision to the section order (v5.0)
 * @see §10.2  Homepage rules
 * @see IMPLEMENTATION_ROADMAP.md I9
 */

/** Stable section identity. Used as the DOM id, so keep these URL-safe. */
export type SectionId =
  | 'announcement'
  | 'hero'
  | 'craft-story'
  | 'bestsellers'
  | 'shop-by-occasion'
  | 'shop-by-mood'
  | 'personalised-gifts'
  | 'gift-finder'
  | 'featured-collection'
  | 'reviews'
  | 'newsletter'
  | 'gift-bundles'
  | 'new-arrivals'
  | 'customer-gallery'
  | 'corporate-gifting'
  | 'journal-preview'
  | 'faq-preview'
  | 'press-strip'

export interface HomeSection {
  readonly id: SectionId
  /** §10.1's "Section" column. */
  readonly name: string
  /** §10.1's "Job it does" column, abridged to the sentence that decides placement. */
  readonly job: string
  /**
   * §10.1's "Phase" column. `null` is the press strip's "When true" — §6.5:
   * "an empty or invented press strip is the fastest way to look untrustworthy",
   * so it has no phase, it has a precondition.
   */
  readonly phase: 1 | 2 | 3 | null
}

/**
 * §10.1's table, transcribed in its own order. Not the render order — see the
 * two orderings below.
 */
export const HOME_SECTIONS: readonly HomeSection[] = Object.freeze([
  {
    id: 'announcement',
    name: 'Announcement bar (sticky)',
    job: 'One message at a time — a rotating carousel here is read by nobody.',
    phase: 1,
  },
  {
    id: 'hero',
    name: 'Hero',
    job: 'One strong lifestyle image, one promise, one primary action. Not a slideshow.',
    phase: 1,
  },
  {
    id: 'bestsellers',
    name: 'Bestsellers',
    job: 'Social proof through popularity. Real sales data, not a hand-picked list that goes stale.',
    phase: 1,
  },
  {
    id: 'shop-by-occasion',
    name: 'Shop by occasion',
    job: 'How a gift shopper thinks, and the entry point earlier drafts buried in a filter.',
    phase: 1,
  },
  {
    id: 'shop-by-mood',
    name: 'Shop by mood or scent',
    job: 'Serves the self-buyer, who browses by feeling rather than by need.',
    phase: 1,
  },
  {
    id: 'personalised-gifts',
    name: 'Personalised gifts',
    job: 'The differentiator, shown as real customer results rather than as a category tile.',
    phase: 1,
  },
  {
    id: 'gift-finder',
    name: 'Gift finder entry',
    job: 'The highest-value module for the undecided shopper. Occasion → recipient → budget.',
    phase: 1,
  },
  {
    id: 'featured-collection',
    name: 'Featured collection',
    job: 'The current seasonal edit; leads with the hero collection outside festive periods (§11.2a).',
    phase: 1,
  },
  {
    id: 'craft-story',
    name: 'Made by hand — the craft story',
    job: 'Makes a small brand feel worth paying more for, and carries the first brand pillar (§4.4).',
    phase: 1,
  },
  {
    id: 'reviews',
    name: 'Customer reviews',
    job: 'Three or four reviews with photographs, weighted towards personalised orders.',
    phase: 1,
  },
  {
    id: 'newsletter',
    name: 'Newsletter signup',
    job: 'Email capture with a specific incentive, placed after trust has been built.',
    phase: 1,
  },
  {
    id: 'gift-bundles',
    name: 'Gift bundles',
    job: 'Average-order-value driver, once bundles exist as real products (§17).',
    phase: 2,
  },
  {
    id: 'new-arrivals',
    name: 'New arrivals',
    job: 'Gives returning visitors a reason to look again.',
    phase: 2,
  },
  {
    id: 'customer-gallery',
    name: 'Customer gallery / Instagram',
    job: 'Community proof (§22.3). A third-party script that costs load time.',
    phase: 2,
  },
  {
    id: 'corporate-gifting',
    name: 'Corporate gifting',
    job: 'A single quiet band, low in the page. Retail visitors should not trip over it.',
    phase: 2,
  },
  {
    id: 'journal-preview',
    name: 'Journal preview',
    job: 'Three recent posts. Only once the journal exists and is maintained.',
    phase: 2,
  },
  {
    id: 'faq-preview',
    name: 'FAQ preview',
    job: 'Answers the questions that block first purchases. Can live in the footer instead.',
    phase: 3,
  },
  {
    id: 'press-strip',
    name: '"Featured in" press strip',
    job: 'Only when there is real press (§6.5).',
    phase: null,
  },
])

/**
 * §10.1's Phase 1 order — bestsellers before the craft story.
 *
 * The "sells before it seduces" order §10.1a argues against, kept because
 * §10.1a asks for it to be kept and because it is the one a paid-traffic
 * campaign may well prefer.
 */
export const ORIGINAL_ORDER: readonly Phase1SectionId[] = Object.freeze([
  'announcement',
  'hero',
  'bestsellers',
  'craft-story',
  'reviews',
  'newsletter',
])

/**
 * §10.1a's revised Phase 1 order — the craft story moved from 9 to 3.
 *
 * The default. §10.1a's closing instruction is "until there is enough traffic to
 * resolve it, ship the order above", and "the order above" is this table.
 */
/*
 * ─────────────────────────────────────────────────────────────────────────────
 * SIX SECTIONS, NOT ELEVEN — THE FIVE THAT LEFT, AND WHY
 *
 * `shop-by-occasion`, `shop-by-mood`, `personalised-gifts`, `gift-finder` and
 * `featured-collection` are all merchandising over the §21.2 tag vocabulary and
 * over collections. The launch catalogue is sixteen candles with no tags and no
 * collections, and every one of those sections resolves through the commerce
 * backend that is not deployed (ADR 0003) — so each would render either a link
 * to a 500 or, worse, a confident heading over an empty grid.
 *
 * §10.2 caps Phase 1 at eleven sections. It is a ceiling, and a homepage that
 * reaches it by advertising four things the shop cannot do is further from
 * §10.1's intent than a short one that sells what it has.
 *
 * They come back with the things they merchandise. `section-order.test.ts`
 * states the launch set, so restoring one is a reviewed diff.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const REVISED_ORDER = Object.freeze([
  'announcement',
  'hero',
  'craft-story',
  'bestsellers',
  'reviews',
  'newsletter',
] as const satisfies readonly SectionId[])

/**
 * The eleven ids either order can render.
 *
 * Derived from `REVISED_ORDER` rather than written out again, so it cannot drift
 * from the list the page maps. `page.tsx` types its section map as
 * `Record<Phase1SectionId, ReactNode>`, which is what makes TypeScript fail the
 * build when a section is promoted into Phase 1 and not rendered — the same
 * guarantee `Phase1ZoneId` gives the PDP.
 *
 * `REVISED_ORDER` rather than `ORIGINAL_ORDER` is arbitrary and safe: the two
 * hold the same set, and `section-order.test.ts` asserts it.
 */
export type Phase1SectionId = (typeof REVISED_ORDER)[number]

export type HomeOrder = 'revised' | 'original'

export const DEFAULT_HOME_ORDER: HomeOrder = 'revised'

/** §10.2 — "maximum eleven sections in Phase 1." A number, so a test can hold it. */
export const MAX_PHASE_1_SECTIONS = 11

export function sectionsFor(order: HomeOrder): readonly Phase1SectionId[] {
  return order === 'original' ? ORIGINAL_ORDER : REVISED_ORDER
}

/** Look a section up by id. Throws rather than returning `undefined`; see below. */
export function sectionById(id: SectionId): HomeSection {
  const section = HOME_SECTIONS.find((candidate) => candidate.id === id)
  if (section === undefined) {
    // Unreachable while `SectionId` is a closed union over this table — and
    // unreachable code that throws is how it stays unreachable. Returning a
    // placeholder would render a section with no name and no job, which is the
    // one outcome §10.2 rules out by name.
    throw new Error(`\`${id}\` is not a section in §10.1's table.`)
  }
  return section
}
