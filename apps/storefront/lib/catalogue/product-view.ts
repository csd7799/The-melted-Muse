/**
 * The PDP's data contract (§12.1, roadmap E3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE ZONES SHARE ONE VIEW MODEL RATHER THAN FETCHING WHAT THEY NEED
 *
 * §25.1 requires the product data to be in the initial HTML payload, and §29.2
 * budgets the PDP's LCP. Fifteen zones each resolving their own data is fifteen
 * chances to add a waterfall, and the two zones most likely to do it — reviews
 * and related products — are also the two furthest down the page, where a late
 * fetch shifts everything above it.
 *
 * So the page resolves once, on the server, and hands each zone a slice. A zone
 * is a pure function of its slice. That is also what makes the zone-order gate
 * in `features/product/zone-order.ts` meaningful: order is a property of the
 * page, not an emergent result of which fetch resolved first.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EVERY MONEY FIELD IS IN PAISE
 *
 * Integer minor units, never rupees, and `@tmm/ui`'s `assertMinorUnits` holds
 * callers to it. A float rupee amount is the standard way a ₹1,299.00 becomes
 * ₹1,298.99 somewhere between the database and the invoice.
 *
 * @see §12.1  Layout and content order — the zone list this shape serves
 * @see §25.1  Server-rendered, product data in the initial payload
 * @see §21.2  The four tagging dimensions
 */

import type { ShotType, TagDimension } from '@tmm/catalogue';
import type { Currency } from '@tmm/ui/money';

/** Stock condition in the customer's terms. Mirrors `ProductCardAvailability`. */
export type Availability = 'inStock' | 'lowStock' | 'outOfStock' | 'madeToOrder';

/**
 * A gallery image.
 *
 * `width` and `height` are required, not optional. They are what let
 * `next/image` reserve the box before the bytes arrive, which is §29.1's CLS
 * budget — and an optional dimension is one a caller omits on the one product
 * whose photography arrived late.
 */
export interface ProductImage {
  readonly src: string;
  /** §33.2 — describes the product, not the file. Never "product image 3". */
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  /**
   * §7.1's shot vocabulary, verbatim from `@tmm/catalogue`.
   *
   * Not a storefront-local set of names. The publish gate enforces that the five
   * mandatory shots exist before a product can go live, and it does so against
   * these exact values — a presentation layer that renamed them would have to
   * translate at the boundary, and a translation table is a place for a shot to
   * go missing.
   */
  readonly kind: ShotType;
}

export interface VariantChoice {
  readonly value: string;
  readonly label: string;
  /** A CSS colour from product data, for swatch groups. Absent on pill groups. */
  readonly colour?: string;
  readonly available: boolean;
  /** §5.4 — "unavailable combinations disabled with a reason". */
  readonly unavailableReason?: string;
}

export interface VariantGroup {
  readonly id: string;
  /** "Scent", "Size", "Jar" — §12.1's per-category axes. */
  readonly label: string;
  readonly presentation: 'swatch' | 'pill';
  readonly options: readonly VariantChoice[];
  readonly defaultValue: string;
}

/**
 * One buyable variant, by id (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE GROUPS ARE NOT ENOUGH
 *
 * `VariantGroup` is what the Variants zone *renders* — an axis and its values.
 * It is deliberately lossy: it collapses a flat variant list into option groups
 * and throws the variant ids away, because §12.1's zone has no use for them.
 *
 * The cart does. Medusa's `POST /store/carts/:id/line-items` takes a
 * `variant_id`, so something has to turn "Size: 200 g, Jar: Amber glass" back
 * into the one row that combination names. Doing it on the server at add time
 * would mean re-fetching the product on every add; doing it in the client
 * against this list is one array scan of data already in the RSC payload.
 *
 * `optionValues` is keyed by `VariantGroup.id`, not by the option's display
 * title, so a lookup is a direct comparison against `useProductSelection()`'s
 * `values`. Both sides derive that key through `optionGroupId()` in
 * `from-store-api.ts` — one rule, one place, or the match silently never hits.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface ProductVariantRef {
  /** Medusa's variant id. The only thing the cart actually needs. */
  readonly id: string;
  /** "200 g / Amber glass". For the cart line and the toast, never for matching. */
  readonly title: string;
  readonly sku?: string;
  /** `VariantGroup.id` → chosen value. Empty for a product with no options. */
  readonly optionValues: Readonly<Record<string, string>>;
  /** This variant's own price in paise — a 350 g jar is not the headline price. */
  readonly amountMinor: number;
  readonly available: boolean;
  /** §5.4 — "unavailable combinations disabled with a reason". */
  readonly unavailableReason?: string;
}

/** A tappable tag leading to the matching automatic collection (§11.2, §21.2). */
export interface TagLink {
  readonly label: string;
  readonly href: string;
}

/** The compact shape the merchandising rails render. */
export interface ProductSummary {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
  readonly amountMinor: number;
  readonly compareAtMinor?: number;
  readonly image?: ProductImage;
  readonly lifestyleImage?: ProductImage;
  readonly variantHint?: string;
  readonly availability: Availability;
}

export interface ReviewSummary {
  /** Mean, unrounded. `Rating` does the §5.4 rounding so it is done once. */
  readonly average: number;
  readonly count: number;
  /** Counts per star, index 0 = one star. Drives `RatingDistribution`. */
  readonly distribution: readonly [number, number, number, number, number];
}

export interface Review {
  readonly id: string;
  readonly author: string;
  readonly rating: number;
  readonly title: string;
  readonly body: string;
  /** ISO date. Rendered through a fixed locale so server and client agree. */
  readonly postedAt: string;
  /** §12.1 — "verified-purchase marker". */
  readonly verifiedPurchase: boolean;
  /** §12.1 — "photo reviews first". */
  readonly photos: readonly ProductImage[];
  /** Which variant was bought, for §12.1's "filter by variant". */
  readonly variantLabel?: string;
}

/**
 * §12.1's "Scent detail" zone. Named for the specification it is rather than for
 * candles alone — a teddy's fill and a t-shirt's fabric land in the same zone,
 * and `notes`/`intensity`/`burnTime` are simply absent for them.
 */
export interface Specifications {
  readonly notes?: {
    readonly top: readonly string[];
    readonly heart: readonly string[];
    readonly base: readonly string[];
  };
  /** 1–5. §12.1's "fragrance intensity indicator". */
  readonly intensity?: 1 | 2 | 3 | 4 | 5;
  readonly burnTimeHours?: number;
  readonly wax?: string;
  readonly wick?: string;
  readonly dimensions?: string;
  readonly weightGrams?: number;
  /** Anything category-specific that has no dedicated field. */
  readonly extra?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
}

/**
 * §12.1's "Why it costs what it costs".
 *
 * Structured rather than a prose blob because the zone's whole job is to make
 * three specific claims — materials, batch size, hours of burn — and a free-text
 * field becomes a paragraph that makes none of them.
 */
export interface ValueJustification {
  readonly materials: string;
  readonly batchSize: string;
  readonly hoursOfUse: string;
  /** One short closing sentence. §6.3's copy formula, not a marketing essay. */
  readonly summary: string;
}

export interface CareAndSafety {
  readonly firstUse: readonly string[];
  readonly ongoing: readonly string[];
  /** §30.4 — legally useful, and the reason this zone is Phase 1. */
  readonly warnings: readonly string[];
}

export interface PersonalisationOffer {
  /** The studio entry point (§14). Code-split — never in the PDP bundle (E4.9). */
  readonly href: string;
  /**
   * §12.1 — "a price delta shown before the customer commits".
   *
   * Optional, and absent is NOT zero. E4.6 prices personalisation server-side
   * and nothing carries the figure yet; mapping the gap to `0` renders "Adds
   * ₹0", which is a promise of free personalisation — a manufactured claim of
   * exactly the kind §6.1 forbids, and one the customer discovers is false in
   * the studio. When it is unknown the zone says nothing about price rather
   * than something wrong.
   */
  readonly priceDeltaMinor?: number;
  /** Feeds the delivery estimate; personalised lines are always made to order. */
  readonly leadTimeDays?: number;
  /** "Add a name, up to 12 characters" — what the customer actually gets. */
  readonly summary: string;
}

export interface ProductView {
  readonly slug: string;
  readonly name: string;
  readonly currency: Currency;
  /** Breadcrumb ancestry, nearest last. Drives BreadcrumbList too (§25.2). */
  readonly breadcrumbs: readonly TagLink[];

  readonly gallery: readonly ProductImage[];
  /** §12.1 — "video clip". Optional; most products will not have one. */
  readonly videoSrc?: string;

  readonly amountMinor: number;
  readonly compareAtMinor?: number;
  readonly availability: Availability;
  /** Drives the stepper's ceiling. Absent when made to order. */
  readonly stockRemaining?: number;

  readonly reviewSummary: ReviewSummary;
  readonly reviews: readonly Review[];

  readonly variantGroups: readonly VariantGroup[];
  /**
   * Every buyable combination, flat.
   *
   * Required rather than optional, and that is the point: a product whose
   * variants were left off would render a complete PDP with an Add to cart
   * button that can never resolve an id. An optional field makes that a runtime
   * surprise on one product; a required one makes it a type error in the mapper.
   */
  readonly variants: readonly ProductVariantRef[];
  readonly personalisation?: PersonalisationOffer;

  /**
   * §21.2's four dimensions, as tappable links (§11.2).
   *
   * ───────────────────────────────────────────────────────────────────────────
   * THESE ARE §21.2's DIMENSIONS, NOT §12.1's SENTENCE
   *
   * §12.1's zone row is titled "Mood and room tags" and its body says
   * "plus the rooms and seasons it suits". §21.2's table — the tagging layer
   * itself, and the thing the admin actually maintains — defines four
   * dimensions, and neither *room* nor *season* is among them:
   *
   *     Occasion · Recipient · Mood / scent character · Attribute
   *
   * `@tmm/catalogue`'s `TAG_VOCABULARY` implements exactly those four as a
   * closed vocabulary, deliberately: "adding a value here is a merchandising
   * decision — it creates a facet, a potential landing page and an email
   * segment". A storefront that rendered a `room` group would be rendering a
   * dimension no product can carry, and adding one to satisfy a zone title
   * would create facets and landing pages nobody decided to create.
   *
   * So the model follows §21.2, and the divergence is recorded rather than
   * papered over. Whether §12.1's rooms and seasons should become real
   * dimensions is a merchandising call for the owner — raised in
   * `docs/OPEN_QUESTIONS.md`.
   * ───────────────────────────────────────────────────────────────────────────
   */
  readonly tags: Readonly<Record<TagDimension, readonly TagLink[]>>;

  readonly specifications: Specifications;
  /**
   * Optional, because nothing models them yet.
   *
   * §12.1 requires both zones and the copy is written per product, but no
   * catalogue field carries it — the store payload has a description and
   * nothing else. Optional here means the zone renders when the data exists and
   * removes itself when it does not, which is honest; a required field would
   * force every caller to invent placeholder copy, and placeholder copy on the
   * zone whose whole job is justifying a premium is worse than an absent zone.
   */
  readonly value?: ValueJustification;
  readonly care?: CareAndSafety;

  /** §12.1 — "a merchandising slot, not a random grid". Curated, order matters. */
  readonly pairsWith: readonly ProductSummary[];
  /** §12.1 — "same scent family or same occasion — not random". */
  readonly related: readonly ProductSummary[];

  readonly description: string;
  /** Optional for the same reason as `value` and `care` — nothing models them. */
  readonly shippingAndReturns?: string;
  readonly personalisationPolicy?: string;
  readonly materials?: string;

  /** For the Product+Offer structured data (§25.2). */
  readonly sku: string;
  readonly brand: string;
}
