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
 * `/{category}` — §9.3's category pattern, e.g. `/candles`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ROUTE SITS AT THE ROOT OF THE SITE, WHICH HAS TWO CONSEQUENCES
 *
 * §9.3 puts categories at the top level — `/candles`, not `/shop/candles` — so
 * this dynamic segment is a sibling of `/about`, `/cart`, `/faq` and every other
 * static page. Next resolves static segments before dynamic ones, so those pages
 * win; nothing else does.
 *
 * That makes this route the site's catch-all for one-segment URLs, and it means
 * **an unknown slug must 404 loudly**. A category page that renders an empty
 * grid for `/wp-admin` is a 200 for every path a scanner tries, which turns a
 * crawl budget into a liability and makes the site look infinitely large.
 *
 * The slug is checked against §9.3's shape before it reaches the API, so a
 * traversal or an uppercase variant is refused here rather than being asked
 * about. `isValidSlug` is the same function `categoryPath` uses to *build* these
 * URLs, which is what keeps the two directions in agreement.
 * ─────────────────────────────────────────────────────────────────────────────
 */

interface PageProps {
  readonly params: Promise<{ readonly category: string }>;
  readonly searchParams: Promise<RawSearchParams>;
}

async function resolve(props: PageProps) {
  const { category } = await props.params;

  // Refused before the fetch. §9.3's slug shape is also the difference between a
  // slug and a path traversal, so this is a validation and a guard at once.
  if (!isValidSlug(category)) return undefined;

  return resolveListing({
    kind: 'category',
    category,
    basePath: categoryPath(category),
    searchParams: await props.searchParams,
  });
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const resolved = await resolve(props);

  if (resolved === undefined) {
    // A 404 must not be indexable, and Next does not infer that from notFound().
    return { title: 'Page not found', robots: { index: false, follow: false } };
  }
  return listingMetadata(resolved);
}

export default async function CategoryPage(props: PageProps) {
  const resolved = await resolve(props);
  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
