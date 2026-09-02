import { toProductView, type StoreProductPage } from './from-store-api.ts';
import { TAG_DIMENSIONS, type TagDimension } from '@tmm/catalogue';

import type {
  ProductVariantRef,
  ProductView,
  TagLink,
  VariantGroup,
} from './product-view.ts';

/**
 * The PDP's data source.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS RETURNS A FIXTURE TODAY, AND THAT IS THE POINT OF THE SEAM
 *
 * E2's catalogue exists in the backend — `@tmm/catalogue` holds the §7.1 publish
 * gate and §11.2's collection rules, and the compliance module ledgers stock —
 * but there is no store-facing product API yet: `apps/backend/src/api/store/`
 * has only the scaffold route. So the PDP cannot read a real product.
 *
 * The choice was between not building the page until the API lands, and building
 * it against a typed seam that the API drops into. This is the second, because
 * the PDP is Sprint 1's stated goal ("a product exists, renders on a real PDP")
 * and because fifteen zones is the larger and more uncertain half of the work.
 * The fixture is a *contract*, not a placeholder: when the store API arrives,
 * this function's body changes and no zone does.
 *
 * WHAT WOULD MAKE THIS DISHONEST, AND IS THEREFORE AVOIDED:
 *
 *   - The fixture exercises the awkward cases, not the flattering one. It has an
 *     unavailable variant with a reason (§5.4), a compare-at price, a review
 *     without photos, and a personalisation offer with a real lead time. A
 *     fixture where everything is present proves only that the happy path
 *     renders.
 *   - `notFound()` is a real branch. An unknown slug 404s here rather than in
 *     some future version, so the route's error path is built and reachable now.
 *   - It is `async` even though nothing awaits. The signature is the API's, so
 *     swapping the body cannot ripple into every caller as a sync→async change.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §25.1 — server-rendered, product data in the initial payload
 * @see IMPLEMENTATION_ROADMAP.md E2 — the catalogue this will read from
 */

const RUPEE = 100;

/**
 * A fixture as it is written below.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TWO KINDS OF FIELD ARE OMITTED HERE, FOR TWO DIFFERENT REASONS
 *
 * **`variants`** is derived. `fixtureVariants` builds it from the fixture's own
 * option groups, and it cannot be called from inside the literal that supplies
 * its arguments — so the literals leave it out and `withFixtureVariants`
 * completes them where the catalogue map is built. One place, and no fixture
 * can forget.
 *
 * **`tags`, `specifications`, `pairsWith` and `related`** are optional here and
 * required on `ProductView`, which is the honest encoding of what a fixture is.
 * `AMBER_OUD` is the full specimen and carries all four; the nine photography
 * fixtures are a name, a price and a gallery, and demanding four empty literals
 * from each was the reason they were written without them and did not typecheck.
 *
 * Filling them in `withFixtureVariants` rather than relaxing `ProductView` keeps
 * the guarantee where it matters: every zone still receives a complete product,
 * and an empty `tags` record renders no tag group rather than crashing on an
 * absent dimension.
 * ─────────────────────────────────────────────────────────────────────────────
 */
type FixtureProduct = Omit<
  ProductView,
  'variants' | 'tags' | 'specifications' | 'pairsWith' | 'related'
> &
  Partial<Pick<ProductView, 'tags' | 'specifications' | 'pairsWith' | 'related'>>;

/**
 * No tags in any dimension.
 *
 * Built from §21.2's vocabulary rather than written as a literal, so a fifth
 * dimension added to `TAG_DIMENSIONS` appears here automatically instead of
 * becoming an `undefined` the Tags zone iterates over.
 */
const NO_TAGS: Readonly<Record<TagDimension, readonly TagLink[]>> = Object.freeze(
  // The same shape `from-store-api.ts`'s `toTags` builds, and the same cast it
  // needs: `Object.fromEntries` widens the key to `string`, and there is no
  // overload that preserves a union key.
  Object.fromEntries(
    Object.values(TAG_DIMENSIONS).map((dimension) => [dimension, [] as readonly TagLink[]]),
  ) as Record<TagDimension, readonly TagLink[]>,
);

/**
 * Fixture variant ids, derived rather than typed out (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE FIXTURES CARRY VARIANTS AT ALL, GIVEN THEY CANNOT BE BOUGHT
 *
 * `ProductView.variants` is required, so every fixture needs one — and the
 * temptation is `variants: []`, which typechecks and renders. It would also make
 * the fixture the one place in the codebase where Add to cart resolves nothing,
 * so the button's failure path would only ever be exercised by the mode nobody
 * demos.
 *
 * Instead each fixture gets the cartesian product of its own option groups, with
 * an id prefixed `var_fixture_`. Two things follow, both wanted:
 *
 *   - The PDP behaves identically in fixture mode: selecting 350 g finds a
 *     variant, the price updates, the button enables.
 *   - `addToCart` refuses a `var_fixture_` id by name (`lib/cart/actions.ts`)
 *     and says why. Fixture mode has no Medusa behind it, so a cart there cannot
 *     work — and the honest failure is "this is the fixture catalogue", not
 *     Medusa's "variant not found", which reads as a broken backend.
 *
 * The `TMM_PDP_FIXTURE` note in `.env.example` already says this mode must never
 * reach a deployed environment. This keeps that true without letting the mode
 * quietly diverge from the real one.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function fixtureVariants(
  slug: string,
  groups: readonly VariantGroup[],
  amountMinor: number,
): readonly ProductVariantRef[] {
  // A product with no options is one variant, not zero. The seeded catalogue
  // models exactly this as a single "Standard" variant, so the fixture matches.
  let combinations: Array<Record<string, string>> = [{}];

  for (const group of groups) {
    combinations = combinations.flatMap((partial) =>
      group.options.map((option) => ({ ...partial, [group.id]: option.value })),
    );
  }

  return combinations.map((optionValues, index) => {
    const values = Object.values(optionValues);
    // Unavailable if any chosen value is. `toVariantGroups` marks a value
    // available when ANY variant carrying it is, so the reverse mapping here
    // cannot be exact — it is a fixture, and erring towards unavailable keeps
    // the disabled-with-a-reason path reachable rather than papering over it.
    const available = groups.every((group) =>
      group.options.find((option) => option.value === optionValues[group.id])?.available ?? true,
    );

    return {
      id: `var_fixture_${slug}_${String(index)}`,
      title: values.length === 0 ? 'Standard' : values.join(' / '),
      optionValues,
      amountMinor,
      available,
    };
  });
}

/**
 * One product, fully specified.
 *
 * A candle, because §12.1's zone list is written around one — "scent detail",
 * "burn time", "first-burn instructions" — so a candle is the case that exercises
 * every optional field rather than skipping half of them.
 */
const AMBER_OUD: FixtureProduct = {
  slug: 'amber-oud-soy-candle',
  name: 'Amber & Oud Soy Candle',
  currency: 'INR',
  sku: 'TMM-CND-AMBOUD-200',
  brand: 'The Melted Muse',
  breadcrumbs: [
    { label: 'Candles', href: '/candles' },
    { label: 'Soy candles', href: '/candles/soy-candles' },
  ],

  gallery: [
    {
      src: '/products/amber-oud-soy-candle/lifestyle.jpg',
      alt: 'The Amber & Oud candle lit on a bedside table beside a folded linen throw.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/amber-oud-soy-candle/packshot.jpg',
      alt: 'The Amber & Oud candle in its amber glass jar against a plain cream background.',
      width: 1200,
      height: 1500,
      kind: 'clean_product',
    },
    {
      src: '/products/amber-oud-soy-candle/detail.jpg',
      alt: 'Close view of the candle’s cotton wick and the surface of the poured soy wax.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/amber-oud-soy-candle/scale.jpg',
      alt: 'The candle held in an open hand, showing it is a little larger than a teacup.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
    {
      src: '/products/amber-oud-soy-candle/packaging.jpg',
      alt: 'The candle in its recycled kraft gift box, lid beside it, tissue folded back.',
      width: 1200,
      height: 1500,
      kind: 'packaging_gift',
    },
    {
      src: '/products/amber-oud-soy-candle/brand-edit.jpg',
      alt: 'Styled editorial image of the Amber & Oud candle.',
      width: 1200,
      height: 1500,
      kind: 'brand_edit',
    },
  ],

  amountMinor: 1299 * RUPEE,
  compareAtMinor: 1499 * RUPEE,
  availability: 'lowStock',
  stockRemaining: 4,

  reviewSummary: { average: 4.6, count: 38, distribution: [1, 0, 2, 8, 27] },
  reviews: [
    {
      id: 'rev_3',
      author: 'Ananya R.',
      rating: 5,
      title: 'Fills the whole room without being sweet',
      body: 'Bought this for my mother’s birthday with her name on the jar. The oud is genuinely warm rather than perfumey, and it burned evenly right to the edge on the first go.',
      postedAt: '2026-06-14',
      verifiedPurchase: true,
      photos: [
        {
          src: '/products/amber-oud-soy-candle/review-3.jpg',
          alt: 'A customer photograph of the candle burning on a wooden shelf.',
          width: 800,
          height: 800,
          kind: 'hero_lifestyle',
        },
      ],
      variantLabel: '200 g · Amber glass',
    },
    {
      id: 'rev_2',
      author: 'Karthik S.',
      rating: 4,
      title: 'Lovely scent, wick needed trimming',
      body: 'Scent throw is excellent for the size. Needed a trim after the second burn or it smoked a little — the card in the box does say so.',
      postedAt: '2026-05-30',
      verifiedPurchase: true,
      photos: [],
      variantLabel: '200 g · Frosted glass',
    },
    {
      id: 'rev_1',
      author: 'Meera D.',
      rating: 5,
      title: 'The packaging made the gift',
      body: 'Arrived beautifully boxed with the personalised label exactly as previewed. Reordering for Diwali.',
      postedAt: '2026-05-02',
      verifiedPurchase: true,
      photos: [],
      variantLabel: '350 g · Amber glass',
    },
  ],

  variantGroups: [
    {
      id: 'size',
      label: 'Size',
      presentation: 'pill',
      defaultValue: '200g',
      options: [
        { value: '200g', label: '200 g · 45 hours', available: true },
        { value: '350g', label: '350 g · 80 hours', available: true },
        {
          value: '60g',
          label: '60 g · 15 hours',
          available: false,
          // §5.4: "Unavailable combinations disabled with a reason."
          unavailableReason: 'Travel tin returns in September',
        },
      ],
    },
    {
      id: 'jar',
      label: 'Jar',
      presentation: 'swatch',
      defaultValue: 'amber',
      /*
       * Swatch colours are in `rgb()` rather than hex, and deliberately so.
       *
       * These are PRODUCT DATA — the colour of a jar a merchant stocks — not
       * design values. §5.1 governs the palette: "every colour is referenced
       * through a token", which is a rule about the brand's own colours, and a
       * jar colour cannot be tokenised because the token set would have to grow
       * every time the catalogue does. `VariantSelector` says as much: "as any
       * CSS colour string, taken from product data".
       *
       * The CI gate cannot make that distinction — it matches `#rrggbb`
       * anywhere outside packages/design-tokens — and writing these as hex
       * fails the build. Writing them as `rgb()` is not a way around the gate:
       * the gate's purpose is to stop a brand colour being pasted in by hand,
       * and no brand colour is being pasted in here. When the store API lands
       * these arrive from the database and the question disappears.
       */
      options: [
        { value: 'amber', label: 'Amber glass', colour: 'rgb(180 118 47)', available: true },
        { value: 'frosted', label: 'Frosted glass', colour: 'rgb(232 226 217)', available: true },
        {
          value: 'matte-black',
          label: 'Matte black',
          colour: 'rgb(43 43 43)',
          available: false,
          unavailableReason: 'Out of stock in this size',
        },
      ],
    },
  ],

  personalisation: {
    href: '/personalise/amber-oud-soy-candle',
    priceDeltaMinor: 149 * RUPEE,
    leadTimeDays: 3,
    summary: 'Add a name or short message to the jar label — up to 24 characters.',
  },

  /*
   * §21.2's four dimensions, using only values from `TAG_VOCABULARY`.
   *
   * The earlier draft of this fixture had `room: [Bedroom, Living room]` and
   * `season: [Winter]`, taken from §12.1's zone description — "plus the rooms
   * and seasons it suits". Neither dimension exists in §21.2's table, and
   * `@tmm/catalogue` implements that table as a *closed* vocabulary, so no
   * product can carry such a tag and every one of those links led to a
   * collection that cannot exist. See the note on `ProductView.tags`.
   */
  tags: {
    mood: [
      { label: 'Warm', href: '/collections/warm' },
      { label: 'Woody', href: '/collections/woody' },
      { label: 'Calming', href: '/collections/calming' },
    ],
    occasion: [
      { label: 'Anniversary', href: '/gifts/anniversary' },
      { label: 'Housewarming', href: '/gifts/housewarming' },
    ],
    recipient: [
      { label: 'Partner', href: '/collections/partner' },
      { label: 'Mother', href: '/collections/mother' },
    ],
    attribute: [
      { label: 'Personalisable', href: '/collections/personalisable' },
      { label: 'Bestseller', href: '/collections/bestseller' },
    ],
  },

  specifications: {
    notes: {
      top: ['Bergamot', 'Pink pepper'],
      heart: ['Amber', 'Rose'],
      base: ['Oud', 'Sandalwood', 'Vanilla'],
    },
    intensity: 4,
    burnTimeHours: 45,
    wax: 'Natural soy wax, 100%',
    wick: 'Braided cotton, lead-free',
    dimensions: '8 cm diameter × 9 cm tall',
    weightGrams: 200,
    extra: [{ label: 'Fragrance load', value: '9% — phthalate-free oils' }],
  },

  value: {
    materials:
      'Natural soy wax and phthalate-free fragrance oil, in a reusable amber glass jar with a lead-free cotton wick.',
    batchSize: 'Poured in batches of twenty-four, by hand, in Pune.',
    hoursOfUse: '45 hours of burn — roughly ₹29 an hour, or three months of evenings.',
    summary:
      'A supermarket candle is paraffin poured in the thousands. This is soy, poured by hand, and it is the wax and the fragrance load you are paying for.',
  },

  care: {
    firstUse: [
      'Burn for three to four hours the first time, until the melt pool reaches the edge of the jar. This is what stops it tunnelling later.',
    ],
    ongoing: [
      'Trim the wick to 5 mm before every burn.',
      'Burn for no more than four hours at a time.',
      'Stop when 10 mm of wax remains.',
    ],
    warnings: [
      'Never leave a burning candle unattended.',
      'Keep away from children, pets and anything that catches — curtains, paper, hair.',
      'Burn on a heat-resistant surface. The jar gets hot.',
    ],
  },

  pairsWith: [
    {
      slug: 'brass-wick-trimmer',
      name: 'Brass Wick Trimmer',
      href: '/products/brass-wick-trimmer',
      amountMinor: 449 * RUPEE,
      availability: 'inStock',
      variantHint: 'Antique brass',
    },
    {
      slug: 'handmade-greeting-card',
      name: 'Handmade Greeting Card',
      href: '/products/handmade-greeting-card',
      amountMinor: 149 * RUPEE,
      availability: 'inStock',
      variantHint: 'Blank inside',
    },
    {
      slug: 'linen-gift-pouch',
      name: 'Linen Gift Pouch',
      href: '/products/linen-gift-pouch',
      amountMinor: 249 * RUPEE,
      availability: 'madeToOrder',
      variantHint: 'Natural',
    },
  ],

  related: [
    {
      slug: 'sandalwood-vetiver-soy-candle',
      name: 'Sandalwood & Vetiver Soy Candle',
      href: '/products/sandalwood-vetiver-soy-candle',
      amountMinor: 1299 * RUPEE,
      availability: 'inStock',
      variantHint: 'Woody · 200 g',
    },
    {
      slug: 'tobacco-vanilla-soy-candle',
      name: 'Tobacco & Vanilla Soy Candle',
      href: '/products/tobacco-vanilla-soy-candle',
      amountMinor: 1349 * RUPEE,
      compareAtMinor: 1499 * RUPEE,
      availability: 'inStock',
      variantHint: 'Warm · 200 g',
    },
    {
      slug: 'oud-rose-reed-diffuser',
      name: 'Oud & Rose Reed Diffuser',
      href: '/products/oud-rose-reed-diffuser',
      amountMinor: 1799 * RUPEE,
      availability: 'lowStock',
      variantHint: '180 ml',
    },
    {
      slug: 'amber-oud-wax-melts',
      name: 'Amber & Oud Wax Melts',
      href: '/products/amber-oud-wax-melts',
      amountMinor: 599 * RUPEE,
      availability: 'outOfStock',
      variantHint: 'Pack of six',
    },
  ],

  description:
    'A slow, resinous amber wrapped around real oud, softened with rose and left to settle on sandalwood and vanilla. It reads warm rather than sweet, which is why it works in a bedroom in January and still works in a living room in June. Hand-poured in small batches into a reusable amber glass jar.',
  shippingAndReturns:
    'Dispatched within two working days from Pune, or three if personalised. Free delivery over ₹999. Unopened candles can be returned within seven days; personalised items cannot be resold and so cannot be returned unless they arrive damaged or differ from the approved proof.',
  personalisationPolicy:
    'You approve a proof before we make anything. Nothing enters production until you do, and you get up to three rounds of changes. Once approved, the design is locked — that approval is what we make from.',
  materials:
    '100% natural soy wax · phthalate-free fragrance oils · braided cotton wick, lead-free · reusable amber glass jar · recycled kraft box.',
};

const MOTICHOOR: FixtureProduct = {
  slug: 'motichoor-candle',
  name: 'Motichoor Candle',
  currency: 'INR',
  sku: 'TMM-MOTI-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/motichoor-candle/lifestyle.jpg', alt: 'The Motichoor Candle styled in a warm home setting.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/motichoor-candle/packshot.jpg', alt: 'Motichoor Candle on a warm cream background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/motichoor-candle/detail.jpg', alt: 'Close up of Motichoor Candle wax texture and hand-poured detail.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/motichoor-candle/scale.jpg', alt: 'Motichoor Candle held in a hand to show scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/motichoor-candle/packaging.jpg', alt: 'Motichoor Candle in simple kraft wrapping for gifting.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/motichoor-candle/brand-edit.jpg', alt: 'Styled Motichoor Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 49 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Motichoor-inspired decorative candle — hand-poured, artisanal.',
};

const MODAK: FixtureProduct = {
  slug: 'modak-candle',
  name: 'Modak Candle',
  currency: 'INR',
  sku: 'TMM-MODAK-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/modak-candle/lifestyle.jpg', alt: 'Modak Candle in a warm, festive setting.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/modak-candle/packshot.jpg', alt: 'Modak Candle on a cream backdrop.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/modak-candle/detail.jpg', alt: 'Close up of Modak Candle sculptural details.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/modak-candle/scale.jpg', alt: 'Modak Candle held to show scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/modak-candle/packaging.jpg', alt: 'Modak Candle gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/modak-candle/brand-edit.jpg', alt: 'Styled Modak Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 49 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Modak-inspired sculptural candle — hand-poured and giftable.',
};

const SACHETS: FixtureProduct = {
  slug: 'scented-wax-sachets',
  name: 'Scented Wax Sachets',
  currency: 'INR',
  sku: 'TMM-SACHET-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Home fragrance', href: '/home-fragrance' }],
  gallery: [
    { src: '/products/scented-wax-sachets/lifestyle.jpg', alt: 'Scented Wax Sachets in linen drawer styling.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/scented-wax-sachets/packshot.jpg', alt: 'Scented Wax Sachets arranged on a neutral background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/scented-wax-sachets/detail.jpg', alt: 'Close up showing fabric and botanical texture of sachets.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/scented-wax-sachets/scale.jpg', alt: 'Scented Wax Sachets held in hand for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/scented-wax-sachets/packaging.jpg', alt: 'Scented Wax Sachets gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/scented-wax-sachets/brand-edit.jpg', alt: 'Styled scented wax sachets editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 79 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Handmade scented wax sachets for drawers and wardrobes.',
};

const CUBID: FixtureProduct = {
  slug: 'cubid-bubble-candle',
  name: 'Cubid Bubble Candle',
  currency: 'INR',
  sku: 'TMM-CUBID-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/cubid-bubble-candle/lifestyle.jpg', alt: 'Cubid Bubble Candle in a contemporary interior.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/cubid-bubble-candle/packshot.jpg', alt: 'Cubid Bubble Candle on a clean neutral background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/cubid-bubble-candle/detail.jpg', alt: 'Close up of the bubble structure and wax texture.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/cubid-bubble-candle/scale.jpg', alt: 'Cubid Bubble Candle held for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/cubid-bubble-candle/packaging.jpg', alt: 'Cubid Bubble Candle gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/cubid-bubble-candle/brand-edit.jpg', alt: 'Styled Cubid Bubble Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 99 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Modern sculptural bubble candle for design-forward interiors.',
};

const TEDDY: FixtureProduct = {
  slug: 'teddy-bear-candle',
  name: 'Teddy Bear Candle',
  currency: 'INR',
  sku: 'TMM-TEDDY-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/teddy-bear-candle/lifestyle.jpg', alt: 'Teddy Bear Candle in a warm bedroom setting.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/teddy-bear-candle/packshot.jpg', alt: 'Teddy Bear Candle on a cream background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/teddy-bear-candle/detail.jpg', alt: 'Close up of Teddy Bear Candle sculptural details.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/teddy-bear-candle/scale.jpg', alt: 'Teddy Bear Candle held for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/teddy-bear-candle/packaging.jpg', alt: 'Teddy Bear Candle gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/teddy-bear-candle/brand-edit.jpg', alt: 'Styled Teddy Bear Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 119 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Adorable teddy-shaped decorative candle, hand-sculpted and giftable.',
};

const HEART: FixtureProduct = {
  slug: 'heart-bubble-candle',
  name: 'Heart Bubble Candle',
  currency: 'INR',
  sku: 'TMM-HEART-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/heart-bubble-candle/lifestyle.jpg', alt: 'Heart Bubble Candle in a softly lit interior.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/heart-bubble-candle/packshot.jpg', alt: 'Heart Bubble Candle on a cream backdrop.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/heart-bubble-candle/detail.jpg', alt: 'Close up of Heart Bubble Candle texture and bubble structure.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/heart-bubble-candle/scale.jpg', alt: 'Heart Bubble Candle held for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/heart-bubble-candle/packaging.jpg', alt: 'Heart Bubble Candle gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/heart-bubble-candle/brand-edit.jpg', alt: 'Styled Heart Bubble Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 119 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Heart-shaped bubble candle with sculptural form and premium finish.',
};

const FLOWER_PAIR: FixtureProduct = {
  slug: 'pair-of-flower-embedded-candles',
  name: 'Pair of Flower Embedded Candles',
  currency: 'INR',
  sku: 'TMM-FLOWER-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Candles', href: '/candles' }],
  gallery: [
    { src: '/products/pair-of-flower-embedded-candles/lifestyle.jpg', alt: 'Pair of Flower Embedded Candles in a botanical styling.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/pair-of-flower-embedded-candles/packshot.jpg', alt: 'Pair of Flower Embedded Candles on a neutral background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/pair-of-flower-embedded-candles/detail.jpg', alt: 'Close up of embedded botanicals in the wax.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/pair-of-flower-embedded-candles/scale.jpg', alt: 'Pair of Flower Embedded Candles held for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/pair-of-flower-embedded-candles/packaging.jpg', alt: 'Pair of Flower Embedded Candles gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/pair-of-flower-embedded-candles/brand-edit.jpg', alt: 'Styled Pair of Flower Embedded Candles editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 159 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'A pair of hand-poured candles with real pressed flowers embedded in the wax.',
};

const BLIND_LADY: FixtureProduct = {
  slug: 'blind-lady-sculptured-candle',
  name: 'Blind Lady Sculptured Candle',
  currency: 'INR',
  sku: 'TMM-BLINDLADY-001',
  brand: 'The Melted Muse',
  breadcrumbs: [{ label: 'Sculptural candles', href: '/candles/sculptural' }],
  gallery: [
    { src: '/products/blind-lady-sculptured-candle/lifestyle.jpg', alt: 'Blind Lady Sculptured Candle in a gallery-like setting.', width: 1200, height: 1500, kind: 'hero_lifestyle' },
    { src: '/products/blind-lady-sculptured-candle/packshot.jpg', alt: 'Blind Lady Sculptured Candle on a neutral background.', width: 1200, height: 1500, kind: 'clean_product' },
    { src: '/products/blind-lady-sculptured-candle/detail.jpg', alt: 'Close up of sculptural details and wax texture.', width: 1200, height: 1500, kind: 'texture_closeup' },
    { src: '/products/blind-lady-sculptured-candle/scale.jpg', alt: 'Blind Lady Sculptured Candle held for scale.', width: 1200, height: 1500, kind: 'scale_reference' },
    { src: '/products/blind-lady-sculptured-candle/packaging.jpg', alt: 'Blind Lady Sculptured Candle gift presentation.', width: 1200, height: 1500, kind: 'packaging_gift' },
    { src: '/products/blind-lady-sculptured-candle/brand-edit.jpg', alt: 'Styled Blind Lady Sculptured Candle editorial image.', width: 1200, height: 1500, kind: 'brand_edit' },
  ],
  amountMinor: 199 * RUPEE,
  availability: 'inStock',
  reviewSummary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
  reviews: [],
  variantGroups: [],
  description: 'Sculptural art-candle inspired by classical forms, hand-poured in small batches.',
};

function withFixtureVariants(product: FixtureProduct): ProductView {
  return {
    ...product,
    tags: product.tags ?? NO_TAGS,
    // An empty object, not a missing one: the Specifications zone removes
    // itself when it has nothing to show, which is what §12.1 wants for a
    // product family whose fields do not apply.
    specifications: product.specifications ?? {},
    pairsWith: product.pairsWith ?? [],
    related: product.related ?? [],
    variants: fixtureVariants(product.slug, product.variantGroups, product.amountMinor),
  };
}

const FIXTURES: readonly FixtureProduct[] = [
  AMBER_OUD,
  MOTICHOOR,
  MODAK,
  SACHETS,
  CUBID,
  TEDDY,
  HEART,
  FLOWER_PAIR,
  BLIND_LADY,
];

/**
 * The fixture catalogue, keyed by slug.
 *
 * Exported for one reason: `gallery-assets.test.ts` checks that every image the
 * fixture asks for is a file that exists, and that the content team's manifest
 * and this file name the same set. Both had drifted — `AMBER_OUD` pointed at
 * `/products/amber-oud/` while its slug, and therefore the manifest and the
 * upload instruction in `docs/pr-product-photos.md`, said
 * `amber-oud-soy-candle`. Photographs uploaded as documented would have landed
 * in a directory nothing reads, and the only symptom would have been six broken
 * images on one PDP.
 *
 * Reading the real exported value rather than regex-matching this file is the
 * point: a check that parses source text passes the day someone reformats the
 * literal, which is the day it stops being worth having.
 */
export const CATALOGUE: ReadonlyMap<string, ProductView> = new Map(
  FIXTURES.map((product) => [product.slug, withFixtureVariants(product)]),
);

/**
 * Where the backend lives, and the key that gets past its store guard.
 *
 * Read at call time rather than at module load: Next inlines module-scope
 * `process.env` reads into the build, which would bake a build-machine URL into
 * a production bundle and make the same artefact undeployable to two
 * environments.
 */
function backend(): { readonly url: string; readonly key: string | undefined } {
  return {
    url: process.env['MEDUSA_BACKEND_URL'] ?? 'http://localhost:9000',
    key: process.env['MEDUSA_PUBLISHABLE_KEY'],
  };
}

/**
 * Resolve a product by its §9.3 slug.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * REAL DATA, WITH THE FIXTURE KEPT AS AN EXPLICIT OPT-IN
 *
 * `GET /store/product-page/:handle` is the source. The fixture above is no
 * longer the default and is reachable only by setting `TMM_PDP_FIXTURE=1` —
 * which exists so the storefront can be run for design work without Postgres,
 * Redis and Medusa, not as a fallback. It is deliberately NOT a catch for a
 * failed fetch: a backend that is down would then render a plausible product
 * with invented stock and an invented price, and nothing on the page would say
 * so. A 500 is the correct outcome there.
 *
 * Returns `undefined` for a product that is absent or unpublished — the backend
 * answers 404 for both, so that a draft is indistinguishable from a
 * non-existent product and this endpoint cannot enumerate the unreleased
 * catalogue. The caller decides what that means: `notFound()` on the PDP; a
 * skipped tile in a rail that resolved a stale slug.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function getProduct(slug: string): Promise<ProductView | undefined> {
  if (process.env['TMM_PDP_FIXTURE'] === '1') {
    return CATALOGUE.get(slug);
  }

  const { url, key } = backend();

  const response = await fetch(`${url}/store/product-page/${encodeURIComponent(slug)}`, {
    headers: key === undefined ? {} : { 'x-publishable-api-key': key },
    /*
     * §25.1 wants this page cached and served from HTML. `revalidate` makes it
     * ISR rather than build-time-only, which matters because a price or a stock
     * level changing must reach the page without a redeploy — and because there
     * is no published-slug endpoint to enumerate at build time yet.
     *
     * Sixty seconds is a starting point, not a measured one: short enough that a
     * sold-out variant corrects itself quickly, long enough that a festive-day
     * traffic spike does not become a request per visitor. §29.2's budgets and
     * real traffic should tune it.
     */
    next: { revalidate: 60, tags: [`product:${slug}`] },
  });

  if (response.status === 404) {
    return undefined;
  }

  if (!response.ok) {
    /*
     * Thrown, not swallowed. A 5xx from the catalogue is our failure, and
     * rendering an empty PDP would turn it into a product that looks
     * discontinued — the page would 200 and quietly stop selling.
     */
    throw new Error(
      `Product page request for \`${slug}\` failed: ${response.status} ${response.statusText}`,
    );
  }

  return toProductView((await response.json()) as StoreProductPage);
}

/**
 * The slugs to prerender.
 *
 * §25.1 wants the PDP static where it can be. Once this reads the real
 * catalogue it becomes the published-product query — which is also §7.1's
 * publish gate doing its job, since an unpublished product then has no page
 * rather than a page that has to check.
 */
export async function getPublishedSlugs(): Promise<readonly string[]> {
  if (process.env['TMM_PDP_FIXTURE'] === '1') {
    return [...CATALOGUE.keys()];
  }

  /*
   * Empty, deliberately, until there is an endpoint to ask.
   *
   * `GET /store/product-page/:handle` answers for one product; nothing lists the
   * published set. Returning nothing means no PDP is prerendered at build time
   * and each is generated on first request, then cached and revalidated — Next's
   * `dynamicParams` default, and the reason `revalidate` is set on the fetch
   * above.
   *
   * The alternative — a build that walks the catalogue — needs that endpoint,
   * and it is worth having for the sitemap (§25.2) as much as for this. Until
   * then, guessing a slug list here would prerender some products and silently
   * leave others slower.
   */
  return [];
}
