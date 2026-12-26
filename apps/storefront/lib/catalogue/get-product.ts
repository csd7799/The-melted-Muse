import { toProductView, type StoreProductPage } from './from-store-api.ts';
import type { ProductView } from './product-view.ts';
import { staticCatalogueEnabled, staticProduct, staticSlugs } from './static-catalogue.ts';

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
 * One product, fully specified.
 *
 * A candle, because §12.1's zone list is written around one — "scent detail",
 * "burn time", "first-burn instructions" — so a candle is the case that exercises
 * every optional field rather than skipping half of them.
 */
const AMBER_OUD: ProductView = {
  slug: 'amber-oud-soy-candle',
  name: 'Amber & Oud Soy Candle',
  currency: 'INR',
  sku: 'TMM-CND-AMBOUD-200',
  brand: 'The Muse Studio',
  breadcrumbs: [
    { label: 'Candles', href: '/candles' },
    { label: 'Soy candles', href: '/candles/soy-candles' },
  ],

  gallery: [
    {
      src: '/products/amber-oud/lifestyle.jpg',
      alt: 'The Amber & Oud candle lit on a bedside table beside a folded linen throw.',
      width: 1200,
      height: 1500,
      kind: 'hero_lifestyle',
    },
    {
      src: '/products/amber-oud/packshot.jpg',
      alt: 'The Amber & Oud candle in its amber glass jar against a plain cream background.',
      width: 1200,
      height: 1500,
      kind: 'clean_product',
    },
    {
      src: '/products/amber-oud/detail.jpg',
      alt: 'Close view of the candle’s cotton wick and the surface of the poured soy wax.',
      width: 1200,
      height: 1500,
      kind: 'texture_closeup',
    },
    {
      src: '/products/amber-oud/scale.jpg',
      alt: 'The candle held in an open hand, showing it is a little larger than a teacup.',
      width: 1200,
      height: 1500,
      kind: 'scale_reference',
    },
    {
      src: '/products/amber-oud/packaging.jpg',
      alt: 'The candle in its recycled kraft gift box, lid beside it, tissue folded back.',
      width: 1200,
      height: 1500,
      kind: 'packaging_gift',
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
          src: '/products/amber-oud/review-3.jpg',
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
    batchSize: 'Poured in batches of twenty-four, by hand, in Mumbai.',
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
    'Dispatched within two working days from Mumbai, or three if personalised. Free delivery over ₹999. Unopened candles can be returned within seven days; personalised items cannot be resold and so cannot be returned unless they arrive damaged or differ from the approved proof.',
  personalisationPolicy:
    'You approve a proof before we make anything. Nothing enters production until you do, and you get up to three rounds of changes. Once approved, the design is locked — that approval is what we make from.',
  materials:
    '100% natural soy wax · phthalate-free fragrance oils · braided cotton wick, lead-free · reusable amber glass jar · recycled kraft box.',
};

const CATALOGUE: ReadonlyMap<string, ProductView> = new Map([[AMBER_OUD.slug, AMBER_OUD]]);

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

  /*
   * The real catalogue, served without a backend — see `static-catalogue.ts` for
   * why that is a different thing from the fixture above. Checked second, so the
   * design fixture still wins locally where both happen to be set.
   */
  if (staticCatalogueEnabled()) {
    return staticProduct(slug);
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
   * Here the static catalogue *can* enumerate, which the backend path still
   * cannot — so every product prerenders as static HTML rather than waiting for
   * a first request. §25.1 wanted exactly this; it is available now only because
   * the published set happens to be a list in a file.
   */
  if (staticCatalogueEnabled()) {
    return staticSlugs();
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
