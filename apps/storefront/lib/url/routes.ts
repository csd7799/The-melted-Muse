/**
 * §9.3 — URL structure.
 *
 * > "URLs are permanent contracts with Google. Getting them right at launch
 * >  avoids a redirect map later."
 *
 * Every internal link in the storefront is built by a function here. Not because
 * template literals are hard, but because §9.3's rules are easy to obey once and
 * then break in the thirtieth component:
 *
 *   - lowercase, hyphenated, **no IDs, no dates, no file extensions**
 *   - **product URLs never include the category**, so a product can be
 *     re-categorised without breaking its link
 *   - filtered views are query parameters, canonicalised to the base page
 *
 * The second rule is the one that costs money if broken, and it is invisible in
 * review: `/candles/vanilla-rose` looks *better* than `/products/vanilla-rose`
 * right up until the product moves category and every link to it 404s.
 *
 * Slug immutability (§9.3: "once published, a slug never changes silently.
 * Renaming creates a 301 redirect, stored in the database") is the other half of
 * this and is a backend concern — the redirect table is a later E3 task. This
 * file is the read side.
 */

/** Thrown when a slug would produce a URL §9.3 forbids. */
export class RouteError extends Error {
  override readonly name = 'RouteError'
}

/** §9.3's slug shape: lowercase alphanumerics and hyphens, no leading or trailing hyphen. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Is this a slug §9.3 permits?
 *
 * Deliberately strict. It rejects uppercase, underscores, spaces, dots (which is
 * how a file extension arrives), and anything with a path separator in it — the
 * last of which is also the difference between a slug and a path traversal.
 */
export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug)
}

function assertSlug(slug: string, kind: string): string {
  if (!isValidSlug(slug)) {
    throw new RouteError(
      `\`${slug}\` is not a valid ${kind} slug. §9.3 requires lowercase, hyphenated, ` +
        'no IDs, no dates and no file extensions. Slugs are permanent once published, so a ' +
        'malformed one is a redirect to maintain forever rather than a cosmetic problem.',
    )
  }
  return slug
}

/**
 * Normalise a title into a §9.3-shaped slug.
 *
 * For seeding and for the admin's "suggested slug" field only. **Never call this
 * on an existing product to derive its URL** — the stored slug is the contract,
 * and re-deriving it means a product silently changes address when someone fixes
 * a typo in its title. That is precisely what §9.3's immutability rule forbids.
 */
export function slugify(input: string): string {
  const slug = input
    .normalize('NFKD')
    // Strip combining marks so "Café" becomes "cafe" rather than "caf".
    // `\p{M}` rather than a hand-written codepoint range: the range would be
    // literal combining characters in the source, which are invisible in a diff
    // and which an editor is free to normalise away without telling anyone.
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (slug === '') {
    throw new RouteError(
      `"${input}" contains no characters usable in a URL. §9.3 forbids IDs in slugs, so there is ` +
        'no safe fallback to generate here — the product needs a Latin-script slug entered by hand.',
    )
  }
  return slug
}

/**
 * `/products/{slug}` — §9.3's product pattern.
 *
 * **No category segment, ever.** §9.3 states the reason: "so a product can be
 * re-categorised without breaking its link".
 */
export function productPath(slug: string): string {
  return `/products/${assertSlug(slug, 'product')}`
}

/** `/{category}` and `/{category}/{subcategory}` — §9.3. */
export function categoryPath(category: string, subcategory?: string): string {
  const base = `/${assertSlug(category, 'category')}`
  return subcategory === undefined ? base : `${base}/${assertSlug(subcategory, 'subcategory')}`
}

/** `/collections/{slug}` — §9.3. */
export function collectionPath(slug: string): string {
  return `/collections/${assertSlug(slug, 'collection')}`
}

/** `/gifts/{occasion}` — §9.3, and the destination of §12.1's tappable occasion tags. */
export function occasionPath(occasion: string): string {
  return `/gifts/${assertSlug(occasion, 'occasion')}`
}

/** `/gifts/for/{recipient}` — §9.3. */
export function recipientPath(recipient: string): string {
  return `/gifts/for/${assertSlug(recipient, 'recipient')}`
}

/** `/journal/{slug}` — §9.3. */
export function journalPath(slug: string): string {
  return `/journal/${assertSlug(slug, 'journal')}`
}

/**
 * `/shop` — §9.2's "Shop / All products".
 *
 * §9.3's table has no pattern for it because it is not a *type* of page, it is
 * the one page of its type. A function rather than a bare constant so that every
 * link in the site is still built by this file, which is the property that makes
 * a URL change a single edit.
 */
export function shopPath(): string {
  return '/shop'
}

/* ── The pages a URL contract does not govern ──────────────────────────────── */

/**
 * Cart, checkout, confirmation and account.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §9.3's RULES DO NOT APPLY HERE, AND SAYING SO IS THE POINT
 *
 * §9.3 exists because "URLs are permanent contracts with Google". None of these
 * pages is indexable — §25.1 has robots.txt block "cart, checkout, account,
 * search results, and admin" — so none of them is a contract with anyone, and
 * the rule that costs the most to obey is the one that buys the least here.
 *
 * The order confirmation therefore *does* carry an id, which §9.3 forbids for a
 * catalogue URL. The alternative is a slug for a thing that has no name and must
 * not be guessable, which is worse in both directions. `TECHNICAL_ARCHITECTURE.md`
 * §4.1 already writes it as `(commerce)/order/[id]`.
 *
 * They are still built by functions here for the same reason the catalogue paths
 * are: the footer, the header, the empty states, the post-purchase emails and
 * the middleware all name these paths, and one typo in a string literal is a
 * dead link nobody notices until a customer reports it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const CART_PATH = '/cart'
export const CHECKOUT_PATH = '/checkout'
export const ACCOUNT_PATH = '/account'

/** §18.3's Phase 1 rows, each its own page. */
export type AccountSection = 'orders' | 'proofs' | 'addresses' | 'designs'

export function accountPath(section?: AccountSection): string {
  return section === undefined ? ACCOUNT_PATH : `${ACCOUNT_PATH}/${section}`
}

/**
 * `/order/{id}` — the confirmation page (§9.2, "Order confirmation").
 *
 * The id is percent-encoded rather than validated as a slug: it is an opaque
 * identifier from the commerce engine, and this function's job is to place it in
 * a URL safely, not to have an opinion about its shape. An empty id is refused,
 * because `/order/` is a different page and would 404 in a way that reads as a
 * missing order rather than as a missing argument.
 */
export function orderPath(id: string): string {
  if (id.trim() === '') {
    throw new RouteError('An order confirmation URL needs an order id; it was given an empty string.')
  }
  return `/order/${encodeURIComponent(id)}`
}

/**
 * The canonical URL for a path (§24, §25.2).
 *
 * Two rules, both from §9.3 and §24:
 *
 *   - **Query parameters are dropped.** A filtered view carries a canonical tag
 *     to the unfiltered page; §9.3's exception is a small allow-list of
 *     high-search-volume combinations, which get their own real pages rather
 *     than their own canonical.
 *   - **No trailing slash**, matching `trailingSlash: false` in `next.config.ts`.
 *     Two spellings of one page is the most common self-inflicted duplicate
 *     content problem there is.
 */
export function canonicalUrl(origin: string, path: string): string {
  const base = origin.replace(/\/+$/, '')
  const withoutQuery = path.split('?')[0] ?? path
  const clean = withoutQuery === '/' ? '' : withoutQuery.replace(/\/+$/, '')
  return `${base}${clean}`
}

/**
 * A crumb trail for §25.2's `BreadcrumbList`.
 *
 * The trail is category → product for display, even though the product's *URL*
 * carries no category. Those are different things and §9.3 only constrains the
 * second: the customer needs to know where they are, Google needs the hierarchy,
 * and neither requires it to be in the address.
 */
export type Crumb = { readonly name: string; readonly path: string }

export function productCrumbs(input: {
  readonly categoryName?: string
  readonly categorySlug?: string
  readonly productName: string
  readonly productSlug: string
}): readonly Crumb[] {
  const crumbs: Crumb[] = [{ name: 'Home', path: '/' }]

  if (input.categoryName !== undefined && input.categorySlug !== undefined) {
    crumbs.push({ name: input.categoryName, path: categoryPath(input.categorySlug) })
  }

  crumbs.push({ name: input.productName, path: productPath(input.productSlug) })
  return crumbs
}
