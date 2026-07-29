import type { Specifications } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 9 — Scent detail (§12.1).
 *
 * "Top / heart / base notes, a fragrance intensity indicator (1–5), burn time,
 *  wax and wick type, dimensions, weight."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A DEFINITION LIST, BECAUSE THAT IS WHAT THIS IS
 *
 * Term and value, repeated. A `<table>` implies a second axis to compare across
 * and makes a screen reader announce row and column coordinates that do not
 * mean anything here; a stack of `<div>`s loses the pairing entirely, so "Wax"
 * and "Natural soy wax, 100%" arrive as two unrelated strings.
 *
 * EVERY FIELD IS OPTIONAL, AND THE ZONE DISAPPEARS RATHER THAN SHOWING BLANKS
 *
 * §12.1 writes this row for candles, but the same zone carries a teddy's fill
 * and a t-shirt's fabric. A teddy has no burn time, and a row reading
 * "Burn time —" is worse than no row: it reads as missing data on a page whose
 * job is to justify a premium. So each field renders only when present, and the
 * whole zone returns null when none are.
 *
 * THE INTENSITY INDICATOR IS NOT FIVE COLOURED DOTS
 *
 * §5.5 — never signal with colour alone. The dots are `aria-hidden` decoration
 * over a real "4 of 5" string, so the information survives being unable to
 * distinguish a filled dot from an empty one.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface SpecificationsProps {
  readonly specifications: Specifications;
}

interface Row {
  readonly term: string;
  readonly value: React.ReactNode;
}

function IntensityIndicator({ value }: { readonly value: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span>{value} of 5</span>
      <span aria-hidden="true" className="inline-flex gap-1">
        {[1, 2, 3, 4, 5].map((step) => (
          <span
            key={step}
            className={
              step <= value
                ? 'size-2 rounded-full bg-brand-amber-deep'
                : 'size-2 rounded-full bg-border-subtle'
            }
          />
        ))}
      </span>
    </span>
  );
}

export function Specifications({ specifications }: SpecificationsProps) {
  const { notes, intensity, burnTimeHours, wax, wick, dimensions, weightGrams, extra } =
    specifications;

  const rows: Row[] = [];

  if (notes !== undefined) {
    // Three rows rather than one, because top/heart/base is how fragrance is
    // read — collapsing them to a comma-separated list loses the structure that
    // makes the description mean something to someone who buys scent.
    rows.push({ term: 'Top notes', value: notes.top.join(', ') });
    rows.push({ term: 'Heart notes', value: notes.heart.join(', ') });
    rows.push({ term: 'Base notes', value: notes.base.join(', ') });
  }
  if (intensity !== undefined) {
    rows.push({ term: 'Intensity', value: <IntensityIndicator value={intensity} /> });
  }
  if (burnTimeHours !== undefined) {
    rows.push({ term: 'Burn time', value: `About ${burnTimeHours} hours` });
  }
  if (wax !== undefined) rows.push({ term: 'Wax', value: wax });
  if (wick !== undefined) rows.push({ term: 'Wick', value: wick });
  if (dimensions !== undefined) rows.push({ term: 'Dimensions', value: dimensions });
  if (weightGrams !== undefined) rows.push({ term: 'Weight', value: `${weightGrams} g` });
  for (const item of extra ?? []) {
    rows.push({ term: item.label, value: item.value });
  }

  if (rows.length === 0) {
    return null;
  }

  return (
    <ZoneSection id="scent-detail" heading="The detail">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {rows.map((row) => (
          <div key={row.term} className="contents">
            <dt className="font-body text-body-sm text-text-muted">{row.term}</dt>
            <dd className="mb-2 font-body text-body-md text-text-body sm:mb-0">{row.value}</dd>
          </div>
        ))}
      </dl>
    </ZoneSection>
  );
}
