import type { Metadata } from 'next';
import Image from 'next/image';

import { Button } from '@tmm/ui/button';
import { ImageSlot } from '@tmm/ui/image-slot';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { collectionPath } from '@/lib/url/routes.ts';

/**
 * `/about` — §9.2's "About / Our story".
 *
 * "Emotional connection and trust. Founder story, craft and process
 * photography, values, workshop."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE PAGE, NOT TWO — WHICH IS WHY THE CRAFT SECTION HAS AN ANCHOR
 *
 * §9.1's menu lists "About" and "Craft and process" as separate entries, and
 * §9.2's inventory has one row covering both. The inventory wins: two pages
 * competing for the same search term is §25.3's problem, and the craft story is
 * a *section* of a story rather than a story of its own. `#craft` is what the
 * menu points at, and it is a stable anchor for that reason.
 *
 * §10.1a's CRAFT SECTION IS THE DOORWAY; THIS IS THE ROOM
 *
 * The homepage carries "one workshop image, two sentences, one link" and §10.1a
 * is explicit that it "must stay short: this is a doorway, not the About page."
 * This is the page it opens onto, so the length that would be wrong there is
 * right here.
 *
 * WHAT IS NOT ON THIS PAGE, DELIBERATELY
 *
 * No "why choose us" bullet strip. §10.2 names it directly: "the same claims
 * made by everyone, believed by nobody. Replace it with the craft story and real
 * reviews, which prove the same thing." The values section below states what we
 * do rather than what we are like.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  About / Our story
 * @see §10.2 On "why choose us" strips
 * @see §6.1  No manufactured claims
 */

export const metadata: Metadata = {
  title: 'Our story',
  description:
    'The Muse Studio is a small workshop in Mumbai pouring soy candles by hand, in batches of twenty-four, with a name on the label. This is who makes them and how.',
  alternates: { canonical: '/about' },
};

const VALUES: readonly { readonly heading: string; readonly body: string }[] = [
  {
    heading: 'Made after you order, not before',
    body: 'Almost everything here is poured or printed once you have bought it. It is slower, and it is why a candle with your mother’s name on it is possible at all — and why nothing sits in a warehouse losing its scent.',
  },
  {
    heading: 'You see it before we make it',
    body: 'Every personalised order gets a proof: a photograph of your design on the actual product, before anything is poured. Nothing enters production until you have said yes to it.',
  },
  {
    heading: 'We say what things are',
    body: 'Soy wax, not "natural wax blend". Phthalate-free fragrance oils, with the load stated. Burn time measured rather than estimated. If a thing is out of stock the page says so instead of quietly taking the order.',
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-lg text-text-heading">
        A workshop in Mumbai, and twenty-four jars at a time
      </h1>

      <p className="mt-5 font-body text-body-lg text-text-body">
        The Muse Studio started because a gift that had somebody’s name on it was, in India in 2024,
        either mass-produced with a sticker or unaffordable. There was very little in between, and
        nothing that was both properly made and personal.
      </p>

      <p className="mt-4 font-body text-body-md text-text-body">
        So we make the in-between. Soy candles poured by hand in small batches, with the recipient’s
        name printed on the label, and a proof sent to you before anything is made. Teddy bears and
        t-shirts followed, for the occasions a candle does not cover.
      </p>

      {/*
        §9.2's "craft and process photography". The image is at the section it
        belongs to rather than as a decorative header, because it is evidence
        rather than decoration — §10.2's argument for replacing a claims strip
        with the craft story only works if the story is shown.
      */}
      <section id="craft" className="mt-12 scroll-mt-8">
        <h2 className="font-display text-heading-lg text-text-heading">Craft and process</h2>

        <div className="mt-5">
          <ImageSlot ratio="editorialHero" radius="md">
            <Image
              src="/products/flower-embedded-candle-pair.jpg"
              alt="Four daisy candles from one batch, each a white wax flower set into a ribbed pot in yellow, pink and coral, three of them lit."
              fill
              loading="lazy"
              sizes="(min-width: 768px) 70ch, 100vw"
              className="object-cover"
            />
          </ImageSlot>
        </div>

        <p className="mt-5 font-body text-body-md text-text-body">
          A batch is twenty-four jars. The wax is melted to 85°C, the fragrance added at 65°C so the
          oils bind rather than evaporate, and the jars are poured at 55°C — pour hotter and the wax
          pulls away from the glass as it cools, which is the frosted ring you see on a cheap candle.
        </p>

        <p className="mt-4 font-body text-body-md text-text-body">
          Each jar then rests for forty-eight hours before its wick is trimmed and its label applied.
          That resting period is the single biggest difference between a candle that burns evenly and
          one that tunnels, and it is also the reason we cannot make one in an afternoon.
        </p>

        <p className="mt-4 font-body text-body-md text-text-body">
          Labels are printed here, on the same day the jar is filled, from the proof you approved.
          One person checks every jar against its proof before it is boxed.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-heading-lg text-text-heading">What we hold to</h2>
        <dl className="mt-5 flex flex-col gap-6">
          {VALUES.map((value) => (
            <div key={value.heading}>
              <dt className="font-display text-heading-sm text-text-heading">{value.heading}</dt>
              <dd className="mt-1 font-body text-body-md text-text-body">{value.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-12 border-t border-border-subtle pt-8">
        <h2 className="font-display text-heading-md text-text-heading">Come and find us</h2>
        <p className="mt-3 font-body text-body-md text-text-body">
          {CONTACT_CHANNELS.postal.lines.join(', ')}. {CONTACT_CHANNELS.postal.note}{' '}
          {CONTACT_CHANNELS.whatsapp.href !== undefined
            ? `The fastest way to reach a person is WhatsApp — ${CONTACT_CHANNELS.whatsapp.availability.toLowerCase()}`
            : `Write to us at ${CONTACT_CHANNELS.email.address} — ${CONTACT_CHANNELS.email.availability.toLowerCase()}`}
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <a href={collectionPath('personalised-candles')} className="rounded-md outline-none">
            <Button variant="primary">See what we make</Button>
          </a>
          <a href="/contact" className="rounded-md outline-none">
            <Button variant="secondary">Contact us</Button>
          </a>
        </div>
      </section>
    </div>
  );
}
