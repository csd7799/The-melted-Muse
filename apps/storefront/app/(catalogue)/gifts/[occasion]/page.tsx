import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { TAG_FACETS, type RawSearchParams } from '@/features/catalogue/facets.ts';
import {
  ListingRoute,
  listingMetadata,
  resolveListing,
} from '@/features/catalogue/listing-route.tsx';
import { isValidSlug, occasionPath } from '@/lib/url/routes.ts';

/**
 * `/gifts/{occasion}` — §9.3's occasion pattern, e.g. `/gifts/birthday`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §25.4 CALLS THESE THE HIGHEST-PRIORITY CONTENT TYPE ON THE SITE
 *
 * "Occasion landing pages. Anniversary gifts, Diwali gifting, Raksha Bandhan,
 * wedding favours ... High commercial intent, strongly seasonal, and each one is
 * a permanent asset that compounds year over year."
 *
 * They are also where §9.1's navigation already points — the primary menu has
 * linked to `/gifts/anniversary`, `/gifts/birthday` and `/gifts/diwali` since
 * E1 — and they are the destination of §12.1's tappable occasion tags on the
 * PDP. Three shipped surfaces already assume this route exists.
 *
 * WHY THE PAGE'S OWN OCCASION IS NOT AN APPLIED FACET
 *
 * `/gifts/birthday?occasion=anniversary` must mean "birthday gifts, also suited
 * to an anniversary" — not "anniversary gifts". The page's tag is `scopeTag`,
 * which the facet panel never offers to remove; the customer's tags are facets.
 * Merging the two would put a "remove" link on the page's own subject, and
 * following it would land on a page about nothing.
 *
 * THE OCCASION MUST BE ONE §21.2 ALLOWS
 *
 * Validated against the facet vocabulary before the fetch. This route sits under
 * a two-segment path with no static siblings, so without the check every
 * `/gifts/anything` is a 200 with an empty grid — an unbounded set of thin
 * indexable pages generated from a URL space, which is the failure §25.4's
 * "permanent asset" framing makes expensive rather than merely untidy.
 * ─────────────────────────────────────────────────────────────────────────────
 */

interface PageProps {
  readonly params: Promise<{ readonly occasion: string }>;
  readonly searchParams: Promise<RawSearchParams>;
}

/** §21.2's occasion values, as the facet vocabulary declares them. */
const OCCASIONS = TAG_FACETS.find((group) => group.id === 'occasion')?.options ?? [];

async function resolve(props: PageProps) {
  const { occasion } = await props.params;

  if (!isValidSlug(occasion)) return undefined;
  if (!OCCASIONS.some((option) => option.value === occasion)) return undefined;

  return resolveListing({
    kind: 'gift',
    scopeTag: { dimension: 'occasion', value: occasion },
    basePath: occasionPath(occasion),
    searchParams: await props.searchParams,
  });
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const resolved = await resolve(props);

  if (resolved === undefined) {
    return { title: 'Page not found', robots: { index: false, follow: false } };
  }
  return listingMetadata(resolved);
}

export default async function OccasionPage(props: PageProps) {
  const resolved = await resolve(props);
  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
