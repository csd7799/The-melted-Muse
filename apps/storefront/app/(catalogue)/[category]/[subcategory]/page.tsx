import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import type { RawSearchParams } from '@/features/catalogue/facets.ts';
import {
  ListingRoute,
  listingMetadata,
  resolveListing,
} from '@/features/catalogue/listing-route.tsx';
import { categoryPath, isValidSlug } from '@/lib/url/routes.ts';

/**
 * `/{category}/{subcategory}` — §9.3, e.g. `/candles/soy-candles`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A SUBCATEGORY IS A PAGE, NOT A FACET, AND THE DIFFERENCE IS THE WHOLE POINT
 *
 * "Soy candles" could plausibly be `?wax=soy` on `/candles`. §9.3 gives it a URL
 * instead, and §25.3 says why: a page with its own address gets its own title,
 * its own paragraph of original copy, its own place in the crumb trail and its
 * own accumulated authority. A facet gets a canonical tag pointing somewhere
 * else.
 *
 * The practical test for which a thing should be: does anyone search for it? A
 * subcategory is a phrase customers type. A facet is a way of narrowing what
 * they already found.
 *
 * Both segments are validated before the fetch, so `/candles/../admin` is a 404
 * from this file rather than a question for the API.
 * ─────────────────────────────────────────────────────────────────────────────
 */

interface PageProps {
  readonly params: Promise<{ readonly category: string; readonly subcategory: string }>;
  readonly searchParams: Promise<RawSearchParams>;
}

async function resolve(props: PageProps) {
  const { category, subcategory } = await props.params;

  if (!isValidSlug(category) || !isValidSlug(subcategory)) return undefined;

  return resolveListing({
    kind: 'category',
    category,
    subcategory,
    basePath: categoryPath(category, subcategory),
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

export default async function SubcategoryPage(props: PageProps) {
  const resolved = await resolve(props);
  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
