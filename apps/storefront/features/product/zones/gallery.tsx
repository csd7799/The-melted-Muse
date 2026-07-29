'use client';

import Image from 'next/image';
import { useState } from 'react';

import type { ProductImage } from '@/lib/catalogue/product-view.ts';

import { ZoneSection } from './zone-section.tsx';

/**
 * Zone 1 — Gallery (§12.1).
 *
 * "Six-plus images, hover and pinch zoom, lifestyle first, scale reference,
 *  video clip. Fixed aspect ratio to prevent layout shift."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS ZONE OWNS THE PAGE'S LCP, WHICH DECIDES EVERY CHOICE BELOW
 *
 * The primary image is the largest element above the fold, so it is the Largest
 * Contentful Paint element and §29.2's budget is mostly this one request.
 * Therefore:
 *
 *   - `priority` on the first image only. Marking all six defeats the point —
 *     six preloads compete for the same bandwidth and the LCP arrives later
 *     than with none.
 *   - The frame's aspect ratio is fixed by a §5.6 token, on the wrapper, so the
 *     box exists before any byte arrives. That is §29.1's CLS budget met
 *     structurally rather than by hoping the image is fast.
 *   - `sizes` is stated. Without it `fill` requests a full-viewport-width image
 *     for a half-width column on desktop, which is the most common way a
 *     Lighthouse image budget is blown.
 *   - No motion on the primary image. §5.3a: never animate the LCP element.
 *
 * LIFESTYLE FIRST IS ENFORCED, NOT ASSUMED
 *
 * §12.1 says lifestyle first and §7.1 makes all five shots mandatory before a
 * product can go live, but neither guarantees the order they arrive in from the
 * catalogue. Sorting here means a product whose photographer uploaded the
 * packshot first still opens on the lifestyle shot.
 *
 * WHAT IS DELIBERATELY NOT BUILT YET
 *
 * Pinch zoom is native — the root layout refuses to set `maximum-scale`, which
 * is what actually preserves it (WCAG 1.4.4). Hover zoom is a desktop-only
 * enhancement and is left for E3's polish pass rather than stubbed, because a
 * half-working zoom is worse than none.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * §12.1's "lifestyle first". The rest follow §7.1's own order.
 *
 * Sorting here as well as in the adapter is not redundant: the adapter orders
 * what arrives from the store API, and this zone is also handed galleries from
 * the fixture and, later, from anywhere else. The zone owns its own contract.
 */
const KIND_ORDER: readonly ProductImage['kind'][] = [
  'hero_lifestyle',
  'packaging_gift',
  'clean_product',
  'texture_closeup',
  'scale_reference',
  'brand_edit',
];

function lifestyleFirst(images: readonly ProductImage[]): readonly ProductImage[] {
  const rank = (kind: ProductImage['kind']): number => {
    const index = KIND_ORDER.indexOf(kind);
    return index === -1 ? KIND_ORDER.length : index;
  };
  return [...images].sort((a, b) => rank(a.kind) - rank(b.kind));
}

/**
 * Human wording for the thumbnail's accessible name.
 *
 * §7.1's identifiers are warehouse language. "texture_closeup" is precise and
 * means nothing read aloud, so each maps to a phrase describing what the
 * customer will see (§33.2).
 */
const KIND_LABEL: Readonly<Record<ProductImage['kind'], string>> = {
  hero_lifestyle: 'In a room',
  packaging_gift: 'Gift packaging',
  clean_product: 'On its own',
  texture_closeup: 'Close up',
  scale_reference: 'Held in a hand',
  brand_edit: 'Styled',
};

export interface GalleryProps {
  readonly images: readonly ProductImage[];
  readonly productName: string;
  readonly videoSrc?: string;
}

export function Gallery({ images, productName, videoSrc }: GalleryProps) {
  const ordered = lifestyleFirst(images);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = ordered[activeIndex] ?? ordered[0];

  if (active === undefined) {
    /*
     * §5.6 — "a product without a lifestyle shot must still render correctly
     * rather than collapsing". §7.1's publish gate should make this unreachable
     * in production; it is handled anyway, because a zone that throws takes the
     * whole page with it and the gate is enforced elsewhere.
     */
    return (
      <ZoneSection id="gallery" heading="Product images" headingHidden>
        <div className="aspect-gallery-primary w-full rounded-md bg-border-subtle" />
      </ZoneSection>
    );
  }

  return (
    <ZoneSection id="gallery" heading="Product images" headingHidden>
      <div className="flex flex-col gap-3">
        <div className="relative aspect-gallery-primary w-full overflow-hidden rounded-md bg-border-subtle">
          <Image
            src={active.src}
            alt={active.alt}
            fill
            /* Full width on mobile, roughly half the grid on desktop. */
            sizes="(min-width: 1024px) 50vw, 100vw"
            priority={activeIndex === 0}
            className="object-cover"
          />
        </div>

        {/*
          A tablist, because that is what it is: one panel above, several
          controls below. Radio semantics would announce "1 of 5" but not that
          selecting one changes the region above it.
        */}
        <div role="tablist" aria-label={`${productName} images`} className="flex flex-wrap gap-2">
          {ordered.map((image, index) => (
            <button
              key={image.src}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              /* C4's 44px floor applies to a thumbnail as much as to a button. */
              className={[
                'relative aspect-gallery-secondary w-16 overflow-hidden rounded-md',
                'min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)]',
                'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
                'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
                index === activeIndex ? 'ring-2 ring-brand-amber-deep' : 'ring-1 ring-border-subtle',
              ].join(' ')}
              onClick={() => setActiveIndex(index)}
            >
              <Image
                src={image.src}
                alt={KIND_LABEL[image.kind]}
                fill
                sizes="64px"
                className="object-cover"
              />
            </button>
          ))}
        </div>

        {videoSrc === undefined ? null : (
          <video
            src={videoSrc}
            controls
            /* No autoplay: §5.3a's motion rules, and an autoplaying video is a
               WCAG 2.2.2 problem the moment it runs longer than five seconds. */
            preload="none"
            className="aspect-gallery-primary w-full rounded-md"
          >
            <track kind="captions" />
          </video>
        )}
      </div>
    </ZoneSection>
  );
}
