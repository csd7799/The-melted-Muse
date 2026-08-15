import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PolicyPage } from '@/features/content/policy-page.tsx';
import { policyBySlug } from '@/lib/content/policies.ts';

/**
 * `/personalisation-policy` — §9.2's policy inventory, §30.4's legal requirement.
 *
 * One file per policy rather than a `[slug]` route. Three reasons, and the
 * third is the one that decided it:
 *
 *   - the set is fixed and small, and `policies.test.ts` asserts exactly which
 *     five exist;
 *   - a dynamic route would answer `/anything` with a 404 generated at request
 *     time, where a static one simply does not exist;
 *   - **these URLs are quoted.** §30.4 requires them reachable from every page,
 *     the footer links to them, Razorpay's onboarding asks for them, and a
 *     customer pastes them into a dispute. A real file per URL is the version
 *     that cannot be broken by a refactor of a shared route.
 */
const SLUG = 'personalisation-policy';

const policy = policyBySlug(SLUG);

export const metadata: Metadata = {
  title: policy?.title ?? 'Policy',
  description: policy?.summary,
  alternates: { canonical: `/${SLUG}` },
};

export default function Page() {
  // Unreachable while `policies.ts` holds this slug, and a 404 rather than a
  // crash if it ever does not — a missing legal page must fail visibly.
  if (policy === undefined) notFound();
  return <PolicyPage policy={policy} />;
}
