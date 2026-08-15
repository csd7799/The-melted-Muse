import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { TAG_FACETS, type RawSearchParams } from '@/features/catalogue/facets.ts';
import {
  ListingRoute,
  listingMetadata,
  resolveListing,
} from '@/features/catalogue/listing-route.tsx';
import { isValidSlug, recipientPath } from '@/lib/url/routes.ts';

/**
 * `/gifts/for/{recipient}` — §9.3's recipient pattern, e.g. `/gifts/for/her`.
 *
 * The occasion page's twin, and deliberately the same mechanism: §11.2's table
 * gives "Gifts for her / for him" and "Gifts for parents" the rule
 * `Tag: recipient`, which is the occasion rule with one column changed.
 *
 * §11.2 closes that table with the reason both routes exist rather than being
 * filters on `/shop`: *"Recipient and occasion navigation belongs in the main
 * menu. Not buried in a filter. 'Shop by occasion' and 'Shop by mood' are the
 * two entry points that serve the two personas in §4.5 most directly."*
 *
 * The static `for` segment wins over `[occasion]` one level up — Next resolves
 * static before dynamic — so `/gifts/for/her` reaches this file and never the
 * occasion route.
 */

interface PageProps {
  readonly params: Promise<{ readonly recipient: string }>;
  readonly searchParams: Promise<RawSearchParams>;
}

const RECIPIENTS = TAG_FACETS.find((group) => group.id === 'recipient')?.options ?? [];

/**
 * §9.3's example is `/gifts/for/her`, and §21.2's vocabulary has no `her`.
 *
 * The vocabulary is the one the admin tags against and it is deliberately closed
 * — "partner", "mother", "father", "friend", "sibling", "colleague", "self". A
 * URL is a customer-facing string and "her" is what a customer searches for, so
 * the two are allowed to differ, and the translation is written down here rather
 * than being a coincidence of naming.
 *
 * `her` and `him` map to `partner` because that is the tag a gift for a partner
 * carries. It is an imperfect fit and it is the fit §9.3 asked for; the
 * alternative is a URL nobody types or a tag nobody applies.
 */
const URL_ALIASES: Readonly<Record<string, string>> = {
  her: 'partner',
  him: 'partner',
};

async function resolve(props: PageProps) {
  const { recipient } = await props.params;

  if (!isValidSlug(recipient)) return undefined;

  const value = URL_ALIASES[recipient] ?? recipient;
  if (!RECIPIENTS.some((option) => option.value === value)) return undefined;

  return resolveListing({
    kind: 'gift',
    scopeTag: { dimension: 'recipient', value },
    // The URL keeps the alias the customer arrived on. Rebuilding it from the
    // tag would silently move `/gifts/for/her` to `/gifts/for/partner`, which
    // §9.3 makes a 301 rather than a rewrite.
    basePath: recipientPath(recipient),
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

export default async function RecipientPage(props: PageProps) {
  const resolved = await resolve(props);
  if (resolved === undefined) notFound();

  return <ListingRoute {...resolved} />;
}
