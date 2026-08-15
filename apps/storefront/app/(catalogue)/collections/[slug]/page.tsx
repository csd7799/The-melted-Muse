import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import type { RawSearchParams } from '@/features/catalogue/facets.ts';
import {
  ListingRoute,
  listingMetadata,
  resolveListing,
} from '@/features/catalogue/listing-route.tsx';
import { collectionPath, isValidSlug } from '@/lib/url/routes.ts';

/**
 * `/collections/{slug}` — §9.3, e.g. `/collections/bestsellers`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §11's CLAIM, AND WHY THIS ROUTE IS SHORT
 *
 * §11 opens by calling collections "the highest return on effort available
 * anywhere in this project": they are "a curated selection of products that
 * already exist, plus a photograph and a paragraph", and they are simultaneously
 * the site's primary SEO asset and its primary conversion asset.
 *
 * That is only true if adding one costs nothing in code. `LAUNCH_COLLECTIONS` in
 * `@tmm/catalogue` holds the automatic rules, the admin holds the manual ones,
 * and both arrive through the same API response — so a new collection is a row,
 * not a deployment. This file is deliberately eight lines of logic for that
 * reason.
 *
 * A RETIRED SEASONAL COLLECTION IS STILL A 200
 *
 * §11.2: "retire seasonal collections properly. Unpublish the products but keep
 * the URL live year-round with next-season messaging, so the accumulated search
 * authority is not thrown away every January." So an *empty* collection is a
 * real page with real copy and no grid — handled by the unfiltered empty state in
 * `ListingPage`, not by a 404. Only a collection that does not exist 404s.
 * ─────────────────────────────────────────────────────────────────────────────
 */

interface PageProps {
  readonly params: Promise<{ readonly slug: string }>;
  readonly searchParams: Promise<RawSearchParams>;
}

async function resolve(props: PageProps) {
  const { slug } = await props.params;

  if (!isValidSlug(slug)) return undefined;

  return resolveListing({
    kind: 'collection',
    collection: slug,
    basePath: collectionPath(slug),
    searchParams: await props.searchParams,
  });
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const resolved = await resolve(props);

  if (resolved === undefined) {
    return { title: 'Collection not found', robots: { index: false, follow: false } };
  }
  return listingMetadata(resolved);
}

export default async function CollectionPage(props: PageProps) {
  const resolved = await resolve(props);
  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
