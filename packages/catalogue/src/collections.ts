/**
 * §11.2 — automatic collections, and §11.3 — the sort within them.
 *
 * A collection is either **manual** (a curated list the owner maintains) or
 * **automatic** (a rule, evaluated). This file owns the rules. Roadmap E2 names
 * five kinds — price bands, bestsellers, new arrivals, personalisable, bundles —
 * and §11.2's table adds tag-driven occasion, recipient and mood collections,
 * which are the same machinery with a different predicate.
 *
 * WHY THE RULES ARE PURE FUNCTIONS AND NOT SQL. Three consumers need the same
 * answer: the storefront collection page, the Meilisearch indexer (§16), and the
 * "which collections does this product belong to" panel in the admin. Expressed
 * as SQL, that is three queries that must agree; expressed as a predicate, it is
 * one function that all three call, and the disagreement cannot happen. The
 * database still gets an index — the predicate is what defines what to index.
 *
 * NO CLOCK. `asOf` is always a parameter. "New arrivals" is entirely a boundary
 * condition, and a boundary you cannot pin is a boundary you cannot test.
 */

import {
  CatalogueDataError,
  daysSince,
  TAG_DIMENSIONS,
  type CatalogueProduct,
  type IsoDate,
  type MinorUnits,
  type TagDimension,
} from './types.ts'

/* ── The rule vocabulary ──────────────────────────────────────────────────── */

/**
 * A price band: "price ≤ 500, **in stock**" (§11.2).
 *
 * The in-stock clause is part of the rule, not an afterthought — a page called
 * "Gifts under ₹500" whose first row is sold out is a page that teaches the
 * customer the site is unreliable. Note this is the one rule family where §11.2
 * states the stock condition explicitly; §11.3 then handles stock for every
 * other collection by *sorting* rather than *hiding*, which is why
 * `requires_in_stock` is a field here rather than a global.
 */
export type PriceBandRule = {
  readonly type: 'price_band'
  readonly max_price_minor: MinorUnits
  readonly requires_in_stock: boolean
}

/**
 * "Top sellers over a trailing window" (§11.2).
 *
 * Membership needs a rank, and a rank needs the whole set — so this rule alone
 * is not a per-product predicate. `evaluateCollectionRule` refuses it and points
 * at {@link rankBestsellers}, rather than quietly returning `false` and producing
 * an empty Bestsellers page nobody can explain.
 */
export type BestsellersRule = {
  readonly type: 'bestsellers'
  readonly window_days: number
  readonly limit: number
}

/** "Published in the last 60 days" (§11.2). */
export type NewArrivalsRule = {
  readonly type: 'new_arrivals'
  readonly within_days: number
}

/** "personalisable = true" and "product type = bundle" (§11.2). */
export type AttributeRule = {
  readonly type: 'attribute'
  readonly attribute: 'personalisable' | 'bundle'
}

/**
 * "Tag: occasion = birthday" (§11.2), generalised to a value list because
 * §11.2's Phase 2 rows need it — "Gifts for parents" is
 * `recipient ∈ {mother, father}` and "Cosy & warm" is
 * `mood ∈ {warm, woody}`. Matching is **any**, not all.
 */
export type TagRule = {
  readonly type: 'tag'
  readonly dimension: TagDimension
  readonly values: readonly string[]
}

export type CollectionRule =
  | PriceBandRule
  | BestsellersRule
  | NewArrivalsRule
  | AttributeRule
  | TagRule

/* ── Evaluation ───────────────────────────────────────────────────────────── */

/**
 * Does this product belong in this collection, as of `asOf`?
 *
 * @throws {CatalogueDataError} for `bestsellers`, which is a ranking rather than
 * a predicate — see {@link rankBestsellers}.
 */
export function evaluateCollectionRule(
  rule: CollectionRule,
  product: CatalogueProduct,
  asOf: IsoDate,
): boolean {
  switch (rule.type) {
    case 'price_band':
      return (
        product.price_minor <= rule.max_price_minor &&
        (!rule.requires_in_stock || product.in_stock)
      )

    case 'new_arrivals': {
      // A product that has never been published is not "new", it is unfinished.
      if (product.published_at === null) return false
      const age = daysSince(product.published_at, asOf)
      // `age < 0` is a product scheduled to publish in the future. It is not new
      // yet — and it is not an error, because scheduled publication is how a
      // festive drop is prepared eight to ten weeks ahead (§11.2).
      return age >= 0 && age <= rule.within_days
    }

    case 'attribute':
      return rule.attribute === 'personalisable' ? product.personalisable : product.is_bundle

    case 'tag':
      return product.tags.some(
        (tag) => tag.dimension === rule.dimension && rule.values.includes(tag.value),
      )

    case 'bestsellers':
      throw new CatalogueDataError(
        'A bestsellers collection is a ranking, not a per-product predicate — membership depends ' +
          'on the other products. Call rankBestsellers() with the candidate set instead.',
      )
  }
}

/** Every product the rule admits, in input order. */
export function membersOf(
  rule: CollectionRule,
  products: readonly CatalogueProduct[],
  asOf: IsoDate,
): readonly CatalogueProduct[] {
  if (rule.type === 'bestsellers') return rankBestsellers(rule, products)
  return products.filter((product) => evaluateCollectionRule(rule, product, asOf))
}

/**
 * §11.2's Bestsellers, with §11.2a's override.
 *
 * > "The hero collection ... occupies the first slot in Bestsellers **regardless
 * >  of that week's data**."
 *
 * That sentence is a merchandising instruction that overrides the metric, and it
 * is implemented rather than left to whoever curates the page each week. §11.2a's
 * test for whether the strategy is holding — "at the end of Phase 1, the hero
 * collection should account for the majority of orders" — is undermined by a
 * Bestsellers page that buries the hero in week three because a t-shirt promotion
 * outsold it.
 *
 * Out-of-stock products are excluded outright here (not merely demoted as in
 * §11.3): a bestseller list is a recommendation, and recommending something
 * unbuyable is worse than a shorter list. `window_days` is carried on the rule
 * for the caller that aggregates `units_sold_in_window`; this function trusts
 * that aggregate.
 */
export function rankBestsellers(
  rule: BestsellersRule,
  products: readonly CatalogueProduct[],
): readonly CatalogueProduct[] {
  if (rule.limit <= 0) {
    throw new CatalogueDataError('A bestsellers collection with a limit of zero shows nothing.')
  }

  const sellable = products.filter((product) => product.in_stock)

  const ranked = [...sellable].sort((a, b) => {
    // §11.2a's pin, applied before the metric.
    if (a.is_hero !== b.is_hero) return a.is_hero ? -1 : 1
    if (b.units_sold_in_window !== a.units_sold_in_window) {
      return b.units_sold_in_window - a.units_sold_in_window
    }
    // Ties broken by id so the page is stable between requests. Two products on
    // equal sales that swap places on every render make the grid flicker and
    // make any screenshot-based QA useless.
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  return ranked.slice(0, rule.limit)
}

/**
 * §11.3 — "never sort a category by nothing".
 *
 * > "The default sort is a merchandising decision. Recommended default: a blend
 * >  of bestseller rank and stock availability, with **out-of-stock items pushed
 * >  to the end rather than hidden**."
 *
 * Pushed, not hidden, is the load-bearing word. A hidden out-of-stock product
 * loses its accumulated search authority and its back-in-stock email capture
 * (§21.4); a demoted one keeps both.
 *
 * §11.2a's default-sort rule applies on top: the hero collection leads wherever
 * sort order is not explicitly set.
 */
export function defaultCollectionSort(
  products: readonly CatalogueProduct[],
): readonly CatalogueProduct[] {
  return [...products].sort((a, b) => {
    if (a.in_stock !== b.in_stock) return a.in_stock ? -1 : 1
    if (a.is_hero !== b.is_hero) return a.is_hero ? -1 : 1
    if (b.units_sold_in_window !== a.units_sold_in_window) {
      return b.units_sold_in_window - a.units_sold_in_window
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/* ── The launch set ───────────────────────────────────────────────────────── */

export type AutomaticCollection = {
  readonly slug: string
  readonly name: string
  readonly rule: CollectionRule
  readonly phase: 1 | 2
}

/**
 * §11.2's automatic collections, transcribed. Manual and curated rows from the
 * same table (Diwali, Valentine's, Luxury/signature, Corporate gifting) are
 * deliberately absent: they have no rule, so they are admin data rather than
 * code.
 *
 * The Phase 2 rows that *are* rules are included, because the rule engine
 * already supports them and shipping the definition costs nothing — E2 says the
 * tagging layer ships in Phase 1 "even though most consumers are Phase 2". Which
 * of these is *published* is a flag on the row, not a property of this list.
 *
 * §9.3 makes slugs immutable with DB-stored 301s. These slugs are therefore a
 * commitment: changing one later is a redirect, not an edit.
 */
export const LAUNCH_COLLECTIONS: readonly AutomaticCollection[] = [
  {
    slug: 'gifts-under-500',
    name: 'Gifts under ₹500',
    rule: { type: 'price_band', max_price_minor: 50_000, requires_in_stock: true },
    phase: 1,
  },
  {
    slug: 'gifts-under-1000',
    name: 'Gifts under ₹1,000',
    rule: { type: 'price_band', max_price_minor: 100_000, requires_in_stock: true },
    phase: 1,
  },
  {
    slug: 'gifts-under-2000',
    name: 'Gifts under ₹2,000',
    rule: { type: 'price_band', max_price_minor: 200_000, requires_in_stock: true },
    phase: 1,
  },
  {
    slug: 'bestsellers',
    name: 'Bestsellers',
    // Thirty days rather than seven: this catalogue is gifting, and a
    // seven-day window in the week after Diwali reports the festival rather
    // than the business. Twenty-four is two full grid rows at twelve columns.
    rule: { type: 'bestsellers', window_days: 30, limit: 24 },
    phase: 1,
  },
  {
    slug: 'new-arrivals',
    name: 'New arrivals',
    rule: { type: 'new_arrivals', within_days: 60 },
    phase: 1,
  },
  {
    slug: 'personalised-gifts',
    name: 'Personalised gifts',
    rule: { type: 'attribute', attribute: 'personalisable' },
    phase: 1,
  },
  {
    slug: 'gift-bundles',
    name: 'Gift bundles',
    rule: { type: 'attribute', attribute: 'bundle' },
    phase: 1,
  },
  {
    slug: 'birthday-gifts',
    name: 'Birthday gifts',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.OCCASION, values: ['birthday'] },
    phase: 1,
  },
  {
    slug: 'anniversary-gifts',
    name: 'Anniversary gifts',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.OCCASION, values: ['anniversary'] },
    phase: 1,
  },
  {
    slug: 'housewarming-gifts',
    name: 'Housewarming gifts',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.OCCASION, values: ['housewarming'] },
    phase: 2,
  },
  {
    slug: 'wedding-return-gifts',
    name: 'Wedding & return gifts',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.OCCASION, values: ['wedding'] },
    phase: 2,
  },
  {
    slug: 'gifts-for-parents',
    name: 'Gifts for parents',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.RECIPIENT, values: ['mother', 'father'] },
    phase: 2,
  },
  {
    slug: 'cosy-and-warm',
    name: 'Cosy & warm',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.MOOD, values: ['warm', 'woody'] },
    phase: 2,
  },
  {
    slug: 'fresh-and-light',
    name: 'Fresh & light',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.MOOD, values: ['fresh', 'floral'] },
    phase: 2,
  },
  {
    slug: 'self-care-edit',
    name: 'Self-care edit',
    rule: { type: 'tag', dimension: TAG_DIMENSIONS.MOOD, values: ['calming'] },
    phase: 2,
  },
] as const
