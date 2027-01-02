import Image from 'next/image';

import { Button } from '@tmm/ui/button';
import { EmptyState } from '@tmm/ui/empty-state';
import { ImageSlot } from '@tmm/ui/image-slot';

import type { ListingView } from '@/lib/catalogue/listing-view.ts';
import { shopPath } from '@/lib/url/routes.ts';

import { FacetPanel } from './facet-panel.tsx';
import { FilterDrawer } from './filter-drawer.tsx';
import { activeFacetCount, clearedFacets, facetHref, isFiltered, type FacetState } from './facets.ts';
import { Pagination } from './pagination.tsx';
import { ProductGrid } from './product-grid.tsx';
import { SortLinks } from './sort-links.tsx';

/**
 * The shell shared by `/shop`, `/{category}`, `/{category}/{subcategory}` and
 * `/collections/{slug}` (§9.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE SHELL, BECAUSE THE FOUR PAGES DIFFER ONLY IN WHAT DECIDES MEMBERSHIP
 *
 * §9.2 gives the four pages four purposes and one body — "faceted filters, sort,
 * grid, pagination". The route files above this one resolve *which* products;
 * everything below the `<h1>` is identical, and four copies of it would be four
 * places for the facet panel to fall out of step with the mobile drawer.
 *
 * TWO EMPTY STATES, BECAUSE THEY ARE TWO DIFFERENT PROBLEMS
 *
 * A filtered page with no results is the customer's filter being too narrow, and
 * the remedy is a button that widens it. An *unfiltered* page with no results is
 * a merchandising failure — a category with nothing in it, or a collection whose
 * rule matches nothing — and telling the customer to "clear your filters" when
 * they have none is the version of this that ships most often and helps nobody.
 * §33.2's rule, applied to a page rather than to a form field: state the problem
 * and the remedy, and be sure the remedy is real.
 *
 * ORDER IN THE DOM: COPY, THEN CONTROLS, THEN GRID
 *
 * §25.3 wants "a short block of original copy on every category and collection
 * page", and it belongs above the grid where a reader meets it. The filter
 * trigger sits between the copy and the grid so that on a phone the customer
 * reaches it by scrolling past the introduction rather than past forty tiles.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Page inventory
 * @see §19   Mobile-first — filters are a bottom sheet below `lg`
 * @see §25.3 On-page SEO — original copy on every listing page
 * @see §11.3 Cross-link collections
 */

export interface ListingPageProps {
  readonly view: ListingView;
  readonly state: FacetState;
  /** The page's own path, with no query string. Every link is built from it. */
  readonly basePath: string;
}

const CROSS_LINK =
  'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-full border ' +
  'border-border-strong px-4 font-body text-body-sm text-text-body ' +
  'hover:border-brand-amber-deep hover:text-text-heading ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

export function ListingPage({ view, state, basePath }: ListingPageProps) {
  const filtered = isFiltered(state);
  const applied = activeFacetCount(state);
  const shown = view.products.length;

  /*
   * Rendered once and handed to both the sidebar and the drawer. The drawer is a
   * client component; passing server-rendered children through it is what keeps
   * the facet markup — and its counts — out of the client bundle entirely.
   */
  const controls = (headingLevel: 2 | 3) => (
    <>
      <FacetPanel basePath={basePath} state={state} counts={view.facetCounts} headingLevel={headingLevel} />
      <div className="mt-6 border-t border-border-subtle pt-6">
        <SortLinks basePath={basePath} state={state} />
      </div>
    </>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {/* §25.2's BreadcrumbList is emitted by the route; this is its visible half. */}
      {view.breadcrumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="mb-6">
          <ol className="flex flex-wrap items-center gap-2 font-body text-body-sm text-text-muted">
            {view.breadcrumbs.map((crumb) => (
              <li key={crumb.href} className="flex items-center gap-2">
                <a
                  href={crumb.href}
                  className="rounded-md underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep"
                >
                  {crumb.label}
                </a>
                <span aria-hidden="true">/</span>
              </li>
            ))}
            <li aria-current="page" className="text-text-body">
              {view.title}
            </li>
          </ol>
        </nav>
      ) : null}

      {/*
        §9.2's "category banner" / "editorial banner". 16:9 through `ImageSlot`
        so the space is reserved before the bytes arrive (§5.6, §29.1) — a hero
        that loads late and pushes the grid down is the single largest CLS
        contribution a listing page can make.
      */}
      {view.banner === undefined ? null : (
        <ImageSlot ratio="collectionBanner" radius="md" class="mb-8">
          <Image
            src={view.banner.src}
            alt={view.banner.alt}
            fill
            sizes="(min-width: 1024px) 1024px, 100vw"
            priority
            className="object-cover"
          />
        </ImageSlot>
      )}

      <header className="max-w-[65ch]">
        <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-text-heading">{view.title}</h1>
        {view.intro === undefined ? null : (
          <p className="mt-3 font-body text-body-lg text-text-body">{view.intro}</p>
        )}
      </header>

      {/*
        §9.2's "sub-filters" and §11.1's curated band: the narrower pages one
        level down. Real links to real pages, not facets — a subcategory has its
        own URL, its own copy and its own place in the crumb trail (§9.3).
      */}
      {view.childLinks.length > 0 ? (
        <nav aria-label={`Within ${view.title}`} className="mt-6">
          <ul className="flex flex-wrap gap-2">
            {view.childLinks.map((link) => (
              <li key={link.href}>
                <a href={link.href} className={CROSS_LINK}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <div className="mt-8 lg:grid lg:grid-cols-[16rem_1fr] lg:gap-10">
        {/*
          The sidebar and the drawer are the same panel at two widths. `hidden`
          is the right tool below `lg` — it removes the sidebar from the
          accessibility tree, so the drawer's copy is the only one a screen
          reader can reach.
        */}
        <aside aria-label="Filters" className="hidden lg:block">
          {controls(2)}
        </aside>

        <div className="lg:min-w-0">
          <div className="mb-6 flex flex-col gap-4">
            <FilterDrawer appliedCount={applied}>{controls(3)}</FilterDrawer>

            {/*
              The result count is a live-region-free status line: it is present in
              the server-rendered HTML on arrival, so there is nothing to
              announce as a change. Stating both numbers — "24 of 137" — is what
              makes the pagination below legible before the customer reaches it.
            */}
            <p className="font-body text-body-sm text-text-muted">
              {view.totalCount === 0
                ? 'No products'
                : shown === view.totalCount
                  ? `${String(view.totalCount)} ${view.totalCount === 1 ? 'product' : 'products'}`
                  : `Showing ${String(shown)} of ${String(view.totalCount)} products`}
              {applied > 0 ? ` · ${String(applied)} ${applied === 1 ? 'filter' : 'filters'} applied` : ''}
            </p>
          </div>

          {view.products.length === 0 ? (
            filtered ? (
              <EmptyState
                title="Nothing matches all of those filters"
                description="Loosening one usually helps — budget and occasion together are the pair that most often narrows a page to nothing."
                headingLevel={2}
                action={
                  <a href={facetHref(basePath, clearedFacets(state))}>
                    <Button variant="primary">Clear all filters</Button>
                  </a>
                }
                secondaryAction={
                  <a href={shopPath()}>
                    <Button variant="text">Browse everything</Button>
                  </a>
                }
              />
            ) : (
              /*
                No filters, no products. This is ours, not the customer's, and
                the copy says so rather than suggesting they change something
                they have not done.
              */
              <EmptyState
                title="There is nothing here yet"
                description="This page is being put together. In the meantime, everything we make is one link away."
                headingLevel={2}
                action={
                  <a href={shopPath()}>
                    <Button variant="primary">Browse everything</Button>
                  </a>
                }
              />
            )
          ) : (
            <>
              <ProductGrid
                products={view.products}
                currency={view.currency}
                label={`Products in ${view.title}`}
              />
              <Pagination basePath={basePath} state={state} totalCount={view.totalCount} />
            </>
          )}

          {/*
            §11.3 — "cross-link collections. A 'Birthday gifts' page should link
            to 'Gifts under ₹1,000' and 'Personalised gifts'." §25.3 calls the
            same mechanism internal linking, "so authority flows and nothing is
            orphaned". Below the grid: it is a next step, not a filter.
          */}
          {view.crossLinks.length > 0 ? (
            <nav aria-labelledby="cross-links" className="mt-16 border-t border-border-subtle pt-8">
              <h2 id="cross-links" className="font-display text-heading-md text-text-heading">
                You might also like to browse
              </h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {view.crossLinks.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} className={CROSS_LINK}>
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}
