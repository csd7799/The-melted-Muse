import type { ListingFacetCounts } from '@/lib/catalogue/listing-view.ts';

import {
  PRICE_BANDS,
  TAG_FACETS,
  activeFacetCount,
  clearedFacets,
  facetHref,
  toggleTagFacet,
  withPriceBand,
  withToggle,
  type FacetState,
  type PriceBandId,
  type TagFacetId,
} from './facets.ts';

/**
 * §13.1's facets, rendered as links (§9.2 "faceted filters").
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EVERY FILTER IS AN ANCHOR, NOT A CHECKBOX
 *
 * This is the decision that shapes the file, and it looks wrong at first
 * glance: a filter list is obviously a set of checkboxes, and this renders
 * `<a>` elements styled to look like them.
 *
 * `TECHNICAL_ARCHITECTURE.md` §12 puts filter state in URL search params because
 * that makes it "shareable, back-button correct, indexable per §9.3's canonical
 * rules, and it costs zero JavaScript". Real checkboxes would need a form and a
 * submit, or a client component and a router push. Both put this panel — the
 * single most complex piece of interaction on a category page — inside §29.2's
 * 150 KB budget, on a page whose whole job is to render fast on a phone.
 *
 * Anchors give it away for free: shareable by construction, correct under the
 * back button by construction, crawlable by construction, and zero bytes.
 *
 * WHAT THAT COSTS, AND HOW IT IS PAID
 *
 * A link is not a checkbox to a screen reader, so `role="checkbox"` would be a
 * lie about what activating it does — it navigates. Instead each link carries
 * `aria-pressed`-like meaning through honest text: the accessible name says
 * "Birthday, 14 products" and, when applied, "Remove filter: Birthday". The
 * visual tick is `aria-hidden`. §5.5 forbids signalling with colour or an icon
 * alone, and this is that rule applied to state rather than to status.
 *
 * A ZERO-COUNT OPTION IS RENDERED AS TEXT, NOT AS A LINK
 *
 * A facet that leads to an empty grid invites a click and answers with nothing.
 * Removing the option entirely is worse — the list changes shape as the customer
 * filters, so the thing they were reaching for moves. So it stays, in place,
 * unlinked and marked. The exception is an option that is already applied: it
 * always stays clickable, because that click is the way back.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §13.1 Facets
 * @see §19   Mobile-first — this panel is a bottom sheet below `lg`
 * @see §33.1 Focus-visible, keyboard operation
 */

export interface FacetPanelProps {
  readonly basePath: string;
  readonly state: FacetState;
  readonly counts: ListingFacetCounts;
  /**
   * Heading level for the group titles. The panel is an `<h2>` on the page and
   * an `<h3>` inside the mobile drawer, whose own title is the `<h2>`.
   */
  readonly headingLevel?: 2 | 3;
}

const OPTION_BASE =
  'group flex min-h-[var(--tmm-target-minimum)] items-center gap-3 rounded-md px-2 py-1.5 ' +
  'font-body text-body-sm ' +
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page';

const OPTION_LINK = `${OPTION_BASE} text-text-body hover:bg-border-subtle hover:text-text-heading`;

/** Unlinked, and visibly so. §5.5: the state is in the text, not only the tone. */
const OPTION_DISABLED = `${OPTION_BASE} text-text-muted`;

/**
 * The tick box.
 *
 * A drawn box rather than a real `<input type="checkbox" disabled>`: a disabled
 * input is not focusable and announces nothing useful, and a non-disabled one
 * inside a link is a control the customer can operate that does not do what its
 * appearance promises.
 */
function Tick({ on }: { readonly on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        'flex size-5 shrink-0 items-center justify-center rounded-sm border ' +
        (on
          ? 'border-brand-amber-deep bg-brand-amber-deep text-text-on-amber-deep'
          : 'border-border-strong bg-surface-card')
      }
    >
      {on ? (
        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : null}
    </span>
  );
}

interface OptionRowProps {
  readonly label: string;
  readonly count: number;
  readonly selected: boolean;
  readonly href: string;
}

function OptionRow({ label, count, selected, href }: OptionRowProps) {
  const countLabel = `${String(count)} ${count === 1 ? 'product' : 'products'}`;

  /*
   * An unapplied option with no matches leads nowhere, so it is not a link.
   * An applied one always is, whatever its count — that link is how the customer
   * undoes it, and removing it would strand them in a filtered empty grid with
   * no way out but the browser's back button.
   */
  if (count === 0 && !selected) {
    return (
      <li>
        <span className={OPTION_DISABLED}>
          <Tick on={false} />
          <span className="flex-1">{label}</span>
          <span className="tabular-nums">0</span>
          <span className="sr-only">— no products match this filter right now</span>
        </span>
      </li>
    );
  }

  return (
    <li>
      <a href={href} className={OPTION_LINK}>
        <Tick on={selected} />
        <span className="flex-1">
          {label}
          {/*
            The accessible name carries the whole sentence. A visual reader gets
            "Birthday  14"; a screen-reader user gets "Remove filter: Birthday,
            14 products" — which says what the link *does*, not merely what it is
            beside. That distinction is §33.1's, and it is the reason this is not
            a checkbox.
          */}
          <span className="sr-only">
            {selected ? ' — remove this filter' : ' — add this filter'}, {countLabel}
          </span>
        </span>
        <span aria-hidden="true" className="tabular-nums text-text-muted">
          {count}
        </span>
      </a>
    </li>
  );
}

function countFor(
  counts: readonly { readonly value: string; readonly count: number; readonly selected: boolean }[],
  value: string,
): { readonly count: number; readonly selected: boolean } {
  return counts.find((entry) => entry.value === value) ?? { count: 0, selected: false };
}

export function FacetPanel({ basePath, state, counts, headingLevel = 2 }: FacetPanelProps) {
  const GroupHeading = `h${String(headingLevel)}` as 'h2' | 'h3';
  const groupClass = 'font-display text-heading-sm text-text-heading';
  const applied = activeFacetCount(state);

  return (
    <div className="flex flex-col gap-6">
      {/*
        "Clear all" appears only when there is something to clear. A permanently
        visible reset on an unfiltered page is a control that does nothing, which
        teaches the customer that the controls on this page may do nothing.
      */}
      {applied > 0 ? (
        <a
          href={facetHref(basePath, clearedFacets(state))}
          className={
            'inline-flex min-h-[var(--tmm-target-minimum)] items-center self-start rounded-md ' +
            'font-body text-body-sm text-text-body underline underline-offset-4 ' +
            'hover:text-text-heading ' +
            'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep'
          }
        >
          Clear all filters
          <span className="sr-only"> — {String(applied)} applied</span>
        </a>
      ) : null}

      {TAG_FACETS.map((group) => (
        <fieldset key={group.id} className="border-0 p-0">
          {/*
            `<fieldset>`/`<legend>` rather than a heading and a list: this is a
            group of related controls, and a legend is announced with each option
            inside it. That is precisely the behaviour a filter group needs — "Occasion,
            Birthday, add this filter, 14 products" — and it is what a plain
            heading above a list does not give.
          */}
          <legend className={groupClass}>{group.label}</legend>
          <ul className="mt-2 flex flex-col">
            {group.options.map((option) => {
              const { count, selected } = countFor(counts[group.id], option.value);
              return (
                <OptionRow
                  key={option.value}
                  label={option.label}
                  count={count}
                  selected={selected}
                  href={facetHref(
                    basePath,
                    toggleTagFacet(state, group.id as TagFacetId, option.value),
                  )}
                />
              );
            })}
          </ul>
        </fieldset>
      ))}

      <fieldset className="border-0 p-0">
        <legend className={groupClass}>Budget</legend>
        <ul className="mt-2 flex flex-col">
          {PRICE_BANDS.map((band) => {
            const { count, selected } = countFor(counts.price, band.id);
            return (
              <OptionRow
                key={band.id}
                label={band.label}
                count={count}
                selected={selected}
                /*
                 * Single-select: clicking the applied band clears it rather than
                 * re-applying it. Without this the only way out of a budget is
                 * "clear all", which also throws away the occasion the customer
                 * spent a click choosing.
                 */
                href={facetHref(
                  basePath,
                  withPriceBand(state, selected ? undefined : (band.id as PriceBandId)),
                )}
              />
            );
          })}
        </ul>
      </fieldset>

      <fieldset className="border-0 p-0">
        <legend className={groupClass}>Show only</legend>
        <ul className="mt-2 flex flex-col">
          {counts.personalisable === undefined ? null : (
            <OptionRow
              label="Personalisable"
              count={counts.personalisable.count}
              selected={counts.personalisable.selected}
              href={facetHref(
                basePath,
                withToggle(state, 'personalisable', state.personalisable !== true),
              )}
            />
          )}
          {counts.inStock === undefined ? null : (
            <OptionRow
              label="In stock now"
              count={counts.inStock.count}
              selected={counts.inStock.selected}
              href={facetHref(basePath, withToggle(state, 'inStock', state.inStock !== true))}
            />
          )}
        </ul>
      </fieldset>
    </div>
  );
}
