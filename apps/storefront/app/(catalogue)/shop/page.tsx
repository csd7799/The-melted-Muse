import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import type { RawSearchParams } from '@/features/catalogue/facets.ts';
import {
  ListingRoute,
  listingMetadata,
  resolveListing,
} from '@/features/catalogue/listing-route.tsx';
import { shopPath } from '@/lib/url/routes.ts';

/**
 * `/shop` — §9.2's "Shop / All products".
 *
 * "Browse the full catalogue. Faceted filters, sort, grid, pagination or
 * infinite scroll with a fallback."
 *
 * The one listing page with no membership rule of its own: everything published
 * is in it. That makes it the page where the facets do all the work, and the
 * reason `/shop` exists at all rather than the customer being sent to a
 * category — §13.2's gift finder and §10's "shop by occasion" both land a
 * visitor here with a filter already applied.
 */

interface PageProps {
  readonly searchParams: Promise<RawSearchParams>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const resolved = await resolveListing({
    kind: 'shop',
    basePath: shopPath(),
    searchParams: await searchParams,
  });

  if (resolved === undefined) {
    return { title: 'Shop', robots: { index: false, follow: false } };
  }
  return listingMetadata(resolved);
}

export default async function ShopPage({ searchParams }: PageProps) {
  const resolved = await resolveListing({
    kind: 'shop',
    basePath: shopPath(),
    searchParams: await searchParams,
  });

  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
