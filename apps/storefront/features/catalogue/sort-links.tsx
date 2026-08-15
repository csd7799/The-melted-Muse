import { SORT_OPTIONS, facetHref, withSort, type FacetState } from './facets.ts';

/**
 * §11.3's sort control, as links.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY NOT A `<select>`
 *
 * A native select is the obvious control and it is the wrong one here for a
 * single reason: a select does nothing until something listens to its `change`
 * event, and that listener is a client component. On the category page, a select
 * would be the *only* reason JavaScript ships for this route.
 *
 * Wrapping it in a `<form method="get">` would work without JavaScript, and it
 * is genuinely the better answer on a page with many controls. It is worse here,
 * because a GET form serialises every field it contains — so the form would
 * either lose every active filter on submit, or need a hidden input mirroring
 * each one, which is the facet state written down twice.
 *
 * Five links is the whole control. `aria-current="true"` marks the applied one,
 * which is what a select's selected option conveys, and the group is labelled so
 * it is not five loose links in the middle of a page.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §11.3 "Never sort a category by nothing"
 * @see TECHNICAL_ARCHITECTURE.md §12 — filters and sort live in URL params
 */

export interface SortLinksProps {
  readonly basePath: string;
  readonly state: FacetState;
}

const LINK =
  'inline-flex min-h-[var(--tmm-target-minimum)] items-center rounded-md px-3 ' +
  'font-body text-body-sm ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

const APPLIED = `${LINK} bg-brand-amber-deep text-text-on-amber-deep`;
const AVAILABLE = `${LINK} text-text-body hover:bg-border-subtle hover:text-text-heading`;

export function SortLinks({ basePath, state }: SortLinksProps) {
  return (
    <nav aria-label="Sort products">
      <ul className="flex flex-wrap items-center gap-1">
        {SORT_OPTIONS.map((option) => {
          const applied = state.sort === option.id;
          return (
            <li key={option.id}>
              <a
                href={facetHref(basePath, withSort(state, option.id))}
                className={applied ? APPLIED : AVAILABLE}
                /*
                 * `aria-current="true"`, not `"page"`. These five links all point
                 * at the same page in different orders; "page" would announce
                 * five current pages, which is what the attribute is for and not
                 * what is true here.
                 */
                {...(applied ? { 'aria-current': true as const } : {})}
              >
                {option.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
