import type { Metadata } from 'next';
import Image from 'next/image';

import { Button } from '@tmm/ui/button';
import { ImageSlot } from '@tmm/ui/image-slot';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';
import { shopPath } from '@/lib/url/routes.ts';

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
    'The Muse Studio, formerly The Melted Muse, makes hand-poured candles, handmade crochet and gift hampers in Mumbai. Made by hand, chosen by heart.',
  alternates: { canonical: '/about' },
};

const VALUES: readonly { readonly heading: string; readonly body: string }[] = [
  {
    heading: 'Made after you order, not before',
    body: 'Each piece is made for the person who ordered it. It takes a little longer, and it is why you can ask for a colour, a scent or a name.',
  },
  {
    heading: 'We say what things are',
    body: 'Where a candle uses gel wax as well as soy, the product page says so. If something cannot be made in time, we tell you before you pay.',
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-[70ch] px-4 py-10">
      <h1 className="font-display text-display-lg text-text-heading">
        Made by hand, chosen by heart
      </h1>

      <p className="mt-5 font-body text-body-lg text-text-body">
        The Muse Studio is a small handmade brand in Mumbai. If you knew us as The Melted Muse, you
        are in the right place: the name is new, and there is more to choose from.
      </p>

      <p className="mt-4 font-body text-body-md text-text-body">
        We still pour every candle by hand: sculpted florals, bubble cubes, festive modak and
        motichoor, and hearts that carry your own words. Alongside them we now make{' '}
        <a href="/custom-orders#crochet" className="underline underline-offset-4">crochet</a> and{' '}
        <a href="/custom-orders#hampers" className="underline underline-offset-4">gift hampers</a>.
      </p>

      {/*
        §9.2's "craft and process photography". The image is at the section it
        belongs to rather than as a decorative header, because it is evidence
        rather than decoration — §10.2's argument for replacing a claims strip
        with the craft story only works if the story is shown.
      */}
      <section id="craft" className="mt-12 scroll-mt-8">
        <h2 className="font-display text-heading-md text-text-heading">Craft and process</h2>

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
          Pieces are made to order in small batches. Wax is poured by hand, and flowers, pearls, foil
          and lettering are set in place one at a time, so no two are quite identical.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-heading-md text-text-heading">What we hold to</h2>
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
          <a href={shopPath()} className="rounded-md outline-none">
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
