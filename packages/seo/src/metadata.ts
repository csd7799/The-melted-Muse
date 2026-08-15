/**
 * Roadmap gap **G9** — SEO field ownership, resolved.
 *
 * > "Product `seo_title`/`seo_description` live in the catalogue (§28.1) *and*
 * >  the CMS owns 'SEO metadata overrides' (§27.1). Two editors, one `<title>`.
 * >  Needs a documented precedence rule."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PRECEDENCE RULE, AND WHY IT IS THIS WAY ROUND
 *
 *   1. **CMS override** — §27.1's own word is *override*. It is the later,
 *      deliberate edit, made by whoever is doing SEO work at campaign time, on a
 *      surface built for it.
 *   2. **Entity field** — the catalogue's `seo_title` / `seo_description`,
 *      written by the person who knows the product.
 *   3. **Derived from content** — title from the product name and category,
 *      description from the subtitle or the first sentence of the description.
 *   4. **Template default** — the brand line. Last, and only for a page with
 *      nothing else at all.
 *
 * **An override must be deliberate.** Whitespace is not an override, and neither
 * is an empty string: a CMS field somebody opened and closed must not silently
 * blank a product's title. Every layer is trimmed and only counts if something
 * survives — which is the single rule that makes a four-layer stack safe to give
 * to two editors.
 *
 * **The resolution is reported, never guessed at.** {@link resolveMetadata}
 * returns the `source` of each field so the admin can print "this title comes
 * from the CMS override" beside the input. G9's real cost is not that the wrong
 * layer wins; it is that nobody can tell which layer won, so the fix is applied
 * in the wrong place and appears to do nothing.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NOTHING IS SILENTLY TRUNCATED. Google truncates in display; the source of
 * truth should not. {@link metadataWarnings} reports a long title as advice —
 * that is a judgement for whoever wrote it, not a string operation performed
 * behind their back.
 */

import { SeoInputError, type MetadataSource, type ResolvedMetadata } from './types.ts'

/** Where a resolved value came from, in precedence order. */
export const METADATA_SOURCES = {
  CMS_OVERRIDE: 'cms_override',
  ENTITY_FIELD: 'entity_field',
  DERIVED: 'derived',
  TEMPLATE_DEFAULT: 'template_default',
} as const

/** Above this, Google reliably truncates a title in the SERP. Advice, not a limit. */
export const TITLE_ADVISORY_LENGTH = 60

/** Above this, a description is cut. Same status: advice. */
export const DESCRIPTION_ADVISORY_LENGTH = 155

/** Below this, a description is thin enough that Google usually rewrites it. */
export const DESCRIPTION_MINIMUM_USEFUL_LENGTH = 70

/**
 * The four layers, per field. Every one optional; every one trimmed.
 *
 * `derived` is a function rather than a string so a caller does not pay to build
 * a description that an override was going to win anyway — on a category page
 * with fifty products that derivation is a `join` over all of them.
 */
export type MetadataLayers = {
  readonly cms_override?: string | null
  readonly entity_field?: string | null
  readonly derived?: (() => string | null) | string | null
  readonly template_default: string
}

function firstUsable(layers: MetadataLayers): { value: string; source: MetadataSource } {
  /**
   * Each layer is a **thunk**, and that is not stylistic.
   *
   * An eagerly-built array of candidates would call `layers.derived()` before the
   * loop ever looked at the override — which is exactly the cost the `derived`
   * layer is allowed to be a function in order to avoid. On a category page that
   * derivation joins every product on the page, and paying for it to then throw
   * it away is the whole reason this signature exists.
   */
  const candidates: readonly { read: () => string | null | undefined; source: MetadataSource }[] = [
    { read: () => layers.cms_override, source: METADATA_SOURCES.CMS_OVERRIDE },
    { read: () => layers.entity_field, source: METADATA_SOURCES.ENTITY_FIELD },
    {
      read: () => (typeof layers.derived === 'function' ? layers.derived() : layers.derived),
      source: METADATA_SOURCES.DERIVED,
    },
    { read: () => layers.template_default, source: METADATA_SOURCES.TEMPLATE_DEFAULT },
  ]

  for (const candidate of candidates) {
    const trimmed = candidate.read()?.trim() ?? ''
    if (trimmed !== '') return { value: trimmed, source: candidate.source }
  }

  throw new SeoInputError(
    'Every metadata layer was empty, including the template default. A page with no title is a ' +
      'page Google titles for you — the default must always carry a value.',
  )
}

/**
 * Resolve one page's title and description through the G9 stack.
 *
 * `robots` is not part of the stack: it is a property of the *kind* of page, not
 * of what an editor typed. See {@link robotsFor}.
 */
export function resolveMetadata(input: {
  readonly title: MetadataLayers
  readonly description: MetadataLayers
}): ResolvedMetadata {
  const title = firstUsable(input.title)
  const description = firstUsable(input.description)

  return {
    title: title.value,
    title_source: title.source,
    description: description.value,
    description_source: description.source,
  }
}

/**
 * Advice about a resolved pair. Never mutates it.
 *
 * Surfaced in the admin beside the field, so the person who can fix it sees it
 * while they are looking at it — §33.2's "state the problem and the remedy",
 * applied to an editor rather than to a customer.
 */
export function metadataWarnings(metadata: ResolvedMetadata): readonly string[] {
  const warnings: string[] = []

  if (metadata.title.length > TITLE_ADVISORY_LENGTH) {
    warnings.push(
      `The title is ${String(metadata.title.length)} characters; Google usually truncates past ` +
        `${String(TITLE_ADVISORY_LENGTH)}. It is not shortened for you — the cut belongs to whoever wrote it.`,
    )
  }

  if (metadata.description.length > DESCRIPTION_ADVISORY_LENGTH) {
    warnings.push(
      `The description is ${String(metadata.description.length)} characters; the useful limit is ` +
        `about ${String(DESCRIPTION_ADVISORY_LENGTH)}.`,
    )
  }

  if (metadata.description.length < DESCRIPTION_MINIMUM_USEFUL_LENGTH) {
    warnings.push(
      `The description is only ${String(metadata.description.length)} characters. Below about ` +
        `${String(DESCRIPTION_MINIMUM_USEFUL_LENGTH)}, Google tends to write its own from the page.`,
    )
  }

  return warnings
}

/* ── Derivations ──────────────────────────────────────────────────────────── */

/**
 * The derived product title: name, category, brand.
 *
 * Deliberately plain. §6.4a's correction applies here too — a title stuffed with
 * an invented product name and no category word is a title nothing searches for.
 */
export function deriveProductTitle(input: {
  readonly name: string
  readonly category?: string | null
  readonly brand: string
}): string {
  const category = input.category?.trim()
  return category === undefined || category === ''
    ? `${input.name} | ${input.brand}`
    : `${input.name} — ${category} | ${input.brand}`
}

/**
 * The derived description: the first complete sentence that fits.
 *
 * Cut at a sentence boundary rather than at a character count, because a
 * description ending mid-clause reads as broken to a human and is the one piece
 * of copy on the page written *for* a human. If the first sentence is already
 * too long, it is returned whole and {@link metadataWarnings} says so.
 */
export function deriveDescription(body: string | null | undefined): string | null {
  const text = body?.replace(/\s+/gu, ' ').trim() ?? ''
  if (text === '') return null

  let out = ''
  for (const sentence of text.split(/(?<=[.!?])\s+/u)) {
    const candidate = out === '' ? sentence : `${out} ${sentence}`
    if (out !== '' && candidate.length > DESCRIPTION_ADVISORY_LENGTH) break
    out = candidate
  }

  return out
}

/* ── Robots ───────────────────────────────────────────────────────────────── */

/**
 * The robots directive for a page *kind*.
 *
 * Not an editor field, because it is not an editorial judgement — it is a
 * property of what the page is:
 *
 *   - **Search results and gift-finder shortlists are `noindex, follow`.** Both
 *     are generated combinations, both are effectively infinite, and both are
 *     thin by construction. `follow` because the products they link to are the
 *     point.
 *   - **Cart, checkout and account are `noindex, nofollow`.** Nothing there is
 *     for a crawler, and §16 keeps them uncached for the same family of reasons.
 *   - **A filtered listing is `noindex, follow`** unless it is one of §9.3's
 *     allow-listed high-volume combinations, which get real pages of their own.
 *   - Everything else is indexable.
 */
export const PAGE_KINDS = {
  PRODUCT: 'product',
  CATEGORY: 'category',
  COLLECTION: 'collection',
  FILTERED_LISTING: 'filtered_listing',
  OCCASION: 'occasion',
  JOURNAL: 'journal',
  POLICY: 'policy',
  STATIC: 'static',
  SEARCH_RESULTS: 'search_results',
  GIFT_FINDER_SHORTLIST: 'gift_finder_shortlist',
  CART_OR_ACCOUNT: 'cart_or_account',
} as const

export type PageKind = (typeof PAGE_KINDS)[keyof typeof PAGE_KINDS]

export type RobotsDirective = {
  readonly index: boolean
  readonly follow: boolean
}

export function robotsFor(kind: PageKind): RobotsDirective {
  switch (kind) {
    case PAGE_KINDS.SEARCH_RESULTS:
    case PAGE_KINDS.GIFT_FINDER_SHORTLIST:
    case PAGE_KINDS.FILTERED_LISTING:
      return { index: false, follow: true }
    case PAGE_KINDS.CART_OR_ACCOUNT:
      return { index: false, follow: false }
    case PAGE_KINDS.PRODUCT:
    case PAGE_KINDS.CATEGORY:
    case PAGE_KINDS.COLLECTION:
    case PAGE_KINDS.OCCASION:
    case PAGE_KINDS.JOURNAL:
    case PAGE_KINDS.POLICY:
    case PAGE_KINDS.STATIC:
      return { index: true, follow: true }
  }
}
