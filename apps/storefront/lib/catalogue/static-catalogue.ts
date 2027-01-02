/**
 * The real catalogue, served without a commerce backend.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS, AND WHY IT IS NOT THE §12 FIXTURE
 *
 * `get-product.ts` carries a fixture — `AMBER_OUD` behind `TMM_PDP_FIXTURE=1` —
 * and says plainly that it must never be set in a deployed environment. That
 * rule is right and this file does not weaken it. The fixture is *invented*: an
 * invented price, an invented stock level, invented reviews. Serving it from a
 * real domain would show a customer a product that does not exist at a price
 * nobody agreed to.
 *
 * This is the opposite. Every name, price and description below is the shop's
 * own, transcribed from the sixteen catalogue cards in `Product Image/`, and
 * every photograph is cropped from those same cards. Nothing here is invented,
 * and the fields that *would* have to be invented are left empty rather than
 * filled: no reviews, no ratings, no stock counts, no compare-at price implying
 * a discount that was never offered.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT IS HONESTLY NOT
 *
 * It is a **catalogue, not a shop**. Medusa owns carts, stock, tax and payment;
 * none of that is deployed, so none of it is simulated here. `availability` is
 * `madeToOrder` for every entry because that is what a hand-poured small batch
 * genuinely is — it is not a claim that a specific number of units sits on a
 * shelf, which is the claim `inStock` with a `stockRemaining` would be making.
 *
 * Reach for this only through `TMM_STATIC_CATALOGUE=1`. Like the fixture flag it
 * is opt-in, and deliberately NOT a fallback for a failed fetch: a backend that
 * is down must still 500 rather than quietly downgrade to prices that no longer
 * flow from the system that owns them.
 *
 * **Delete this file the day the backend is live.** It is scaffolding with a
 * shelf life, and the failure mode of leaving it in place is that the site keeps
 * serving a price the catalogue has since moved on from.
 *
 * @see apps/storefront/lib/catalogue/get-product.ts — the §12 design fixture
 * @see scripts/crop-product-images.mjs — how the photographs were produced
 * @see docs/adr/0003-hosting-platform.md — where the backend is going
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { ListingView } from './listing-view.ts';
import type { ProductSummary, ProductView } from './product-view.ts';

/** Paise per rupee. Prices below are written in rupees, as the cards state them. */
const RUPEE = 100;

/** Every product is 4:5, because that is what `crop-product-images.mjs` emits. */
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 1500;

/**
 * One catalogue entry, in the smallest shape that says something true.
 *
 * Compact on purpose: a `ProductView` has around twenty fields and most of them
 * describe things this shop has not recorded yet. Writing sixteen full views by
 * hand would mean sixteen opportunities to invent a burn time. `toProductView`
 * expands these into the full shape and leaves the rest empty.
 */
type CatalogueEntry = {
  readonly slug: string;
  readonly name: string;
  /** Rupees, exactly as printed on the card. Converted to paise on the way out. */
  readonly priceRupees: number;
  readonly description: string;
  /** Alt text for the single photograph. Describes the object, not the marketing card. */
  readonly alt: string;
  /** Stated only where the card states it. Absent is not "unknown wax" — it is unrecorded. */
  readonly wax?: string;
};

/**
 * Sixteen products, cheapest first.
 *
 * The seventeenth card (`post 1.jpg`) is the cover — the brand statement, not a
 * product — and is deliberately absent.
 */
export const CATALOGUE_ENTRIES: readonly CatalogueEntry[] = [
  {
    slug: 'motichoor-candle',
    name: 'Motichoor Candle',
    priceRupees: 49,
    description:
      'Novelty candles made to look like motichoor laddoos — round, bright orange and textured like the real sweet, finished with silver varak. Each carries a wick at the top, so they are decorative and functional both. Made for festive decor, particularly Diwali and religious celebrations.',
    alt: 'Bright orange candles textured like motichoor laddoos, each flecked with silver varak, arranged on cream cloth beside a peacock feather.',
  },
  {
    slug: 'modak-candle',
    name: 'Modak Candle',
    priceRupees: 49,
    description:
      'Decorative candles shaped like modak, in a rich yellow with gold leaf detailing. Handmade, and made for festive occasions — a traditional touch for Ganesh Chaturthi and Diwali.',
    alt: 'Yellow modak-shaped candles with gold leaf detailing, arranged on a wooden tray with orange berries.',
  },
  {
    slug: 'scented-wax-sachets',
    name: 'Scented Wax Sachets',
    priceRupees: 79,
    description:
      'Scented wax sachets — not candles. Decorative, fragrant pieces made from soy wax and used for aromatherapy and home fragrance. Handmade, and meant to freshen drawers, closets and small spaces: a natural alternative to an air freshener, offering fragrance and visual charm both.',
    alt: 'Two pale oval wax sachets, each set with a deep pink daisy and hung from a ribbon, resting on a wooden board.',
    wax: 'Soy wax',
  },
  {
    slug: 'cubid-bubble-candle',
    name: 'Cubid Bubble Candle',
    priceRupees: 99,
    description:
      'Bubble cube candles, built from stacked spherical shapes forming a cube. Each carries a soft gradient — white at the top blending into pink, purple or blue. Popular in minimal and pastel-themed interiors, and equally at home as a gift or a mood piece for a cosy space.',
    alt: 'Three bubble cube candles in white blending into pink, deep pink and blue, on a pale cloth beside sprigs of purple flowers.',
  },
  {
    slug: 'teddy-bear-candle',
    name: 'Teddy Bear Candle',
    priceRupees: 119,
    description:
      'A blue teddy bear candle crafted to look as though it is made of tiny roses, holding a heart — love and warmth both. Made from eco-friendly wax, and suited to birthdays, anniversaries and Valentine’s Day, as a gift or as a decorative piece.',
    alt: 'A pale blue teddy bear candle textured like tiny roses, holding a heart, standing on a wooden slice.',
  },
  {
    slug: 'heart-bubble-candle',
    name: 'Heart Bubble Candle',
    priceRupees: 119,
    description:
      'A stacked heart bubble candle, built from layers of small hearts in a gradient running from deep pink at the base to white at the top. Aesthetic and modern — for Valentine’s Day, anniversaries, or simply a room that wants softening.',
    alt: 'A stacked heart bubble candle graduating from deep pink at the base to white at the top, held in an open hand beside a pink ribbon.',
    wax: 'Soy wax',
  },
  {
    slug: 'flower-embedded-candle-pair',
    name: 'Pair of Flower Embedded Candles',
    priceRupees: 159,
    description:
      'Flower-embedded candles in colourful ribbed round containers. Each holds a crafted 3D daisy at the centre, soft and elegant, with pastel and vibrant container colours. Sold as a pair. For gifting, home decor, or a relaxation setup.',
    alt: 'Four ribbed round candle containers in yellow, pink and coral, each holding a lit white daisy, on grey-blue cloth with lilies.',
  },
  {
    slug: 'blind-lady-sculptured-candle',
    name: 'Blind Lady Sculptured Candle',
    priceRupees: 199,
    description:
      'An artistic bust-style candle, shaped as the head and upper torso of a woman in soft lavender-grey, with flowers forming a blindfold across the eyes. The wick sits at the crown. Suited to minimalist and boho shelves.',
    alt: 'A lavender-grey bust candle of a woman with sculpted flowers forming a blindfold, on a wooden surface before macramé.',
    wax: '100% soy wax',
  },
  {
    slug: 'daisy-and-pearl-scented-candle',
    name: 'Daisy and Pearl Scented Candle',
    priceRupees: 199,
    description:
      'A handcrafted candle set with delicate daisy embeds and pearl-like accents across the surface, infused with fragrance. Customisable — the scent, the container and the decorative elements can each be chosen.',
    alt: 'A wide glass candle topped with white daisy embeds and pearl accents, held in an open hand.',
    wax: 'Soy wax or beeswax',
  },
  {
    slug: 'heart-jar-candle',
    name: 'Heart Jar Candle',
    priceRupees: 199,
    description:
      'Small heart-shaped wax pieces arranged inside a clear glass jar, in soft pink or blue. Romantic and cosy, and equally at home as a gift or a decor piece — for Valentine’s Day, anniversaries, or simply to brighten a room.',
    alt: 'A clear glass jar filled with small pink wax hearts and lit at the centre, beside a second jar filled with blue hearts.',
  },
  {
    slug: 'wish-candle-pair',
    name: 'Pair of 2 Wish Candles',
    priceRupees: 249,
    description:
      'Container candles in clear glass jars, each with a minimal white soy wax body over gel wax at the base. Metallic foil is embedded at the bottom — silver in one, gold in the other. Sold as a pair. For modern, minimalist rooms.',
    alt: 'Two clear glass candles with white wax bodies, one over silver foil and one over gold foil at the base.',
    wax: 'Soy wax over gel wax',
  },
  {
    slug: 'lotus-pond-jar-candle',
    name: 'Lotus Pond Jar Candle',
    priceRupees: 249,
    description:
      'A decorative candle in a glass container holding a detailed pink and green lotus. Artistic and functional both — for gifts, for home decor, or for an occasion that deserves something made by hand.',
    alt: 'A glass jar candle holding a sculpted pink and green lotus flower, held in two hands.',
    wax: '100% soy wax',
  },
  {
    slug: 'tulip-jar-candle',
    name: 'Tulip Jar Candle',
    priceRupees: 279,
    description:
      'A decorative candle in a glass jar with a pastel green base and pink flower-shaped wax on top, resembling tulips. Functional and ornamental — for gifts, decor and special occasions.',
    alt: 'Glass jar candles with pastel green wax bases topped with pink tulip-shaped wax flowers.',
  },
  {
    slug: 'heart-shaped-jar-candle',
    name: 'Heart Shaped Jar Candle',
    priceRupees: 289,
    description:
      'A heart-shaped candle set inside a clear heart-shaped container with a bow-detailed lid. The candle is white, with a sculpted red wax rose forming the top layer around the wick. For Valentine’s Day, anniversaries, or as a keepsake.',
    alt: 'A white heart-shaped candle topped with a sculpted red wax rose, in a clear heart-shaped glass container with its lid set beside it.',
    wax: '100% soy wax',
  },
  {
    slug: 'customised-heart-candle',
    name: 'Customised Heart Candle',
    priceRupees: 299,
    description:
      'A customised heart-shaped candle set in a wooden holder, decorated with red and pink roses, pearls, glitter and alphabet beads. Handcrafted, and customisable to your choice of wording: tell us what it should say when you send us your order. For anniversaries, Valentine’s Day, or any occasion that wants a name on it.',
    alt: 'A heart-shaped candle in a wooden holder, set with red and pink wax roses, pearls and alphabet beads spelling “MY LOVE”.',
  },
  {
    slug: 'heart-filled-glass-candle-pair',
    name: 'Pair of Heart Filled Glass Candles',
    priceRupees: 399,
    description:
      'Layered gel and soy wax candles in clear glass containers. The lower layer is transparent red gel set with small hearts and cubes; the top is smooth, creamy white soy wax holding the wick. Sold as a pair. For Valentine’s Day, anniversaries, or as a handmade gift.',
    alt: 'Two clear glass candles, each with a layer of red gel wax set with small hearts below smooth white wax.',
    wax: 'Gel wax and soy wax',
  },
];

/** `TMM-` plus the slug, uppercased. Stable, derivable, and unique because slugs are. */
function skuFor(slug: string): string {
  return `TMM-${slug.toUpperCase().replaceAll('-', '_')}`;
}

function imageFor(entry: CatalogueEntry) {
  return {
    src: `/products/${entry.slug}.jpg`,
    alt: entry.alt,
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGHT,
    /*
     * `clean_product` rather than `hero_lifestyle`: these are the product against
     * a styled surface, which is what the §7.1 vocabulary calls a packshot. It is
     * also the only shot type there is — one photograph per product, because one
     * is what the catalogue cards carried.
     */
    kind: 'clean_product' as const,
  };
}

/**
 * A listing tile.
 *
 * No `compareAtMinor`: a struck-through price the shop never charged is an
 * invented discount, and it is the single most tempting field to fill in here.
 */
export function toProductSummary(entry: CatalogueEntry): ProductSummary {
  return {
    slug: entry.slug,
    name: entry.name,
    href: `/products/${entry.slug}`,
    amountMinor: entry.priceRupees * RUPEE,
    image: imageFor(entry),
    availability: 'madeToOrder',
  };
}

const ADDITIONAL_GALLERY: Record<string, ReadonlyArray<{
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly kind: 'hero_lifestyle' | 'texture_closeup' | 'scale_reference' | 'packaging_gift' | 'brand_edit';
}>> = {
  'motichoor-candle': [
    {
      src: '/products/motichoor-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Motichoor candles arranged on a brass platter with marigold flowers and warm festive lighting.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/motichoor-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the bumpy laddoo texture and silver leaf details on the candle wax.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/motichoor-candle-platter.jpg',
      alt: 'Platter Angle Shot: High-angle view of two bright orange motichoor laddoo candles flecked with silver varak on an oval white marble platter with red rose petals and green leaves.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'modak-candle': [
    {
      src: '/products/modak-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Six fluted golden-yellow modak candles with torn gold leaf flecks on a hammered brass thali with marigold flowers and warm festive candlelight.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/modak-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the modak candle gold leaf details and wax texture.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/modak-candle-platter.jpg',
      alt: 'Platter Angle Shot: High-angle view of four fluted golden-yellow modak candles with gold leaf flecks on a white ceramic plate with orange berries.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'scented-wax-sachets': [
    {
      src: '/products/scented-wax-sachets-lifestyle.jpg',
      alt: 'Lifestyle Shot: Two pale oval scented wax sachets with embedded deep pink daisies, one hanging from a ribbon on a wooden hanger and one resting on folded linen inside a modern wardrobe.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/scented-wax-sachets-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the sculpted deep pink half-daisy with yellow centre embedded in the creamy off-white soy wax sachet.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/scented-wax-sachets-platter.jpg',
      alt: 'Platter Angle Shot: Flatlay of two creamy oval wax sachets with sculpted pink daisies and satin ribbons on a wooden tray beside pink carnations.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'cubid-bubble-candle': [
    {
      src: '/products/cubid-bubble-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Three bubble cube candles with soft color gradients on a travertine stone riser.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/cubid-bubble-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the gradient bubble cube candle showing matte wax texture.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/cubid-bubble-candle-platter.jpg',
      alt: 'Platter Angle Shot: Pair of bubble cube candles on a wavy ceramic tray with purple flowers.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'teddy-bear-candle': [
    {
      src: '/products/teddy-bear-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Pale blue rose-textured teddy bear candle holding a smooth heart on a wood slice beside linen-bound books on a bedside table.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/teddy-bear-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view showing the tiny sculpted 3D rosebuds and smooth matte blue heart on the pale blue wax bear.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/teddy-bear-candle-platter.jpg',
      alt: 'Platter Angle Shot: The pale blue rose-textured teddy bear candle holding a smooth heart on a natural wood slice platter with white rose petals.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'heart-bubble-candle': [
    {
      src: '/products/heart-bubble-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Stacked heart bubble candle graduating from deep rose pink at the base to cream-white at the top on a wooden bedside table.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/heart-bubble-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the layered 3D heart shapes and smooth cream-white to deep pink gradient on cream linen.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/heart-bubble-candle-platter.jpg',
      alt: 'Platter Angle Shot: The three-tier gradient heart bubble candle on a blush-pink ceramic tray with a pink satin ribbon.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'flower-embedded-candle-pair': [
    {
      src: '/products/flower-embedded-candle-pair-lifestyle.jpg',
      alt: 'Lifestyle Shot: Pair of pastel yellow and pink ribbed round candle pots holding lit white 3D daisy wax embeds on a marble bathroom vanity beside folded white towels.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/flower-embedded-candle-pair-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of the sculpted white 3D daisy wax embed with a pink beaded center lit inside a pastel pink ribbed pot.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/flower-embedded-candle-pair-platter.jpg',
      alt: 'Platter Angle Shot: High-angle view of pastel yellow and pink ribbed flower-embedded candles on a ceramic tray over grey-blue linen with white alstroemeria and daisies.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'blind-lady-sculptured-candle': [
    {
      src: '/products/blind-lady-sculptured-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Female bust candle in lavender-grey wax with a sculpted flower blindfold on a warm walnut shelf before macramé.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/blind-lady-sculptured-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the sculpted 3D daisy and blossom flower blindfold on the lavender-grey female bust candle.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/blind-lady-sculptured-candle-platter.jpg',
      alt: 'Platter Angle Shot: The lavender-grey blind lady bust candle on a cream travertine plate with dried pampas grass.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'daisy-and-pearl-scented-candle': [
    {
      src: '/products/daisy-and-pearl-scented-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Glass candle jar filled with wax, daisy embeds, and pearls glowing on a coffee table.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/daisy-and-pearl-scented-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of the top surface showing daisy embeds and shiny pearls.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/daisy-and-pearl-scented-candle-platter.jpg',
      alt: 'Platter Angle Shot: Wide glass candle jar on a gold-rimmed glass tray decorated with loose pearls.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'heart-jar-candle': [
    {
      src: '/products/heart-jar-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Glass jar filled with pink wax hearts burning warmly on a window sill.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/heart-jar-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of individual miniature pink hearts packed in the glass jar.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/heart-jar-candle-platter.jpg',
      alt: 'Platter Angle Shot: Pair of heart jar candles in pink and blue on a white ceramic tray with scattered loose pink and blue wax hearts.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'wish-candle-pair': [
    {
      src: '/products/wish-candle-pair-lifestyle.jpg',
      alt: 'Lifestyle Shot: Pair of clear glass candles with white soy wax and gel wax base on a concrete desk.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/wish-candle-pair-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of metallic gold and silver foil flakes in the bottom gel layer.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/wish-candle-pair-platter.jpg',
      alt: 'Platter Angle Shot: The pair of wish candles on a slate tray with scattered metallic flakes.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'lotus-pond-jar-candle': [
    {
      src: '/products/lotus-pond-jar-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Glass jar candle featuring a sculpted pink lotus flower on a zen meditation table.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/lotus-pond-jar-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the sculpted blush-pink lotus petals, green wax leaves, and pale blue wax base inside the clear glass jar.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/lotus-pond-jar-candle-platter.jpg',
      alt: 'Platter Angle Shot: Lotus pond jar candle on a warm wooden tray decorated with pink lotus petals and green leaves.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'tulip-jar-candle': [
    {
      src: '/products/tulip-jar-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Tulip jar candle with green base and pink wax tulips glowing on a kitchen counter.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/tulip-jar-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro view of the pink wax tulip shapes inside the glass jar.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/tulip-jar-candle-platter.jpg',
      alt: 'Platter Angle Shot: Tulip jar candles on a pastel green tray with scattered petals.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'heart-shaped-jar-candle': [
    {
      src: '/products/heart-shaped-jar-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: White candle inside a fluted heart-shaped glass jar topped with a red wax rose, with its bow-embossed lid beside it on a cozy bed.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/heart-shaped-jar-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of the sculpted red wax rose and heart-shaped container edge.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/heart-shaped-jar-candle-platter.jpg',
      alt: 'Platter Angle Shot: Fluted heart-shaped jar candle on a matte white ceramic platter with its bow-embossed lid and dried baby\'s breath placed next to it.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'customised-heart-candle': [
    {
      src: '/products/customised-heart-candle-lifestyle.jpg',
      alt: 'Lifestyle Shot: Customised heart candle in wooden holder spelling "MY LOVE" on a romantic dinner table.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/customised-heart-candle-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of customised alphabet beads spelling "MY LOVE", glitter flecks, and pearls in the wax.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/customised-heart-candle-platter.jpg',
      alt: 'Platter Angle Shot: Customised heart candle in wooden holder on a plain cream linen cloth.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
  'heart-filled-glass-candle-pair': [
    {
      src: '/products/heart-filled-glass-candle-pair-lifestyle.jpg',
      alt: 'Lifestyle Shot: Pair of glass candles with red gel wax base glowing on a dinner table set for two.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/heart-filled-glass-candle-pair-detail.jpg',
      alt: 'Detail Closeup Shot: Macro closeup of the boundary between the white soy wax and heart-filled gel layers.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/heart-filled-glass-candle-pair-platter.jpg',
      alt: 'Platter Angle Shot: Pair of heart-filled glass candles on a marble tray with red ribbons.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
  ],
};

/**
 * The full product page.
 *
 * The empty fields are the point. `reviews` is empty and `reviewSummary` counts
 * zero because this shop has collected none — a seeded 4.6 average would be a
 * fabricated review, which is both a lie to the customer and, under the
 * consumer-protection rules on fake reviews, a considerably more expensive one
 * than an empty rail. `variantGroups` is empty because each product is sold in
 * one form. `specifications` carries the wax where a card stated it and nothing
 * where none did.
 */
function publicAssetExists(src: string): boolean {
  const rel = src.replace(/^\/+/, '');
  return (
    existsSync(join(process.cwd(), 'public', rel)) ||
    existsSync(join(process.cwd(), 'apps', 'storefront', 'public', rel))
  );
}

export function toProductView(entry: CatalogueEntry): ProductView {
  const others = CATALOGUE_ENTRIES.filter((other) => other.slug !== entry.slug);
  const extraImages = (ADDITIONAL_GALLERY[entry.slug] ?? []).filter((image) =>
    publicAssetExists(image.src),
  );

  return {
    slug: entry.slug,
    name: entry.name,
    headlineVariantId: skuFor(entry.slug),
    currency: 'INR',
    sku: skuFor(entry.slug),
    brand: 'The Muse Studio',
    breadcrumbs: [{ label: 'Shop', href: '/shop' }],

    gallery: [imageFor(entry), ...extraImages],

    amountMinor: entry.priceRupees * RUPEE,
    availability: 'madeToOrder',

    reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
    reviews: [],

    variantGroups: [],

    /*
     * Empty across every dimension. The §21.2 vocabulary drives cross-links into
     * `/gifts/[occasion]` and `/gifts/for/[recipient]`, and those routes resolve
     * through the backend that is not deployed — so a tag written here would
     * render a link that 500s. An untagged product is worse merchandising; a
     * tagged one would be a broken page.
     */
    tags: { occasion: [], recipient: [], mood: [], attribute: [] },

    specifications: entry.wax === undefined ? {} : { wax: entry.wax },

    pairsWith: [],
    /* The four nearest by price, which is the only ordering this data supports. */
    related: [...others]
      .sort(
        (a, b) =>
          Math.abs(a.priceRupees - entry.priceRupees) - Math.abs(b.priceRupees - entry.priceRupees),
      )
      .slice(0, 4)
      .map(toProductSummary),

    description: entry.description,
  };
}

/** Slug to entry, built once. */
const BY_SLUG: ReadonlyMap<string, CatalogueEntry> = new Map(
  CATALOGUE_ENTRIES.map((entry) => [entry.slug, entry]),
);

/**
 * Whether to serve the catalogue from this file rather than from Medusa.
 *
 * Read at call time rather than at module scope: Next inlines a module-scope
 * `process.env` read into the build, which would bake the answer into the
 * artefact and make one build undeployable to two environments.
 */
export function staticCatalogueEnabled(): boolean {
  return process.env['TMM_STATIC_CATALOGUE'] === '1';
}

export function staticProduct(slug: string): ProductView | undefined {
  const entry = BY_SLUG.get(slug);
  return entry === undefined ? undefined : toProductView(entry);
}

export function staticSlugs(): readonly string[] {
  return CATALOGUE_ENTRIES.map((entry) => entry.slug);
}

export function staticSummaries(): readonly ProductSummary[] {
  return CATALOGUE_ENTRIES.map(toProductSummary);
}

/**
 * The whole catalogue as one listing.
 *
 * **Only `kind: 'shop'` is answered.** Categories, collections and gift landing
 * pages are all shapes of the §21.2 tag vocabulary, and `toProductView` above
 * declines to invent tags — so there is nothing here that could populate them
 * honestly. Returning `undefined` sends those routes to `notFound()`, which is
 * the truthful answer: the shop has no collections yet, and a 404 says so where
 * an empty grid under a confident heading would not.
 *
 * Facets are empty for the same reason. A filter rail with no tags behind it
 * would be a set of controls that narrow nothing.
 */
export function staticListing(kind: string): ListingView | undefined {
  if (kind !== 'shop') return undefined;

  const products = staticSummaries();

  return {
    kind: 'shop',
    title: 'Everything we make',
    intro:
      'Hand-poured in small batches. Every piece is made to order, so each one differs a little from the last.',
    breadcrumbs: [{ label: 'Shop', href: '/shop' }],
    products,
    totalCount: products.length,
    facetCounts: {
      occasion: [],
      recipient: [],
      mood: [],
      price: [],
      personalisable: undefined,
      inStock: undefined,
    },
    crossLinks: [],
    childLinks: [],
    currency: 'INR',
    metaTitle: 'Shop all candles',
    metaDescription:
      'Hand-poured soy and beeswax candles, made to order in Mumbai. Bubble candles, sculpted candles, jar candles and festive modak and motichoor candles.',
  };
}
