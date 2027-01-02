import type { TagLink } from '../catalogue/product-view.ts';

/**
 * §25.2's structured data, Phase 1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §25.2's PHASE 1 ROWS, AND WHERE EACH ONE LIVES
 *
 *   Product + Offer          → the PDP route (built from the same view model it
 *                              renders, so the markup cannot claim a price the
 *                              page does not show)
 *   AggregateRating + Review → the PDP route, "with genuine reviews only"
 *   BreadcrumbList           → every category, collection and product page — the
 *                              `breadcrumbGraph` below
 *   Organization             → site-wide, in the root layout
 *   WebSite + SearchAction   → the homepage only
 *
 * §25.2 opens with the reason the last two matter and the reason the whole thing
 * is dangerous in the same breath: structured data "must be generated from real
 * data — marking up ratings that do not exist is a manual-action risk". So
 * nothing in this file invents a value. Every function takes what the page
 * already has, and a field with no source is omitted rather than defaulted.
 *
 * ONE ESCAPER, ONE PLACE
 *
 * `serialiseJsonLd` is the only way a graph reaches a `<script>` element. The
 * `<` substitution is not tidiness: a product description or a collection
 * paragraph containing the literal text `</script>` closes the element early,
 * and everything after it is parsed as markup. That is stored XSS delivered
 * through the field most likely to be pasted in from a supplier's copy, and a
 * second escaping implementation is a second chance to get it wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §25.2 Structured data
 */

/**
 * A graph, ready for `dangerouslySetInnerHTML`.
 *
 * `<` is a legal JSON escape, so the payload still parses as the same object for
 * a consumer — it simply cannot terminate the element it is sitting inside.
 */
export function serialiseJsonLd(graph: readonly unknown[]): string {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(
    /</g,
    '\\u003c',
  );
}

/**
 * §25.2 — `BreadcrumbList` on "all category, collection, and product pages".
 *
 * The final item carries a `name` and **no `item`**. schema.org's guidance is
 * that the last crumb is the current page and needs no URL, and supplying one
 * that self-references is the most common way a breadcrumb chain gets rejected
 * as a loop.
 */
export function breadcrumbGraph(input: {
  readonly origin: string;
  readonly ancestors: readonly TagLink[];
  readonly currentName: string;
}): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      ...input.ancestors.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.label,
        item: `${input.origin}${crumb.href}`,
      })),
      {
        '@type': 'ListItem',
        position: input.ancestors.length + 1,
        name: input.currentName,
      },
    ],
  };
}

/**
 * §25.2 — `Organization`, "site-wide — name, logo, contact, social profiles".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS DELIBERATELY ABSENT, AND WHY IT IS NOT A DEFAULT
 *
 * `sameAs` (social profiles) and `contactPoint` (a support telephone number) are
 * both named by §25.2 and both omitted here, because neither has a source in the
 * system yet. The alternative — a `sameAs` array pointing at handles nobody has
 * registered, or a placeholder number — is marked-up data that is false, which
 * is exactly what §25.2's manual-action warning is about.
 *
 * `logo` is a real file at a fixed path, so it is included. It is also the one
 * field Google actually uses from this type, for the knowledge panel.
 *
 * `LocalBusiness` is not emitted at all: §25.2's own table says "only if there is
 * a physical store or studio open to visitors", and the Pune workshop is not.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function organizationGraph(origin: string): Record<string, unknown> {
  return {
    '@type': 'Organization',
    '@id': `${origin}#organization`,
    name: 'The Muse Studio',
    url: origin,
    logo: `${origin}/brand/logo.png`,
    description:
      'Hand-poured candles, handmade crochet and gift hampers — made to order in Mumbai, India.',
    sameAs: ['https://www.instagram.com/thee_muse_studio/'],
  };
}

/**
 * §25.2 — `WebSite` + `SearchAction`, "homepage — enables a sitelinks search box".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SEARCH ACTION POINTS AT A PAGE THAT MUST EXIST
 *
 * A `SearchAction` is a promise that `/search?q=…` returns results. §9.2 lists
 * "Search results" as a Phase 1 page and E9 builds it on Meilisearch; the target
 * is written here because the URL is the contract and it should not change when
 * the implementation lands.
 *
 * `homepageOnly` is a real constraint rather than a convention: emitting
 * `WebSite` on every page tells a crawler the site contains hundreds of
 * websites. It is the single most common way this type is applied wrongly.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function websiteGraph(origin: string): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': `${origin}#website`,
    url: origin,
    name: 'The Muse Studio',
    publisher: { '@id': `${origin}#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/search?q={search_term_string}`,
      },
      // Google requires this exact shape; the property name is not a typo and
      // must be the bare string, not an array.
      'query-input': 'required name=search_term_string',
    },
  };
}
