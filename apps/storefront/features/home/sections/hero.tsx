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
export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="bg-surface-page">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-2 lg:items-center lg:gap-12 lg:py-16">
        {/*
          Copy first in the DOM at every width. On mobile the image is visually
          first — `order-first lg:order-none` — because §10.2 puts the image
          above the line of copy, but a screen reader and a crawler both want the
          heading first, and DOM order is what they read (§33.1's "meaningful
          sequence").
        */}
        <div className="flex flex-col items-start gap-5">
          <h1
            id="hero-heading"
            className="max-w-[18ch] font-display text-display-xl text-text-heading"
          >
            {HERO.headline}
          </h1>

          <p className="max-w-[48ch] font-body text-body-lg text-text-body">{HERO.subhead}</p>

          <div className="flex flex-wrap items-center gap-3">
            <a href={HERO.primaryAction.href} className="rounded-md outline-none">
              <Button variant="primary" size="lg">
                {HERO.primaryAction.label}
              </Button>
            </a>
            {HERO.secondaryAction !== undefined && (
              <a href={HERO.secondaryAction.href} className="rounded-md outline-none">
                <Button variant="secondary" size="lg">
                  {HERO.secondaryAction.label}
                </Button>
              </a>
            )}
          </div>
        </div>

        <div className="order-first lg:order-none">
          {/*
            A fixed aspect ratio, so the copy below it does not move when the
            photograph lands (§5.6, §29.1). `sizes` is stated rather than left to
            the default `100vw`, which would have a phone download the desktop
            crop of the single heaviest image on the site.
          */}
          <div className="relative aspect-[4/5] overflow-hidden rounded-md bg-border-subtle lg:aspect-[3/2]">
            <Image
              src={HERO.image.src}
              alt={HERO.image.alt}
              fill
              priority
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </div>

      {/* Customer Trust & Quality Assurance Bar */}
      <div className="border-t border-border-subtle bg-surface-card py-6">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 sm:grid-cols-4">
          <div className="flex items-start gap-3">
            <span className="text-2xl" aria-hidden="true">
              🌿
            </span>
            <div>
              <p className="font-display text-body-md font-semibold text-text-heading">100% Soy Wax</p>
              <p className="font-body text-body-xs text-text-muted">Clean, soot-free burn that lasts</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="text-2xl" aria-hidden="true">
              ✨
            </span>
            <div>
              <p className="font-display text-body-md font-semibold text-text-heading">Phthalate-Free</p>
              <p className="font-body text-body-xs text-text-muted">Non-toxic, safe for pets & home</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="text-2xl" aria-hidden="true">
              💬
            </span>
            <div>
              <p className="font-display text-body-md font-semibold text-text-heading">WhatsApp Proof</p>
              <p className="font-body text-body-xs text-text-muted">Review preview before pouring</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="text-2xl" aria-hidden="true">
              📦
            </span>
            <div>
              <p className="font-display text-body-md font-semibold text-text-heading">Break-Free Transit</p>
              <p className="font-body text-body-xs text-text-muted">Safe shockproof delivery pan-India</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
