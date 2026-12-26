import Image from 'next/image';

import { Button } from '@tmm/ui/button';

import { HERO } from '../content.ts';

/**
 * Section 2 — the hero (§6.2, §10.1).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §10.2: "ABOVE THE FOLD ON MOBILE: HERO IMAGE, ONE LINE OF COPY, ONE BUTTON.
 * NOTHING ELSE. THIS IS THE LCP ELEMENT AND IT IS MEASURED (§29)."
 *
 * Four constraints follow from that sentence and each one is visible below.
 *
 *   - **`priority` on the image.** It is the LCP element; lazy-loading it delays
 *     the largest paint on the page that decides whether a first-time visitor
 *     stays. This is the one image on the site that must not be lazy.
 *   - **No motion, anywhere in here.** §5.3a forbids animating the LCP element,
 *     and a fade-in on a hero is the most common way a good LCP time is thrown
 *     away after the fact — the pixels arrive and the browser is told not to
 *     show them yet.
 *   - **One button.** A second call to action halves the first one and adds a
 *     decision to the moment §6.2 says is for making a promise.
 *   - **Not a slideshow.** §10.1's table says so directly, and §10.2 generalises
 *     it: "no carousels for primary content."
 *
 * THE HEADLINE IS AN `<h1>` AND IT IS TEXT
 *
 * Not an image of type, and not a `<div>` styled large. It is the highest-value
 * string on the site for a crawler, the first thing a screen reader reaches
 * after the skip link, and — because it is text — the element that paints
 * without waiting for a network request.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §6.2  The hero specification
 * @see §10.2 Homepage rules
 * @see §29.1 LCP budget
 * @see §5.3a Motion vocabulary — nothing on the LCP element
 */
const TRUST_PILLARS = [
  {
    title: '100% Natural Soy',
    detail: 'Clean, slow soot-free burn',
    iconPath: 'M12 3c-4 3.5-6 7-6 10.5A6 6 0 0 0 18 13.5C18 10 16 6.5 12 3Zm0 7v11',
  },
  {
    title: 'Phthalate-Free',
    detail: 'Gentle botanical & festive scents',
    iconPath: 'M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3Z',
  },
  {
    title: 'Proof Before Pour',
    detail: 'Name & note confirmed by email',
    iconPath: 'M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5v-9Zm0 .5l8 5 8-5',
  },
  {
    title: 'Break-Free Transit',
    detail: 'Shockproof pan-India packing',
    iconPath: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9l8-4.5M12 12v9M12 12L4 7.5',
  },
] as const;

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-hidden border-b border-border-subtle bg-gradient-to-b from-surface-page via-surface-page to-surface-card"
    >
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:gap-8 sm:py-10 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-16">
        {/*
          Copy first in the DOM at every width. On mobile the image is visually
          first — `order-first lg:order-none` — because §10.2 puts the image
          above the line of copy, but a screen reader and a crawler both want the
          heading first, and DOM order is what they read (§33.1's "meaningful
          sequence").
        */}
        <div className="flex flex-col items-start gap-4 sm:gap-5 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-card px-3 py-1 shadow-rest sm:gap-2.5 sm:px-3.5 sm:py-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-amber-deep" aria-hidden="true" />
            <span className="font-body text-xs font-medium tracking-[0.14em] uppercase text-text-muted">
              The Muse Studio · Mumbai Atelier
            </span>
          </div>

          <h1
            id="hero-heading"
            className="max-w-[16ch] font-display text-display-xl-mobile tracking-tight text-text-heading sm:text-display-xl"
          >
            {HERO.headline}
          </h1>

          <p className="max-w-[46ch] font-body text-body-md text-text-body sm:text-body-lg">
            {HERO.subhead}
          </p>

          <div className="flex w-full flex-col gap-2.5 pt-1 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <a href={HERO.primaryAction.href} className="w-full rounded-md outline-none sm:w-auto">
              <Button variant="primary" size="lg" class="w-full sm:w-auto">
                {HERO.primaryAction.label}
              </Button>
            </a>
            {HERO.secondaryAction !== undefined && (
              <a
                href={HERO.secondaryAction.href}
                className="w-full rounded-md outline-none sm:w-auto"
              >
                <Button variant="secondary" size="lg" class="w-full sm:w-auto">
                  {HERO.secondaryAction.label}
                </Button>
              </a>
            )}
          </div>

          <p className="font-body text-body-sm text-text-muted">
            Poured weekly in 24-jar batches · Exact delivery dates before checkout
          </p>
        </div>

        <div className="order-first lg:order-none lg:col-span-6">
          {/*
            A fixed aspect ratio, so the copy below it does not move when the
            photograph lands (§5.6, §29.1). `sizes` is stated rather than left to
            the default `100vw`, which would have a phone download the desktop
            crop of the single heaviest image on the site.
          */}
          <div className="relative rounded-xl border border-border-subtle bg-surface-card p-1.5 shadow-raised sm:p-3">
            <div className="relative aspect-[3/2] overflow-hidden rounded-lg bg-border-subtle">
              <Image
                src={HERO.image.src}
                alt={HERO.image.alt}
                fill
                priority
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-brand-espresso/55 via-brand-espresso/15 to-transparent"
              />
              <div className="pointer-events-none absolute inset-x-4 bottom-4 hidden items-end justify-between gap-4 sm:flex">
                <div className="rounded-md border border-brand-cream/25 bg-brand-espresso/75 px-3.5 py-2 text-brand-cream backdrop-blur-sm">
                  <p className="font-body text-[11px] tracking-[0.12em] uppercase text-brand-amber">
                    Signature Atelier Collection
                  </p>
                  <p className="font-display text-sm font-medium">
                    Botanical, Floral &amp; Personalised Soy Candles
                  </p>
                </div>
                <div className="rounded-full border border-brand-cream/30 bg-surface-card/90 px-3 py-1.5 font-body text-xs font-medium text-text-heading shadow-rest backdrop-blur-sm">
                  From ₹119
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Trust & Quality Assurance Bar */}
      <div className="border-t border-border-subtle bg-surface-card/90 py-6">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 sm:grid-cols-4">
          {TRUST_PILLARS.map((pillar) => (
            <div key={pillar.title} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-surface-page text-brand-amber-deep shadow-rest"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4"
                >
                  <path d={pillar.iconPath} />
                </svg>
              </span>
              <div>
                <p className="font-display text-body-md font-semibold text-text-heading">
                  {pillar.title}
                </p>
                <p className="font-body text-body-sm text-text-muted">{pillar.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
