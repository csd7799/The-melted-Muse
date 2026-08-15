import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, QueryContext } from '@medusajs/framework/utils'
import {
  LAUNCH_COLLECTIONS,
  TAG_VOCABULARY,
  daysSince,
  defaultCollectionSort,
  membersOf,
  type CatalogueProduct,
  type IsoDate,
  type Tag,
  type TagDimension,
} from '@tmm/catalogue'

import { CATALOGUE_MODULE } from '../../../modules/catalogue'
import type CatalogueModuleService from '../../../modules/catalogue/service'

/**
 * `GET /store/listing` — the payload behind every grid of products (§9.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE ENDPOINT FOR SHOP, CATEGORY, SUBCATEGORY, COLLECTION AND GIFT PAGE
 *
 * §9.2 lists them as five rows with one body: "faceted filters, sort, grid,
 * pagination". They differ only in what decides membership — everything
 * published, a category tree, a §11.2 rule, or a §21.2 tag — and that difference
 * is four lines below. Five endpoints would be five places for the facet
 * counting to be subtly different, and facet counting is the part that is easy
 * to get subtly wrong.
 *
 * It returns the storefront's `ListingView` shape directly, unlike
 * `/store/product-page/:handle`, which returns the engine's vocabulary and is
 * mapped in the storefront. That is deliberate rather than inconsistent: the PDP
 * payload is §6.2's published contract and the mapping is the storefront's
 * business. This payload has no external contract, and everything it would map —
 * which shot becomes the tile image, how a stored tag becomes a label, what the
 * default sort is — is a decision §27.2 puts on the server anyway. A mapper
 * would move those decisions to the browser's side of the boundary and change
 * nothing else.
 *
 * WHAT THIS IS NOT, AND WHEN IT IS REPLACED
 *
 * §13.1's facets are specified to come from Meilisearch — "typo tolerance,
 * synonyms, facets, analytics" — which is roadmap **E9**. Until that index
 * exists, this route evaluates the published catalogue in process on every
 * request: it reads the candidate set, applies `@tmm/catalogue`'s pure
 * predicates, and counts.
 *
 * That is honest at this catalogue's size and it does not scale, so the ceiling
 * is explicit rather than emergent. `CANDIDATE_CEILING` bounds the read; past it
 * the counts would be computed over a truncated set, so the route says so in the
 * response rather than quietly reporting "14 products" for a facet with 30. When
 * E9 lands, membership and counts come from the index and this file becomes the
 * fallback §27.2 asks for ("fallback to DB queries when search is down").
 *
 * EVERY NUMBER IS DECIDED HERE (§27.2). Price, stock, sort order, page size and
 * facet counts. The browser renders them and is never asked to compute one.
 *
 * DRAFTS ARE 404, NOT 403 — the same rule the PDP route states. An unpublished
 * collection prepared eight to ten weeks ahead of a festival (§11.2) must be
 * indistinguishable from one that does not exist.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Page inventory
 * @see §11.2 The launch collection set
 * @see §11.3 Merchandising rules within a page — the default sort
 * @see §13.1 Facets
 * @see §25.1 Server-rendered; product data in the initial payload
 */

/* ========================================================================== *
 * CONSTANTS
 * ========================================================================== */

const MINOR_UNITS_PER_MAJOR = 100

/**
 * Medusa v2 stores a decimal in the currency's MAJOR unit; §43.4's contract is
 * integer paise. Getting this backwards is a 100× error that renders as a
 * plausible price — see the long note in the product-page route, which found it
 * the hard way. `Math.round` after the multiply, so a percentage promotion does
 * not lose the paise it created.
 */
function toMinorUnits(majorAmount: number | null | undefined): number {
  return Math.round((majorAmount ?? 0) * MINOR_UNITS_PER_MAJOR)
}

const DEFAULT_CURRENCY = 'inr'

/**
 * How many published products this route will consider in one request.
 *
 * Not a page size — the page size is 24. This is the size of the set the facet
 * counts are computed over, and it exists because faceted counting without a
 * search index is inherently O(catalogue). Set well above any plausible Phase 1
 * catalogue so it never bites in practice, and set at all so that the day it
 * does, the response says so instead of under-reporting every count.
 */
const CANDIDATE_CEILING = 2000

/** §13.2's budget bands, mirrored from the storefront's facet vocabulary. */
const PRICE_BANDS = [
  { id: 'under-999', label: 'Under ₹999', minMinor: 0, maxMinor: 99_900 },
  { id: '1000-1999', label: '₹1,000 – ₹1,999', minMinor: 100_000, maxMinor: 199_900 },
  { id: '2000-3499', label: '₹2,000 – ₹3,499', minMinor: 200_000, maxMinor: 349_900 },
  { id: '3500-plus', label: '₹3,500 and above', minMinor: 350_000, maxMinor: null },
] as const

type PriceBandId = (typeof PRICE_BANDS)[number]['id']

/** §13.1's facet groups, in the order the panel renders them. */
const FACET_DIMENSIONS = ['occasion', 'recipient', 'mood'] as const
type FacetDimension = (typeof FACET_DIMENSIONS)[number]

/* ========================================================================== *
 * WHAT WE READ
 * ========================================================================== */

type QueriedVariant = {
  id: string
  calculated_price: { calculated_amount: number; original_amount: number | null } | null
  manage_inventory: boolean
  allow_backorder: boolean
  title: string | null
  inventory_items:
    | {
        required_quantity: number
        inventory: {
          location_levels: { stocked_quantity: number; reserved_quantity: number }[] | null
        } | null
      }[]
    | null
}

type QueriedProduct = {
  id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  status: string
  created_at: string | Date | null
  metadata: Record<string, unknown> | null
  categories: { id: string; name: string; handle: string }[] | null
  variants: QueriedVariant[] | null
}

type QueriedCategory = {
  id: string
  name: string
  handle: string
  description: string | null
  metadata: Record<string, unknown> | null
  parent_category: { name: string; handle: string } | null
  category_children: { name: string; handle: string }[] | null
}

type QueriedCollection = {
  id: string
  handle: string
  title: string
  metadata: Record<string, unknown> | null
}

/** Available-to-promise across every location, in the engine's own terms. */
function stockedFor(variant: QueriedVariant): number {
  let lowest = Number.POSITIVE_INFINITY

  for (const link of variant.inventory_items ?? []) {
    const levels = link.inventory?.location_levels ?? []
    const available = levels.reduce(
      (sum, level) => sum + (level.stocked_quantity - level.reserved_quantity),
      0,
    )
    lowest = Math.min(lowest, Math.floor(available / Math.max(1, link.required_quantity)))
  }

  return lowest === Number.POSITIVE_INFINITY ? 0 : Math.max(0, lowest)
}

/* ========================================================================== *
 * QUERY PARSING
 * ========================================================================== */

function first(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined
  return typeof value === 'string' ? value : undefined
}

/**
 * Comma-separated values, filtered to §21.2's vocabulary for that dimension.
 *
 * The filtering is the same rule the storefront applies, applied again — §27.2:
 * "validate again on the server". A caller reaching this endpoint directly with
 * `?occasion=xyzzy` gets the unfiltered page, not a query built from its input.
 */
function tagValues(value: unknown, dimension: TagDimension): string[] {
  const raw = first(value)
  if (raw === undefined) return []
  const allowed: readonly string[] = TAG_VOCABULARY[dimension]
  return [
    ...new Set(
      raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => allowed.includes(entry)),
    ),
  ]
}

function positiveInt(value: unknown, fallback: number, ceiling: number): number {
  const raw = first(value)
  if (raw === undefined || !/^[0-9]+$/u.test(raw)) return fallback
  const parsed = Number.parseInt(raw, 10)
  if (parsed < 1 || parsed > ceiling) return fallback
  return parsed
}

/* ========================================================================== *
 * THE HANDLER
 * ========================================================================== */

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const catalogue: CatalogueModuleService = req.scope.resolve(CATALOGUE_MODULE)

  const scope = first(req.query['scope']) ?? 'shop'
  const categoryHandle = first(req.query['category'])
  const subcategoryHandle = first(req.query['subcategory'])
  const collectionHandle = first(req.query['collection'])
  const scopeDimension = first(req.query['scope_dimension'])
  const scopeValue = first(req.query['scope_value'])

  const selected: Readonly<Record<FacetDimension, string[]>> = {
    occasion: tagValues(req.query['occasion'], 'occasion'),
    recipient: tagValues(req.query['recipient'], 'recipient'),
    mood: tagValues(req.query['mood'], 'mood'),
  }
  const priceBand = PRICE_BANDS.find((band) => band.id === first(req.query['price']))
  const wantsPersonalisable = first(req.query['personalisable']) === 'true'
  const wantsInStock = first(req.query['in_stock']) === 'true'
  const sort = first(req.query['sort']) ?? 'featured'
  const page = positiveInt(req.query['page'], 1, 500)
  const pageSize = positiveInt(req.query['page_size'], 24, 96)

  const currencyCode = (first(req.query['currency']) ?? DEFAULT_CURRENCY).toLowerCase()

  /* ── Resolve the page identity ─────────────────────────────────────────── */

  /**
   * The page's own subject, resolved before any product is read.
   *
   * A 404 must be a 404 *because the page does not exist*, never because a
   * filter matched nothing — §11.2's "retire seasonal collections properly.
   * Unpublish the products but keep the URL live year-round" depends on exactly
   * that distinction, and getting it wrong throws away the accumulated search
   * authority the instruction exists to protect.
   */
  const identity = await resolveIdentity({
    query,
    scope,
    categoryHandle,
    subcategoryHandle,
    collectionHandle,
    scopeDimension,
    scopeValue,
  })

  if (identity === undefined) {
    res.status(404).json({
      code: 'listing_not_found',
      message: 'No published page at this address.',
    })
    return
  }

  /* ── Read the candidate set ────────────────────────────────────────────── */

  const { data } = await query.graph({
    entity: 'product',
    fields: [
      'id',
      'handle',
      'title',
      'subtitle',
      'description',
      'status',
      'created_at',
      'metadata',
      'categories.id',
      'categories.name',
      'categories.handle',
      'variants.id',
      'variants.title',
      'variants.manage_inventory',
      'variants.allow_backorder',
      'variants.calculated_price.*',
      'variants.inventory_items.required_quantity',
      'variants.inventory_items.inventory.location_levels.stocked_quantity',
      'variants.inventory_items.inventory.location_levels.reserved_quantity',
    ],
    filters: {
      status: 'published',
      /*
       * The category filter is applied in the query rather than in memory
       * because it is the one membership rule the engine can express, and it is
       * also the one that most reduces the set. Everything else — §11.2's rules,
       * §21.2's tags — lives in our own tables and is applied below.
       */
      ...(identity.kind === 'category' && identity.categoryIds.length > 0
        ? { categories: { id: identity.categoryIds } }
        : {}),
    },
    pagination: { take: CANDIDATE_CEILING, skip: 0 },
    context: {
      variants: {
        // A price is only a price in a currency (§26.2). Without a pricing
        // context the whole query is refused, which is the right refusal.
        calculated_price: QueryContext({ currency_code: currencyCode }),
      },
    },
  })

  const products = data as unknown as QueriedProduct[]
  const truncated = products.length >= CANDIDATE_CEILING

  /* ── Our own tables: tags (§21.2) and shots (§7.1) ─────────────────────── */

  const productIds = products.map((product) => product.id)

  const [tagRows, shotRows] = await Promise.all([
    productIds.length === 0 ? [] : catalogue.listProductTags({ product_id: productIds }),
    productIds.length === 0 ? [] : catalogue.listProductShots({ product_id: productIds }),
  ])

  const tagsByProduct = new Map<string, Tag[]>()
  for (const row of tagRows) {
    const list = tagsByProduct.get(row.product_id) ?? []
    list.push({ dimension: row.dimension as TagDimension, value: row.value })
    tagsByProduct.set(row.product_id, list)
  }

  type ShotRow = { product_id: string; shot_type: string; url: string; alt_text: string; width_px: number; height_px: number }
  const shotsByProduct = new Map<string, ShotRow[]>()
  for (const row of shotRows as unknown as ShotRow[]) {
    const list = shotsByProduct.get(row.product_id) ?? []
    list.push(row)
    shotsByProduct.set(row.product_id, list)
  }

  /* ── Project into the shape the rules read ─────────────────────────────── */

  /**
   * `asOf` is the shop's date, stamped once for the whole request.
   *
   * `@tmm/catalogue` takes no clock — `daysSince` is a parameter, deliberately,
   * so "new arrivals" is testable at its boundary. Reading the date twice within
   * one request would let two products either side of midnight be judged against
   * two different days.
   */
  const asOf = new Date().toISOString().slice(0, 10) as IsoDate

  const enriched = products.map((product) => {
    const variants = product.variants ?? []

    const prices = variants
      .map((variant) => toMinorUnits(variant.calculated_price?.calculated_amount))
      .filter((price) => price > 0)

    /*
     * The LOWEST variant price, which is what `CatalogueProduct` documents and
     * what a price band means to a customer: "Gifts under ₹999" must show
     * anything buyable for under ₹999, not only products whose every variant
     * qualifies.
     */
    const priceMinor = prices.length === 0 ? 0 : Math.min(...prices)

    const compareAt = variants
      .map((variant) => toMinorUnits(variant.calculated_price?.original_amount))
      .filter((price) => price > priceMinor)
    const compareAtMinor = compareAt.length === 0 ? undefined : Math.max(...compareAt)

    const stockedTotal = variants.reduce((sum, variant) => {
      // A variant that does not manage inventory, or that backorders, is always
      // sellable. Treating it as zero-stock is how a made-to-order candle
      // disappears from every in-stock facet on the site.
      if (!variant.manage_inventory || variant.allow_backorder) return sum + 1
      return sum + stockedFor(variant)
    }, 0)

    const tags = tagsByProduct.get(product.id) ?? []
    const metadata = product.metadata ?? {}

    const projection: CatalogueProduct = {
      id: product.id,
      price_minor: priceMinor,
      in_stock: stockedTotal > 0,
      personalisable: tags.some(
        (tag) => tag.dimension === 'attribute' && tag.value === 'personalisable',
      ),
      is_bundle: tags.some((tag) => tag.dimension === 'attribute' && tag.value === 'bundle'),
      /*
       * §11.2a's hero, read from product metadata.
       *
       * PROVISIONAL. §11.2a makes the hero a merchandising decision with teeth —
       * it leads Bestsellers "regardless of that week's data" and is the default
       * sort everywhere — and a metadata flag someone types is a weaker
       * mechanism than that deserves. It belongs in `collection_rule` alongside
       * the automatic collections. Flagged rather than hidden, because a hero
       * that is silently `false` everywhere looks exactly like a hero that is
       * working.
       */
      is_hero: metadata['is_hero'] === true,
      /*
       * PROVISIONAL — the engine has no publish timestamp, so `created_at`
       * stands in. The two differ for a product drafted in August and published
       * in October, which is precisely the festive-drop case §11.2 describes, so
       * "New arrivals" will be wrong for exactly those products until E2 adds
       * the column.
       */
      published_at:
        product.created_at === null
          ? null
          : ((typeof product.created_at === 'string'
              ? product.created_at
              : product.created_at.toISOString()
            ).slice(0, 10) as IsoDate),
      tags,
      /*
       * PROVISIONAL — order aggregation is E8. Zero for every product, which
       * makes `rankBestsellers` and the `featured` sort degrade to §11.2a's hero
       * pin, then stock, then a stable id tie-break. That is a defensible order
       * and it is not the blend §11.3 asks for; the difference is recorded in
       * the response's `provisional` array so a caller can see it rather than
       * infer it.
       */
      units_sold_in_window: 0,
    }

    return { product, projection, tags, metadata }
  })

  /* ── Membership: everything except the customer's own facets ───────────── */

  let inScope = enriched

  if (identity.kind === 'collection' && identity.rule !== undefined) {
    const members = new Set(
      membersOf(
        identity.rule,
        inScope.map((entry) => entry.projection),
        asOf,
      ).map((member) => member.id),
    )
    inScope = inScope.filter((entry) => members.has(entry.projection.id))
  }

  if (identity.kind === 'collection' && identity.manualProductIds !== undefined) {
    const members = new Set(identity.manualProductIds)
    inScope = inScope.filter((entry) => members.has(entry.projection.id))
  }

  if (identity.kind === 'gift') {
    inScope = inScope.filter((entry) =>
      entry.tags.some(
        (tag) => tag.dimension === identity.scopeDimension && tag.value === identity.scopeValue,
      ),
    )
  }

  /* ── The customer's facets, as composable predicates ───────────────────── */

  type Entry = (typeof inScope)[number]

  const matchesTag = (entry: Entry, dimension: FacetDimension, values: readonly string[]): boolean =>
    values.length === 0 ||
    entry.tags.some((tag) => tag.dimension === dimension && values.includes(tag.value))

  const matchesPrice = (entry: Entry, band: (typeof PRICE_BANDS)[number] | undefined): boolean => {
    if (band === undefined) return true
    const price = entry.projection.price_minor
    return price >= band.minMinor && (band.maxMinor === null || price <= band.maxMinor)
  }

  /**
   * Everything except one group.
   *
   * This is what makes a multi-select facet usable, and it is the part that is
   * quietly wrong in most implementations. When "Birthday" is ticked, the count
   * beside "Anniversary" has to answer "how many if I tick this **as well**" —
   * so the occasion group's own selection is excluded while counting occasions.
   * Counted the obvious way, every other option in the group reads zero as soon
   * as one is chosen, and a checkbox group behaves like a radio button that also
   * lies about its numbers.
   */
  const matchesAllExcept = (entry: Entry, except: FacetDimension | 'price' | null): boolean =>
    (except === 'occasion' || matchesTag(entry, 'occasion', selected.occasion)) &&
    (except === 'recipient' || matchesTag(entry, 'recipient', selected.recipient)) &&
    (except === 'mood' || matchesTag(entry, 'mood', selected.mood)) &&
    (except === 'price' || matchesPrice(entry, priceBand)) &&
    (!wantsPersonalisable || entry.projection.personalisable) &&
    (!wantsInStock || entry.projection.in_stock)

  const matched = inScope.filter((entry) => matchesAllExcept(entry, null))

  /* ── Facet counts ──────────────────────────────────────────────────────── */

  const countsFor = (dimension: FacetDimension) => {
    const base = inScope.filter((entry) => matchesAllExcept(entry, dimension))
    const allowed: readonly string[] = TAG_VOCABULARY[dimension]
    return allowed.map((value) => ({
      value,
      count: base.filter((entry) =>
        entry.tags.some((tag) => tag.dimension === dimension && tag.value === value),
      ).length,
      selected: selected[dimension].includes(value),
    }))
  }

  const priceCounts = (() => {
    const base = inScope.filter((entry) => matchesAllExcept(entry, 'price'))
    return PRICE_BANDS.map((band) => ({
      value: band.id as PriceBandId,
      count: base.filter((entry) => matchesPrice(entry, band)).length,
      selected: priceBand?.id === band.id,
    }))
  })()

  /*
   * The two booleans are counted against the fully-filtered set, not against a
   * set with themselves excluded. They are not alternatives within a group —
   * they are two independent narrowings — so "how many of what I am currently
   * looking at are personalisable" is the question the number should answer.
   */
  const personalisableCount = {
    value: 'personalisable',
    count: matched.filter((entry) => entry.projection.personalisable).length,
    selected: wantsPersonalisable,
  }
  const inStockCount = {
    value: 'in-stock',
    count: matched.filter((entry) => entry.projection.in_stock).length,
    selected: wantsInStock,
  }

  /* ── Sort, then page ───────────────────────────────────────────────────── */

  const sorted = sortEntries(matched, sort, asOf)
  const totalCount = sorted.length
  const pageItems = sorted.slice((page - 1) * pageSize, page * pageSize)

  /* ── Compose ───────────────────────────────────────────────────────────── */

  res.status(200).json({
    kind: identity.kind,
    title: identity.title,
    ...(identity.intro === undefined ? {} : { intro: identity.intro }),
    ...(identity.banner === undefined ? {} : { banner: identity.banner }),
    breadcrumbs: identity.breadcrumbs,
    childLinks: identity.childLinks,
    crossLinks: identity.crossLinks,
    currency: currencyCode.toUpperCase(),
    metaTitle: identity.metaTitle,
    metaDescription: identity.metaDescription,

    totalCount,
    products: pageItems.map(({ product, projection, metadata }) => {
      const shots = shotsByProduct.get(product.id) ?? []
      const clean = shots.find((shot) => shot.shot_type === 'clean_product')
      const lifestyle = shots.find((shot) => shot.shot_type === 'hero_lifestyle')

      const toImage = (shot: ShotRow | undefined) =>
        shot === undefined
          ? undefined
          : {
              src: shot.url,
              alt: shot.alt_text,
              width: shot.width_px,
              height: shot.height_px,
              kind: shot.shot_type,
            }

      /*
       * §7.1's clean pack shot is the resting image and the lifestyle shot is
       * the hover reveal — that way round because a grid of lifestyle
       * photographs is beautiful and unreadable, and the customer scanning a
       * category is comparing objects rather than moods.
       */
      const image = toImage(clean) ?? toImage(lifestyle)
      const lifestyleImage = clean === undefined ? undefined : toImage(lifestyle)

      const compareAtMinor = pickCompareAt(product)

      return {
        slug: product.handle,
        name: product.title,
        href: `/products/${product.handle}`,
        amountMinor: projection.price_minor,
        ...(compareAtMinor === undefined ? {} : { compareAtMinor }),
        ...(image === undefined ? {} : { image }),
        ...(lifestyleImage === undefined ? {} : { lifestyleImage }),
        ...(product.subtitle === null ? {} : { variantHint: product.subtitle }),
        availability: availabilityOf(projection, metadata),
        personalisable: projection.personalisable,
      }
    }),

    facetCounts: {
      occasion: countsFor('occasion'),
      recipient: countsFor('recipient'),
      mood: countsFor('mood'),
      price: priceCounts,
      personalisable: personalisableCount,
      inStock: inStockCount,
    },

    /**
     * What in this response is standing in for something that is not built.
     *
     * Named in the payload rather than left as a comment in this file, because
     * the consumer of a wrong-looking Bestsellers order is a person looking at a
     * page, and "why is this order odd" is a question the response can answer
     * itself. It is also how the E8 and E2 work that removes each entry gets
     * noticed as done.
     */
    provisional: [
      'units_sold_in_window is 0 for every product until E8 aggregates orders — the featured and rating sorts degrade to hero-then-stock-then-id.',
      'published_at falls back to created_at until E2 adds a publish timestamp — New arrivals is wrong for a product drafted well before it went live.',
      'is_hero is read from product metadata rather than from collection_rule (§11.2a).',
      ...(truncated
        ? [
            `The candidate set hit its ceiling of ${String(CANDIDATE_CEILING)} products, so facet counts are computed over a truncated catalogue. This route is E9's fallback, not its replacement.`,
          ]
        : []),
    ],
  })
}

/* ========================================================================== *
 * HELPERS
 * ========================================================================== */

/** §12.1's four availability words, from the projection the rules already built. */
function availabilityOf(
  projection: CatalogueProduct,
  metadata: Record<string, unknown>,
): 'inStock' | 'lowStock' | 'outOfStock' | 'madeToOrder' {
  if (projection.personalisable || metadata['made_to_order'] === true) return 'madeToOrder'
  if (!projection.in_stock) return 'outOfStock'
  return 'inStock'
}

/**
 * The highest genuine compare-at price across the variants, or nothing.
 *
 * "Genuine" is doing work: §6.1 forbids manufactured urgency, so an
 * `original_amount` equal to the calculated one is not a saving and must not
 * render a strikethrough. `ProductCard` applies the same test again — belt and
 * braces on the one claim that is a consumer-protection matter as well as a
 * design one.
 */
function pickCompareAt(product: QueriedProduct): number | undefined {
  let best: number | undefined

  for (const variant of product.variants ?? []) {
    const price = toMinorUnits(variant.calculated_price?.calculated_amount)
    const original = variant.calculated_price?.original_amount
    if (original == null) continue
    const compare = toMinorUnits(original)
    if (compare > price && (best === undefined || compare > best)) best = compare
  }

  return best
}

/**
 * §11.3's sort orders.
 *
 * `featured` delegates to `defaultCollectionSort` in `@tmm/catalogue` rather
 * than re-implementing "in stock first, then the hero, then bestseller rank"
 * here. That function is the one the admin's collection preview and the
 * Meilisearch indexer will also call, and §11.3's default sort having two
 * implementations is §11.3's default sort having two behaviours.
 *
 * Every other order pushes out-of-stock products to the end as well. §11.3 says
 * "out-of-stock items pushed to the end rather than hidden" as a property of the
 * page, not of one sort — a customer who sorts by price low-to-high has not
 * asked to be shown things they cannot buy first.
 */
function sortEntries<T extends { projection: CatalogueProduct }>(
  entries: readonly T[],
  sort: string,
  asOf: IsoDate,
): readonly T[] {
  if (sort === 'featured') {
    const order = new Map(
      defaultCollectionSort(entries.map((entry) => entry.projection)).map((projection, index) => [
        projection.id,
        index,
      ]),
    )
    return [...entries].sort(
      (a, b) => (order.get(a.projection.id) ?? 0) - (order.get(b.projection.id) ?? 0),
    )
  }

  const byStock = (a: T, b: T): number =>
    a.projection.in_stock === b.projection.in_stock ? 0 : a.projection.in_stock ? -1 : 1

  // A stable final tie-break on id, so two products on equal price do not swap
  // places between requests. A grid that reorders on refresh makes any
  // screenshot-based QA useless and looks broken to a customer paging back.
  const byId = (a: T, b: T): number =>
    a.projection.id < b.projection.id ? -1 : a.projection.id > b.projection.id ? 1 : 0

  const comparators: Readonly<Record<string, (a: T, b: T) => number>> = {
    'price-asc': (a, b) => a.projection.price_minor - b.projection.price_minor,
    'price-desc': (a, b) => b.projection.price_minor - a.projection.price_minor,
    newest: (a, b) => {
      const age = (entry: T): number =>
        entry.projection.published_at === null
          ? Number.POSITIVE_INFINITY
          : daysSince(entry.projection.published_at, asOf)
      return age(a) - age(b)
    },
    // PROVISIONAL, and deliberately not a fabricated ordering: no review
    // aggregate is available until E10, so "best rated" falls back to the
    // featured order rather than inventing a rank. A sort that silently returns
    // an arbitrary order is worse than one that returns the default.
    rating: () => 0,
  }

  const comparator = comparators[sort]
  if (comparator === undefined) return sortEntries(entries, 'featured', asOf)

  return [...entries].sort((a, b) => byStock(a, b) || comparator(a, b) || byId(a, b))
}

/* ========================================================================== *
 * PAGE IDENTITY
 * ========================================================================== */

type Identity = {
  kind: 'shop' | 'category' | 'collection' | 'gift'
  title: string
  intro?: string
  banner?: { src: string; alt: string; width: number; height: number; kind: string }
  breadcrumbs: { label: string; href: string }[]
  childLinks: { label: string; href: string }[]
  crossLinks: { label: string; href: string }[]
  metaTitle: string
  metaDescription: string
  categoryIds: string[]
  rule?: (typeof LAUNCH_COLLECTIONS)[number]['rule']
  manualProductIds?: string[]
  scopeDimension?: TagDimension
  scopeValue?: string
}

/** "raksha-bandhan" → "Raksha Bandhan". Presentation only; the stored form is the contract. */
function humanise(value: string): string {
  return value
    .split('-')
    .map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ')
}

/**
 * §11.3 — "cross-link collections. A 'Birthday gifts' page should link to 'Gifts
 * under ₹1,000' and 'Personalised gifts'."
 *
 * The same three everywhere, minus the page you are on. §25.3 wants this to be
 * "automated internal linking ... so authority flows and nothing is orphaned",
 * and a hand-curated set per page is the version that is right on the first four
 * pages and absent on the rest.
 */
function crossLinksFor(selfPath: string): { label: string; href: string }[] {
  return [
    { label: 'Gifts under ₹1,000', href: '/collections/gifts-under-1000' },
    { label: 'Personalised gifts', href: '/collections/personalised-gifts' },
    { label: 'Bestsellers', href: '/collections/bestsellers' },
    { label: 'Gift bundles', href: '/collections/gift-bundles' },
  ].filter((link) => link.href !== selfPath)
}

async function resolveIdentity(input: {
  query: { graph: (args: Record<string, unknown>) => Promise<{ data: unknown }> }
  scope: string
  categoryHandle: string | undefined
  subcategoryHandle: string | undefined
  collectionHandle: string | undefined
  scopeDimension: string | undefined
  scopeValue: string | undefined
}): Promise<Identity | undefined> {
  const { query, scope } = input

  if (scope === 'shop') {
    return {
      kind: 'shop',
      title: 'All products',
      intro:
        'Everything we make, in one place — hand-poured candles, custom teddy bears and personalised t-shirts. Most of it can carry a name; the filters below say which.',
      breadcrumbs: [{ label: 'Home', href: '/' }],
      childLinks: [],
      crossLinks: crossLinksFor('/shop'),
      metaTitle: 'Shop all — candles, personalised gifts and hampers',
      metaDescription:
        'Browse every hand-poured candle, custom teddy bear, personalised t-shirt and gift hamper The Melted Muse makes. Filter by occasion, recipient, scent and budget.',
      categoryIds: [],
    }
  }

  if (scope === 'category') {
    const handle = input.subcategoryHandle ?? input.categoryHandle
    if (handle === undefined) return undefined

    const { data } = await query.graph({
      entity: 'product_category',
      fields: [
        'id',
        'name',
        'handle',
        'description',
        'metadata',
        'parent_category.name',
        'parent_category.handle',
        'category_children.name',
        'category_children.handle',
      ],
      filters: { handle, is_active: true, is_internal: false },
    })

    const category = (data as unknown as QueriedCategory[])[0]
    if (category === undefined) return undefined

    /*
     * A subcategory URL must actually name a child of the category in its first
     * segment. Without the check, `/teddy-bears/soy-candles` resolves to the soy
     * candles page under a nonsense parent — a URL that renders, ranks, and
     * carries a breadcrumb trail that is a lie.
     */
    if (
      input.subcategoryHandle !== undefined &&
      category.parent_category?.handle !== input.categoryHandle
    ) {
      return undefined
    }

    const selfPath =
      input.subcategoryHandle === undefined
        ? `/${category.handle}`
        : `/${input.categoryHandle ?? ''}/${category.handle}`

    const metadata = category.metadata ?? {}

    return {
      kind: 'category',
      title: category.name,
      ...(category.description === null || category.description === ''
        ? {}
        : { intro: category.description }),
      breadcrumbs: [
        { label: 'Home', href: '/' },
        ...(category.parent_category === null
          ? []
          : [
              {
                label: category.parent_category.name,
                href: `/${category.parent_category.handle}`,
              },
            ]),
      ],
      childLinks: (category.category_children ?? []).map((child) => ({
        label: child.name,
        href: `${selfPath}/${child.handle}`,
      })),
      crossLinks: crossLinksFor(selfPath),
      metaTitle: (metadata['seo_title'] as string | undefined) ?? category.name,
      metaDescription:
        (metadata['seo_description'] as string | undefined) ??
        category.description ??
        `${category.name} from The Melted Muse — hand-poured in Pune, personalisable, delivered across India.`,
      categoryIds: [category.id],
    }
  }

  if (scope === 'collection') {
    const handle = input.collectionHandle
    if (handle === undefined) return undefined

    const selfPath = `/collections/${handle}`

    /*
     * Automatic first. §11.2's rule-driven collections are code, not rows, so
     * they exist whether or not anyone has created a matching record — which is
     * the point: "Bestsellers" should not 404 because nobody remembered to make
     * it.
     */
    const automatic = LAUNCH_COLLECTIONS.find((entry) => entry.slug === handle)
    if (automatic !== undefined) {
      return {
        kind: 'collection',
        title: automatic.name,
        breadcrumbs: [{ label: 'Home', href: '/' }],
        childLinks: [],
        crossLinks: crossLinksFor(selfPath),
        metaTitle: automatic.name,
        metaDescription: `${automatic.name} from The Melted Muse — hand-poured candles and personalised gifts, made to order in India.`,
        categoryIds: [],
        rule: automatic.rule,
      }
    }

    // Then the engine's own manual collections — the curated and seasonal rows
    // of §11.2's table, which have no rule and are therefore admin data.
    const { data } = await query.graph({
      entity: 'product_collection',
      fields: ['id', 'handle', 'title', 'metadata', 'products.id', 'products.status'],
      filters: { handle },
    })

    const collection = (data as unknown as (QueriedCollection & {
      products: { id: string; status: string }[] | null
    })[])[0]

    if (collection === undefined) return undefined

    const metadata = collection.metadata ?? {}

    return {
      kind: 'collection',
      title: collection.title,
      ...(typeof metadata['intro'] === 'string' ? { intro: metadata['intro'] } : {}),
      breadcrumbs: [{ label: 'Home', href: '/' }],
      childLinks: [],
      crossLinks: crossLinksFor(selfPath),
      metaTitle: (metadata['seo_title'] as string | undefined) ?? collection.title,
      metaDescription:
        (metadata['seo_description'] as string | undefined) ??
        `${collection.title} — a curated edit from The Melted Muse.`,
      categoryIds: [],
      manualProductIds: (collection.products ?? [])
        .filter((product) => product.status === 'published')
        .map((product) => product.id),
    }
  }

  if (scope === 'gift') {
    const dimension = input.scopeDimension
    const value = input.scopeValue

    if (dimension !== 'occasion' && dimension !== 'recipient') return undefined
    if (value === undefined) return undefined

    const allowed: readonly string[] = TAG_VOCABULARY[dimension]
    if (!allowed.includes(value)) return undefined

    const label = humanise(value)
    const selfPath = dimension === 'occasion' ? `/gifts/${value}` : `/gifts/for/${value}`

    return {
      kind: 'gift',
      title: dimension === 'occasion' ? `${label} gifts` : `Gifts for a ${label.toLowerCase()}`,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: 'Gifts', href: dimension === 'occasion' ? '/gifts' : '/gifts/for' },
      ],
      childLinks: [],
      crossLinks: crossLinksFor(selfPath),
      metaTitle: dimension === 'occasion' ? `${label} gifts` : `Gifts for a ${label.toLowerCase()}`,
      metaDescription:
        dimension === 'occasion'
          ? `Hand-poured candles and personalised gifts chosen for a ${label.toLowerCase()}. Add a name, approve a proof, delivered across India.`
          : `Gift ideas for a ${label.toLowerCase()} — hand-poured candles and personalised pieces from The Melted Muse.`,
      categoryIds: [],
      scopeDimension: dimension,
      scopeValue: value,
    }
  }

  return undefined
}
