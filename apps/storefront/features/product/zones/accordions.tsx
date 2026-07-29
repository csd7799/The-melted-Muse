'use client';

import { Accordion, type AccordionItem } from '@tmm/ui/accordion';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 13 — Accordions (§12.1).
 *
 * "Full description, shipping and returns, personalisation policy, materials."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DESCRIPTION PANEL OPENS BY DEFAULT; THE OTHER THREE DO NOT
 *
 * §25.1 needs the description in the initial HTML for indexing, and Radix
 * *unmounts* a closed panel rather than clipping it — which is the right call
 * for assistive technology and means a closed description is genuinely absent
 * from the document. Opening it by default keeps it in the payload and matches
 * what a reader wants: the description is the content, the other three are
 * references consulted on demand.
 *
 * `type="multiple"` because these are not alternatives. Someone comparing the
 * returns policy against the personalisation policy — which is precisely the
 * customer about to spend more on a personalised order — should not have the
 * first close when they open the second.
 *
 * WHY THE POLICY TEXT IS PRODUCT DATA RATHER THAN A SHARED CONSTANT
 *
 * Shipping and returns differ by product: a personalised candle cannot be
 * returned under §30.4 while a stocked one can, and a single site-wide policy
 * string would be wrong on roughly half the catalogue. §12.1 puts them on the
 * product for that reason, and the view model follows.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface AccordionsProps {
  readonly description: string;
  readonly shippingAndReturns?: string;
  readonly personalisationPolicy?: string;
  readonly materials?: string;
}

export function Accordions({
  description,
  shippingAndReturns,
  personalisationPolicy,
  materials,
}: AccordionsProps) {
  /*
   * A panel with nothing behind it is omitted rather than rendered empty. Only
   * the description is modelled in the catalogue today; the three policy fields
   * arrive with E10's content work. An "Shipping and returns" header that opens
   * onto blank space is worse than no header — it reads as a broken page on the
   * one zone a hesitant customer opens before paying.
   */
  const items: readonly AccordionItem[] = [
    { value: 'description', title: 'Full description', content: description },
    ...(shippingAndReturns === undefined
      ? []
      : [{ value: 'shipping', title: 'Shipping and returns', content: shippingAndReturns }]),
    ...(personalisationPolicy === undefined
      ? []
      : [
          {
            value: 'personalisation',
            title: 'Personalisation policy',
            content: personalisationPolicy,
          },
        ]),
    ...(materials === undefined
      ? []
      : [{ value: 'materials', title: 'Materials', content: materials }]),
  ];

  if (description === '' && items.length === 1) {
    return null;
  }

  return (
    <ZoneSection id="accordions" heading="More about this product">
      <Accordion
        items={items}
        type="multiple"
        defaultOpen={['description']}
        /* h3: the zone's own heading is the h2, so the triggers sit under it
           and the page outline stays linear (§33.1). */
        headingLevel={3}
      />
    </ZoneSection>
  );
}
