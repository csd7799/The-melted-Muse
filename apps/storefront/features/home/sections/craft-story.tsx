import { CRAFT_STORY } from '../content.ts';

import { HomeSection } from './home-section.tsx';

/**
 * "Made by hand — the craft story" (§10.1 section 9, §10.1a section 3).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SECTION THE WHOLE §10.1a ARGUMENT IS ABOUT
 *
 * §10.1a moves this from ninth to third and says why: "a visitor meets three
 * rows of product before learning who made any of it". It also states the cost
 * — "moving the story above bestsellers delays the first product link by roughly
 * one screen on mobile, and for a visitor who arrived from a paid ad with
 * intent, that is a real conversion cost" — and then gives the resolution:
 * build both, settle it with data.
 *
 * Which position it occupies is `section-order.ts`'s business. What this
 * component must be is the same in either: **short**.
 *
 * §10.1a: "one workshop image, two sentences, one link to the founder story. It
 * must stay short: **this is a doorway, not the About page.**" A section that
 * grows to four paragraphs in position 3 is the version that makes §10.1a's
 * conversion cost real, and it does so without anyone deciding to.
 *
 * IT LOADS LAZILY, EVEN AT POSITION 3
 *
 * §10.2: "every section below the fold loads lazily." At position 3 on a desktop
 * this photograph may be near the fold, and it still must not compete with the
 * hero for the LCP — one `priority` image per page is the rule that keeps a
 * priority meaningful.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function CraftStory() {
  return (
    <HomeSection id="craft-story" heading={CRAFT_STORY.heading}>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-10">
        {/* Plays on request: no autoplay, and nothing is downloaded until then. */}
        <video
          controls
          loop
          muted
          playsInline
          preload="none"
          poster="/video/muse-studio-film.jpg"
          width={864}
          height={1080}
          aria-label="A short silent film of The Muse Studio’s candles"
          className="mx-auto h-auto w-full max-w-md rounded-md"
        >
          <source src="/video/muse-studio-film.mp4" type="video/mp4" />
        </video>

        <div className="flex flex-col items-start gap-4">
          <p className="max-w-[55ch] font-body text-body-lg text-text-body">{CRAFT_STORY.body}</p>
          <a
            href={CRAFT_STORY.link.href}
            className={
              'inline-flex min-h-[var(--tmm-target-recommended)] items-center rounded-md ' +
              'font-body text-body-md text-text-heading underline underline-offset-4 ' +
              'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep ' +
              'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page'
            }
          >
            {CRAFT_STORY.link.label}
            <span aria-hidden="true"> →</span>
          </a>
        </div>
      </div>
    </HomeSection>
  );
}
