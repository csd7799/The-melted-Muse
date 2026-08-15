import { PAGE_SIZE, facetHref, pageWindow, withPage, type FacetState } from './facets.ts';

/**
 * §25.1 — "crawlable links on paginated category pages. Infinite scroll must
 * have an indexable fallback."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS THE FALLBACK, AND IT IS ALSO THE ONLY IMPLEMENTATION
 *
 * §9.2's page inventory says "pagination or infinite scroll with a fallback".
 * Read together with §25.1, infinite scroll is permitted *provided* real
 * paginated links exist underneath it — which means building pagination either
 * way, and then building a scroll observer, a scroll-position restorer, and a
 * client-side list on top of it, all inside §29.2's 150 KB.
 *
 * So the fallback ships alone. It costs zero JavaScript, it survives a back
 * button without any restoration code, and every product in the catalogue is
 * reachable by a crawler through an ordinary anchor. Infinite scroll can be
 * added later on top of exactly this markup; the reverse — retrofitting
 * crawlable pagination under a scroll implementation — is the version that never
 * happens.
 *
 * `rel="prev"`/`rel="next"` are set even though Google stopped using them as an
 * indexing signal in 2019. They are still consumed by other crawlers and by
 * browser prefetch heuristics, and they cost two attributes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface PaginationProps {
  readonly basePath: string;
  readonly state: FacetState;
  readonly totalCount: number;
}

const LINK =
  'inline-flex min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)] ' +
  'items-center justify-center rounded-md px-3 font-body text-body-sm ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

const CURRENT = `${LINK} bg-brand-amber-deep text-text-on-amber-deep`;
const AVAILABLE = `${LINK} text-text-body hover:bg-border-subtle hover:text-text-heading`;

export function Pagination({ basePath, state, totalCount }: PaginationProps) {
  const window = pageWindow(state.page, totalCount, PAGE_SIZE);

  // One page is not pagination. Rendering a lone disabled "1" is a control that
  // cannot be operated, sitting under every short collection in the shop.
  if (window.total <= 1) return null;

  return (
    <nav aria-label="Pagination" className="mt-12">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>
          {window.previous === undefined ? (
            <span className={`${LINK} text-text-muted`} aria-hidden="true">
              Previous
            </span>
          ) : (
            <a
              href={facetHref(basePath, withPage(state, window.previous))}
              rel="prev"
              className={AVAILABLE}
            >
              Previous
            </a>
          )}
        </li>

        {window.numbers.map((page, index) =>
          page === 0 ? (
            // A gap, not a link. `aria-hidden` because "ellipsis" announced
            // between two page numbers is noise, and the first and last pages
            // either side of it are already reachable.
            // eslint-disable-next-line react/no-array-index-key -- the gap has no
            // identity of its own; its position in the window is what it is.
            <li key={`gap-${String(index)}`} aria-hidden="true" className="px-1 text-text-muted">
              …
            </li>
          ) : (
            <li key={page}>
              {page === window.current ? (
                <span className={CURRENT} aria-current="page">
                  {page}
                  <span className="sr-only">
                    {' '}
                    — current page, of {String(window.total)}
                  </span>
                </span>
              ) : (
                <a href={facetHref(basePath, withPage(state, page))} className={AVAILABLE}>
                  <span className="sr-only">Page </span>
                  {page}
                </a>
              )}
            </li>
          ),
        )}

        <li>
          {window.next === undefined ? (
            <span className={`${LINK} text-text-muted`} aria-hidden="true">
              Next
            </span>
          ) : (
            <a
              href={facetHref(basePath, withPage(state, window.next))}
              rel="next"
              className={AVAILABLE}
            >
              Next
            </a>
          )}
        </li>
      </ul>
    </nav>
  );
}
