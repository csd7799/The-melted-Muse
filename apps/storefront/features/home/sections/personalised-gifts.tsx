import Image from 'next/image';

import { Button } from '@tmm/ui/button';
import { ImageSlot } from '@tmm/ui/image-slot';

import { PERSONALISED } from '../content.ts';

import { HomeSection } from './home-section.tsx';

/**
 * Section 6 — personalised gifts (§10.1).
 *
 * "The differentiator, shown as **real customer results** rather than as a
 * category tile. Should not sit below the fold on desktop."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "REAL CUSTOMER RESULTS" IS A CONSTRAINT ON THE PHOTOGRAPH, NOT ON THE LAYOUT
 *
 * A rendered mock-up of a name on a jar is a category tile with a name on it —
 * exactly what §10.1 rules out — and it is also a claim about a product that has
 * not been made. §7.1's photography rules and §6.1's "no manufactured" rule both
 * land on the same answer: this slot takes a photograph of finished work.
 *
 * The alt text describes a real piece for the same reason, and it is written to
 * be checkable: if the photograph is ever swapped for a render, the alt text
 * stops being true and a reviewer can see it.
 *
 * "SHOULD NOT SIT BELOW THE FOLD ON DESKTOP" is a placement instruction, and
 * placement is `section-order.ts`'s business — position 6 or 7 in both orders,
 * which on a desktop viewport is above the second fold. Recorded here because it
 * is the kind of constraint that is silently broken by inserting one section
 * above it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function PersonalisedGifts() {
  return (
    <HomeSection id="personalised-gifts" heading={PERSONALISED.heading}>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-10">
        <div className="flex flex-col items-start gap-5 lg:order-last">
          <p className="max-w-[50ch] font-body text-body-lg text-text-body">{PERSONALISED.body}</p>
          <a href={PERSONALISED.action.href} className="rounded-md outline-none">
            <Button variant="secondary">{PERSONALISED.action.label}</Button>
          </a>
        </div>

        <ImageSlot ratio="editorialHero" radius="md">
          <Image
            src={PERSONALISED.image.src}
            alt={PERSONALISED.image.alt}
            fill
            loading="lazy"
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
          />
        </ImageSlot>
      </div>
    </HomeSection>
  );
}
