import type { Metadata } from 'next';

import { Button } from '@tmm/ui/button';

import { CONTACT_CHANNELS } from '@/lib/content/contact-channels.ts';

/**
 * Crochet, gift hampers and bulk orders.
 *
 * The owner sells these by message and has not published prices, so this page
 * names the ranges and hands over to Instagram. It carries no price and no
 * photograph until there is a real one of each; a range then moves into the
 * catalogue and becomes an ordinary product page.
 */
export const metadata: Metadata = {
  title: 'Crochet, gift hampers and custom orders',
  description:
    'Handmade crochet, gift hampers, custom candles and bulk orders from The Muse Studio in Mumbai. Message @thee_muse_studio for designs and a quote.',
  alternates: { canonical: '/custom-orders' },
};

interface Range {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
  /** Pieces seen on the brand's own Instagram. `reel` links to the post that shows it. */
  readonly pieces: readonly { readonly label: string; readonly reel?: string }[];
}

const RANGES: readonly Range[] = [
  {
    id: 'crochet',
    heading: 'Handmade crochet',
    body: 'Soft toys, flowers and charms, made stitch by stitch. Tell us the colours you like.',
    pieces: [
      { label: 'Crochet puppy', reel: 'DdjWe_5hpYx' },
      { label: 'Crochet rose bouquet', reel: 'DdbmY5Wtlc6' },
      { label: 'Cherry charm with pearls', reel: 'DdbmY5Wtlc6' },
    ],
  },
  {
    id: 'hampers',
    heading: 'Gift hampers',
    body: 'Candles, crochet and small treats put together in one box, for birthdays, Raksha Bandhan or just because. Share the occasion, your budget and the date you need it.',
    pieces: [],
  },
  {
    id: 'custom',
    heading: 'More candles, and custom colours',
    body: 'These are on our Instagram and not in the shop yet. You can also ask for a colour, a scent or your own wording on any candle.',
    pieces: [
      { label: 'Flower candles in patterned tins', reel: 'DePBMjvhN87' },
      { label: 'Loose daisy candles', reel: 'Dd5zUlThYJJ' },
      { label: 'Carved pillar candles' },
      { label: 'Red lotus candle' },
      { label: 'Lady bust with flowers in her hair' },
      { label: 'Teddy bear candles in more colours' },
    ],
  },
  {
    id: 'bulk',
    heading: 'Bulk orders',
    body: 'Favours and gifts in quantity, for weddings, festivals and teams. Message early: everything is made by hand.',
    pieces: [],
  },
];

const STEPS = [
  'Message us with what you would like, the quantity and the date.',
  'We reply with designs, a price and how long it will take.',
  'Once you confirm and pay by UPI, we start making it.',
] as const;

export default function CustomOrdersPage() {
  const { instagram, email } = CONTACT_CHANNELS;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="max-w-[60ch]">
        <h1 className="font-display text-display-md text-text-heading">
          Crochet, hampers and custom orders
        </h1>
        <p className="mt-3 font-body text-body-lg text-text-body">
          These are made on request, so there is no fixed price list. Send us a message and we will
          work it out with you.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a href={instagram.href} className="rounded-md outline-none">
            <Button variant="primary" size="lg">
              {instagram.action}
            </Button>
          </a>
          <a
            href={`${email.href}?subject=${encodeURIComponent('Custom order enquiry')}`}
            className="rounded-md outline-none"
          >
            <Button variant="secondary" size="lg">
              {email.action}
            </Button>
          </a>
        </div>
      </div>

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        {RANGES.map((range) => (
          <section
            key={range.id}
            id={range.id}
            className="scroll-mt-24 rounded-md border border-border-subtle bg-surface-card p-6"
          >
            <h2 className="font-display text-heading-md text-text-heading">{range.heading}</h2>
            <p className="mt-2 font-body text-body-md text-text-body">{range.body}</p>
            {range.pieces.length === 0 ? null : (
              <ul className="mt-4 flex list-disc flex-col gap-1 pl-5 font-body text-body-md text-text-body">
                {range.pieces.map((piece) => (
                  <li key={piece.label}>
                    {piece.reel === undefined ? (
                      piece.label
                    ) : (
                      <a
                        href={`https://www.instagram.com/reel/${piece.reel}/`}
                        className="underline underline-offset-4"
                      >
                        {piece.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <section className="mt-12 max-w-[60ch]">
        <h2 className="font-display text-heading-md text-text-heading">How it works</h2>
        <ol className="mt-4 flex list-decimal flex-col gap-2 pl-5 font-body text-body-md text-text-body">
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-6 font-body text-body-sm text-text-muted">
          See recent work on{' '}
          <a href={instagram.profileHref} className="underline underline-offset-4">
            {instagram.handle}
          </a>
          .
        </p>
      </section>
    </div>
  );
}
