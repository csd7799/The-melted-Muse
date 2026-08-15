import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Studio } from '@/features/studio/studio.tsx';
import { getStudio } from '@/lib/studio/get-studio.ts';
import { productPath } from '@/lib/url/routes.ts';

/**
 * The personalisation studio route — **E4.5**, **E4.9**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ROUTE IS HOW E4.9 IS SATISFIED, AND IT IS THE WHOLE MECHANISM
 *
 * > E4.9: "code-split so the studio never enters the PDP bundle (§29.2)."
 * > Risk **R8**: "studio bundle breaks the §29.2 budget — code-split from day
 * > one, not retrofitted."
 *
 * The studio is the heaviest thing in this application: the constraint engine,
 * the upload client, the preview compositor, and eventually the fonts. §29.2's
 * PDP budget cannot absorb it, and the PDP is the highest-traffic page type on
 * the site.
 *
 * A **separate route reached by a plain `<a href>`** is what keeps them apart,
 * and it does so structurally. `features/product/zones/personalisation-entry.tsx`
 * imports nothing from `features/studio/`, so no bundler configuration, no
 * `dynamic()` boundary and no reviewer's vigilance is load-bearing — there is
 * simply no import edge for the code to travel along. A `dynamic()` import from
 * the PDP would achieve the same split today and would be one careless
 * `import { Studio }` away from undoing it.
 *
 * The cost is a full navigation between the PDP and the studio, and it is worth
 * naming rather than hiding: the customer waits for a page load at the moment
 * they commit. That is why the payload is one request (`getStudio`) and why the
 * photograph carries `fetchPriority="high"` — the round trip is spent on the
 * thing they came to see.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * SERVER COMPONENT, WITH ONE CLIENT ISLAND. The page resolves the template on
 * the server and hands it to `<Studio>`, which is the only `'use client'`
 * boundary. §25.1 wants the payload in the initial HTML; the preview's
 * photograph is this route's LCP element and is server-rendered inside it.
 *
 * NOT INDEXED. A studio page has no content of its own — it is a form for a
 * product whose PDP is the canonical, indexable page (§25.2). Indexing it would
 * split the product's authority between two URLs and put a half-rendered form in
 * search results.
 */

interface PageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;

  return {
    title: 'Personalise',
    // See the header. `follow` stays on so the link back to the PDP still counts.
    robots: { index: false, follow: true },
    alternates: { canonical: productPath(slug) },
  };
}

export default async function PersonalisePage({ params }: PageProps) {
  const { slug } = await params;
  const view = await getStudio(slug);

  /*
   * 404 rather than an empty studio.
   *
   * The endpoint answers 404 both for a product that does not exist and for one
   * with no *published* template, and the two are deliberately indistinguishable
   * — a template that has not passed its physical-sample gate (I6) must not
   * accept designs, and rendering an empty studio would be a customer spending
   * effort on something that cannot be saved.
   */
  if (view === undefined) notFound();

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-heading-lg text-text-body">
          Personalise your {view.product.name}
        </h1>

        <p className="font-body text-body-md text-text-muted">
          {/*
            §14.5's guarantee, stated before the customer starts rather than after
            they finish. It is the thing that makes the effort feel safe to spend,
            and §6.1 means it has to be true — it is.
          */}
          We send you a proof before we make anything. Nothing goes into production until you
          approve it.
        </p>

        <a
          href={productPath(slug)}
          className="font-body text-body-sm text-text-muted underline self-start"
        >
          Back to {view.product.name}
        </a>
      </header>

      {/*
        A misconfigured template, said out loud.

        `overrunningAreaIds` is a template whose area does not fit its own print.
        The preview renders it truthfully — text sliding off the product — and
        this is what stops that reading as a rendering bug. It is deliberately not
        a blocker: the design still validates and still produces a proof, and
        §14.5 puts a person in front of it before anything is made.
      */}
      {view.overrunningAreaIds.length > 0 ? (
        <p role="status" className="font-body text-body-sm text-text-muted">
          Something is off with this design template on our side, so the preview may not sit
          quite right. Your proof will be checked by a person before we make anything.
        </p>
      ) : null}

      <Studio view={view} currency="INR" returnHref={productPath(slug)} />
    </main>
  );
}
