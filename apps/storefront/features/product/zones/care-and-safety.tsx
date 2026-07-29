import type { CareAndSafety } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 12 — Care and safety (§12.1).
 *
 * "First-burn instructions, trimming, safety warnings. Legally useful and
 *  genuinely reduces support volume."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ON THE PAGE AND NOT ONLY IN THE BOX
 *
 * §12.1 gives two reasons and both are load-bearing. *Legally useful*: §30.4's
 * consumer obligations are not satisfied by a card the customer finds after
 * paying. *Reduces support volume*: the single most common candle complaint is
 * tunnelling, it is caused by a short first burn, and it is preventable by one
 * sentence read before the first burn rather than after it.
 *
 * It is also why this zone is Phase 1 while a product FAQ is Phase 2. The FAQ
 * answers objections; this prevents a refund.
 *
 * THE WARNINGS ARE A DISTINCT BLOCK, NOT THE THIRD BULLET LIST
 *
 * "Trim the wick to 5 mm" and "never leave a burning candle unattended" are
 * different kinds of statement, and rendering them as one undifferentiated list
 * flattens the second into housekeeping. The warnings get their own subheading
 * and a `role="note"` region so they are reachable directly.
 *
 * No colour-only emphasis (§5.5): the heading says "Safety", so the meaning
 * survives a monochrome print, a colour-blind reader and a screen reader alike.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface CareAndSafetyProps {
  readonly care: CareAndSafety;
}

export function CareAndSafetyZone({ care }: CareAndSafetyProps) {
  const { firstUse, ongoing, warnings } = care;

  if (firstUse.length === 0 && ongoing.length === 0 && warnings.length === 0) {
    return null;
  }

  return (
    <ZoneSection id="care-and-safety" heading="Care and safety">
      <div className="flex flex-col gap-4">
        {firstUse.length === 0 ? null : (
          <div>
            <h3 className="font-display text-heading-sm text-text-heading">The first burn</h3>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 font-body text-body-md text-text-body">
              {firstUse.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {ongoing.length === 0 ? null : (
          <div>
            <h3 className="font-display text-heading-sm text-text-heading">Every burn after</h3>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 font-body text-body-md text-text-body">
              {ongoing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {warnings.length === 0 ? null : (
          <div
            role="note"
            aria-labelledby="care-and-safety-warnings"
            className="rounded-md border border-border-subtle bg-surface-card p-4"
          >
            <h3
              id="care-and-safety-warnings"
              className="font-display text-heading-sm text-text-heading"
            >
              Safety
            </h3>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 font-body text-body-md text-text-body">
              {warnings.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ZoneSection>
  );
}
