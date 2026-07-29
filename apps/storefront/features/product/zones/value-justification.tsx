import type { ValueJustification } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 10 — Why it costs what it costs (§12.1).
 *
 * "One short block on materials, batch size, and hours of burn. Justifies the
 *  premium instead of hoping the photography does it alone."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ZONE ANSWERS §12'S FOURTH QUESTION, THE ONE NOBODY ASKS OUT LOUD
 *
 * §12 lists it plainly: "Why is it worth more than the ₹399 candle in a
 * supermarket?" A visitor does not type that into a search box, and they do not
 * email to ask. They compare, decide it is expensive, and leave — and nothing in
 * the analytics distinguishes that from indifference.
 *
 * THREE NAMED CLAIMS, NOT A PARAGRAPH ABOUT CRAFTSMANSHIP
 *
 * The view model splits materials, batch size and hours of use into separate
 * fields rather than one prose block, and the reason is what happens to prose:
 * it becomes "lovingly handcrafted with the finest ingredients", which makes no
 * checkable claim and so justifies no premium. Three fields force three
 * specifics — soy not paraffin, twenty-four not ten thousand, forty-five hours
 * not "long-lasting".
 *
 * The closing `summary` is the only place a sentence of voice is allowed, and it
 * comes last so it lands on facts already stated rather than instead of them.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface ValueJustificationProps {
  readonly value: ValueJustification;
}

const CLAIMS: readonly {
  readonly key: keyof Omit<ValueJustification, 'summary'>;
  readonly term: string;
}[] = [
  { key: 'materials', term: 'What it is made of' },
  { key: 'batchSize', term: 'How it is made' },
  { key: 'hoursOfUse', term: 'What you get' },
];

export function ValueJustificationZone({ value }: ValueJustificationProps) {
  return (
    <ZoneSection id="why-it-costs-what-it-costs" heading="Why it costs what it costs">
      <div className="flex flex-col gap-4 rounded-md bg-surface-card p-4 shadow-rest">
        <dl className="flex flex-col gap-3">
          {CLAIMS.map((claim) => (
            <div key={claim.key}>
              <dt className="font-body text-body-sm text-text-muted">{claim.term}</dt>
              <dd className="font-body text-body-md text-text-body">{value[claim.key]}</dd>
            </div>
          ))}
        </dl>

        <p className="font-body text-body-md text-text-heading">{value.summary}</p>
      </div>
    </ZoneSection>
  );
}
