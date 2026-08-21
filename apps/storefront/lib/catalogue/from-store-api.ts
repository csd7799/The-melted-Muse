import { SHOT_TYPES, TAG_DIMENSIONS, type ShotType, type TagDimension } from '@tmm/catalogue';

import type {
  Availability,
  ProductImage,
  ProductVariantRef,
  ProductView,
  TagLink,
  VariantChoice,
  VariantGroup,
} from './product-view.ts';

/**
 * `GET /store/product-page/:handle` → `ProductView`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A PURE FUNCTION IN ITS OWN FILE
 *
 * Everything hard about consuming that endpoint is in here, and none of it needs
 * a network: variants arrive as a flat list and the PDP needs option *groups*;
 * prices are per variant and the title block shows one; §7.1's shots arrive
 * unordered and §12.1 wants the lifestyle shot first. Each of those is a real
 * decision with a wrong answer, and each is testable in microseconds if the
 * mapping is separated from the fetch.
 *
 * `get-product.ts` does the fetch and calls this. `from-store-api.test.ts` calls
 * this and never touches the network.
 *
 * WHAT THE PAYLOAD DOES NOT CARRY, AND WHY THAT IS VISIBLE HERE
 *
 * Five of §12.1's zones have no data behind them yet — reviews, "why it costs
 * what it costs", care and safety, pairs-well-with, related products. They are
 * mapped to empty values, and their zones remove themselves rather than render
 * a frame around nothing. The alternative — inventing placeholder copy — makes
 * the page look finished and the gap invisible, which is the one outcome worth
 * avoiding on a page whose job is justifying a premium.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/api/store/product-page/[handle]/route.ts — the producer
 * @see §12.1 zone list · §21.2 tagging · §7.1 shots
 */

/* ── The wire format, transcribed from the route that produces it ─────────── */

export interface StoreVariant {
  readonly id: string;
  readonly title: string;
  readonly sku: string | null;
  readonly price_minor: number;
  readonly compare_at_minor: number | null;
  readonly available: boolean;
  readonly unavailable_reason: string | null;
  /** Option title → value, e.g. `{ Size: '200 g', Jar: 'Amber glass' }`. */
  readonly options: Readonly<Record<string, string>>;
}

export interface StoreShot {
  readonly shot_type: string;
  readonly url: string;
  readonly alt_text: string;
  readonly width_px: number;
  readonly height_px: number;
}

export interface StoreTag {
  readonly dimension: string;
  readonly value: string;
  readonly label: string;
}

export interface StoreProductPage {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly variants: readonly StoreVariant[];
  readonly shots: readonly StoreShot[];
  readonly tags: readonly StoreTag[];
  readonly personalisable: boolean;
  readonly bundle: {
    readonly kind: string;
    readonly in_stock: boolean;
    readonly max_purchasable: number;
    readonly lead_time_days: number;
  } | null;
  readonly lead_time_days: number;
  readonly category: { readonly name: string; readonly handle: string } | null;
  readonly seo: { readonly title: string | null; readonly description: string | null };
}

/* ── Shots ────────────────────────────────────────────────────────────────── */

const KNOWN_SHOT_TYPES: readonly string[] = Object.values(SHOT_TYPES);

function isShotType(value: string): value is ShotType {
  return KNOWN_SHOT_TYPES.includes(value);
}

/**
 * §12.1's "lifestyle first", then the rest in §7.1's own order.
 *
 * A shot whose type is unrecognised keeps its place at the end rather than being
 * dropped: an unknown type means the vocabulary grew and this file has not
 * caught up, and silently hiding a photograph the merchandiser uploaded is a
 * worse failure than showing it last.
 */
const SHOT_ORDER: readonly ShotType[] = [
  SHOT_TYPES.HERO_LIFESTYLE,
  SHOT_TYPES.PACKAGING_GIFT,
  SHOT_TYPES.CLEAN_PRODUCT,
  SHOT_TYPES.TEXTURE_CLOSEUP,
  SHOT_TYPES.SCALE_REFERENCE,
  SHOT_TYPES.BRAND_EDIT,
];

function shotRank(shotType: string): number {
  const index = isShotType(shotType) ? SHOT_ORDER.indexOf(shotType) : -1;
  return index === -1 ? SHOT_ORDER.length : index;
}

function toImage(shot: StoreShot): ProductImage {
  return {
    src: shot.url,
    alt: shot.alt_text,
    width: shot.width_px,
    height: shot.height_px,
    // Falls back to the clean product shot rather than to the hero: an unknown
    // type must not be able to promote itself to the LCP slot.
    kind: isShotType(shot.shot_type) ? shot.shot_type : SHOT_TYPES.CLEAN_PRODUCT,
  };
}

/* ── Variants → option groups ─────────────────────────────────────────────── */

/**
 * Turn a flat variant list into the option groups §12.1's Variants zone renders.
 *
 * Two rules decide the result and both are load-bearing:
 *
 *   1. **Group and value order is first-seen**, not alphabetical. The catalogue
 *      orders variants deliberately — small before large — and sorting would
 *      replace a merchandising decision with a lexical accident that puts
 *      "200 g" after "1 kg".
 *
 *   2. **A value is available if ANY variant carrying it is.** Availability is a
 *      property of a whole variant, not of one option, so "Amber glass" is
 *      selectable while any amber variant can be bought. Requiring every such
 *      variant to be available would grey out a jar because one *size* of it
 *      sold out, which is both wrong and the thing §12.1's "unavailable
 *      combinations disabled with a reason" is trying to prevent.
 */
/**
 * An option title's stable key: `"Jar type"` → `"jar-type"`.
 *
 * Exported, and called from exactly two places — `toVariantGroups` below and
 * `toVariantRefs` beneath it. That is the whole reason it is a function: the
 * groups the customer clicks and the variants the cart resolves are keyed by
 * this string, and two copies of the expression that drift by one character
 * produce a page where every selection is valid and no variant ever matches.
 */
export function optionGroupId(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/gu, '-');
}

export function toVariantGroups(variants: readonly StoreVariant[]): readonly VariantGroup[] {
  const order: string[] = [];
  const byTitle = new Map<string, Map<string, VariantChoice>>();

  for (const variant of variants) {
    for (const [title, value] of Object.entries(variant.options)) {
      if (!byTitle.has(title)) {
        byTitle.set(title, new Map());
        order.push(title);
      }
      const values = byTitle.get(title)!;
      const existing = values.get(value);

      if (existing === undefined) {
        values.set(value, {
          value,
          label: value,
          available: variant.available,
          ...(variant.available || variant.unavailable_reason === null
            ? {}
            : { unavailableReason: variant.unavailable_reason }),
        });
        continue;
      }

      // Already seen: one available variant is enough to make the value so.
      if (!existing.available && variant.available) {
        values.set(value, { value, label: value, available: true });
      }
    }
  }

  return order
    .map((title) => {
      const options = [...(byTitle.get(title)?.values() ?? [])];
      const firstAvailable = options.find((option) => option.available);
      return {
        id: optionGroupId(title),
        label: title,
        // Always pills. The payload carries no colour for a value, and a swatch
        // without one is a grey square — §5.5's "never signal with colour alone"
        // cuts both ways, and a labelled pill is the honest presentation until
        // the catalogue models a swatch colour.
        presentation: 'pill' as const,
        options,
        defaultValue: (firstAvailable ?? options[0])?.value ?? '',
      };
    })
    .filter((group) => group.options.length > 0);
}

/**
 * The same variants, flat and keyed for the cart (roadmap E7).
 *
 * Not derived from `toVariantGroups`' output — derived from the same payload,
 * independently. The groups are a lossy projection of the variant list, and
 * reconstructing a variant id from a projection that deliberately discarded it
 * is how a cart ends up adding the wrong jar.
 *
 * Order is the payload's order, which is the merchandiser's, for the same reason
 * `toVariantGroups` refuses to sort.
 */
export function toVariantRefs(
  variants: readonly StoreVariant[],
): readonly ProductVariantRef[] {
  return variants.map((variant) => ({
    id: variant.id,
    title: variant.title,
    ...(variant.sku === null ? {} : { sku: variant.sku }),
    optionValues: Object.fromEntries(
      Object.entries(variant.options).map(([title, value]) => [optionGroupId(title), value]),
    ),
    amountMinor: variant.price_minor,
    available: variant.available,
    ...(variant.available || variant.unavailable_reason === null
      ? {}
      : { unavailableReason: variant.unavailable_reason }),
  }));
}

/* ── Price and availability ───────────────────────────────────────────────── */

/**
 * The variant the title block prices.
 *
 * The first *available* one, falling back to the first. §12.1 shows one price on
 * a page that may have six variants, and showing a price the customer cannot buy
 * — because that variant is out of stock — is the version of this that generates
 * support email.
 */
export function headlineVariant(
  variants: readonly StoreVariant[],
): StoreVariant | undefined {
  return variants.find((variant) => variant.available) ?? variants[0];
}

/**
 * Stock condition, in the customer's terms.
 *
 * `madeToOrder` is decided by the personalisation flag rather than by stock,
 * because §21.3's personalised lines are always made to order and §21.4 tracks
 * them by production capacity rather than by units — so their unit stock, even
 * at zero, says nothing about whether they can be bought.
 */
export function toAvailability(payload: StoreProductPage): Availability {
  if (payload.bundle !== null) {
    // §21.3 — a bundle is purchasable only while every component is.
    return payload.bundle.in_stock ? 'inStock' : 'outOfStock';
  }
  if (payload.personalisable) {
    return 'madeToOrder';
  }
  return payload.variants.some((variant) => variant.available) ? 'inStock' : 'outOfStock';
}

/* ── Tags ─────────────────────────────────────────────────────────────────── */

const DIMENSIONS: readonly TagDimension[] = Object.values(TAG_DIMENSIONS);

/**
 * §11.2's collection route for a tag.
 *
 * Occasion tags go to `/gifts/{value}` because §9.3 gives occasions their own
 * gift path and they are the highest-intent facet in a gifting store. Everything
 * else goes to `/collections/{value}`.
 */
function tagHref(dimension: TagDimension, value: string): string {
  return dimension === TAG_DIMENSIONS.OCCASION
    ? `/gifts/${value}`
    : `/collections/${value}`;
}

export function toTags(
  tags: readonly StoreTag[],
): Readonly<Record<TagDimension, readonly TagLink[]>> {
  const grouped = Object.fromEntries(
    DIMENSIONS.map((dimension) => [dimension, [] as TagLink[]]),
  ) as Record<TagDimension, TagLink[]>;

  for (const tag of tags) {
    const dimension = DIMENSIONS.find((known) => known === tag.dimension);
    // An unrecognised dimension is dropped rather than rendered in a group of
    // its own. §21.2's vocabulary is closed and validated server-side, so this
    // is unreachable with correct data — and inventing a UI group for bad data
    // would put an unreviewed facet on the page.
    if (dimension === undefined) continue;
    grouped[dimension].push({ label: tag.label, href: tagHref(dimension, tag.value) });
  }

  return grouped;
}

/* ── The mapping ──────────────────────────────────────────────────────────── */

export function toProductView(payload: StoreProductPage): ProductView {
  const headline = headlineVariant(payload.variants);
  const gallery = [...payload.shots]
    .sort((a, b) => shotRank(a.shot_type) - shotRank(b.shot_type))
    .map(toImage);

  const compareAt = headline?.compare_at_minor ?? null;
  const amountMinor = headline?.price_minor ?? 0;

  return {
    slug: payload.handle,
    name: payload.title,
    currency: 'INR',
    sku: headline?.sku ?? payload.id,
    brand: 'The Melted Muse',

    breadcrumbs:
      payload.category === null
        ? []
        : [{ label: payload.category.name, href: `/${payload.category.handle}` }],

    gallery,
    amountMinor,
    /*
     * Only a genuine saving. An `original_amount` equal to the calculated one is
     * how Medusa reports "no promotion applied", and rendering it as a
     * strikethrough would manufacture a discount §6.1 forbids.
     */
    ...(compareAt !== null && compareAt > amountMinor ? { compareAtMinor: compareAt } : {}),

    availability: toAvailability(payload),
    ...(payload.bundle === null
      ? {}
      : { stockRemaining: payload.bundle.max_purchasable }),

    // Nothing models reviews yet (§12.1's zone lands with E10). Zero is the
    // truthful answer and `Reviews` renders "no reviews yet" from it, rather
    // than five empty stars that read as a one-star product.
    reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
    reviews: [],

    variantGroups: toVariantGroups(payload.variants),
    variants: toVariantRefs(payload.variants),

    ...(payload.personalisable
      ? {
          personalisation: {
            href: `/personalise/${payload.handle}`,
            /*
             * `priceDeltaMinor` is deliberately ABSENT, not zero. E4.6 prices
             * personalisation server-side and nothing carries the figure yet, and
             * zero renders as "Adds ₹0" — a promise of free personalisation the
             * studio then contradicts (§6.1).
             *
             * `leadTimeDays` is included only when the catalogue actually states
             * one. The seed leaves `lead_time_days` at 0 when the metadata is
             * absent, and "adds 0 working days" on a made-to-order item is the
             * same false promise about time instead of money.
             */
            ...(payload.lead_time_days > 0
              ? { leadTimeDays: payload.lead_time_days }
              : {}),
            summary:
              payload.subtitle ??
              'Add a name or a short message. You approve a proof before we make anything.',
          },
        }
      : {}),

    tags: toTags(payload.tags),

    // §12.1's "scent detail" has no catalogue fields yet; an empty object makes
    // the zone remove itself rather than render an empty definition list.
    specifications: {},

    // No merchandising rules yet (§17.2 owns them). Empty rails render nothing.
    pairsWith: [],
    related: [],

    description: payload.description ?? '',
  };
}
