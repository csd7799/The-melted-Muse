import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { GiftFinderInputError, STEP_ORDER, decodeShortlistCode } from '@tmm/gift-finder';
import { PAGE_KINDS, robotsFor } from '@tmm/seo';

/**
 * `/gift-finder/s/{code}` — §13.2's shareable shortlist.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS PAGE IS A REDIRECT AND NOT A SECOND RENDERER
 *
 * The code is **derived from the answers**, so it decodes back into them with no
 * database read — which is the property that makes a shared link work with no row,
 * survive a retention purge, and cache at the edge.
 *
 * Given that, a page that renders the shortlist here would be a second copy of the
 * finder's result view: two templates for one thing, drifting apart, with the
 * shared link showing the recipient a slightly different page than the sender saw.
 * Decoding and redirecting to the canonical finder URL keeps one renderer, and the
 * recipient lands somewhere they can also *change* an answer — which is exactly
 * what somebody sent a gift suggestion usually wants to do.
 *
 * `noindex, follow` (§25.1): these are generated combinations, effectively infinite
 * and thin, and the products they point at are the point.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const metadata: Metadata = {
  title: 'A gift shortlist',
  robots: robotsFor(PAGE_KINDS.GIFT_FINDER_SHORTLIST),
};

export default async function SharedShortlistPage({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<never> {
  const { code } = await params;

  let answers: Partial<Record<string, string>>;
  try {
    answers = decodeShortlistCode(code);
  } catch (error) {
    // A code from an older version of the finder — an occasion since retired, say.
    // `decodeShortlistCode` refuses a code it cannot fully account for rather than
    // half-parsing it, because a half-parsed brief renders a shortlist for choices
    // nobody made under a URL claiming otherwise, and the recipient of the link has
    // no way to notice.
    if (error instanceof GiftFinderInputError) notFound();
    throw error;
  }

  const query = new URLSearchParams();
  // Step order, not object order, so the redirect target is stable for one code.
  for (const step of STEP_ORDER) {
    const value = answers[step];
    if (value !== undefined) query.set(step, value);
  }

  redirect(`/gift-finder?${query.toString()}`);
}
