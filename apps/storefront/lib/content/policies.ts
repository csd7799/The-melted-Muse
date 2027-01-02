/**
 * §9.2's policy pages, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §30.4 MAKES THESE LEGAL DOCUMENTS, NOT MARKETING PAGES
 *
 * An Indian storefront must reach its cancellation, refund, shipping and privacy
 * policies from every page. That is why the footer carries them and why they are
 * Phase 1 in §9.2's inventory — not because a shop looks more complete with
 * them.
 *
 * THEY ARE STRUCTURED, NOT PROSE BLOBS
 *
 * Each policy is a list of titled sections, which buys three things a single
 * `<p>` of HTML does not: a table of contents a customer can scan, stable
 * anchors that a support message can link to ("see /refunds#personalised"), and
 * a `lastUpdated` per document that §30.3's consent versioning can point at.
 *
 * ONE CLAUSE HERE IS A RULING, NOT COPY
 *
 * DECISIONS.md **C7** resolved when a non-personalised order stops being
 * cancellable, and closes with: *"This must appear in the published cancellation
 * policy (§9.2) and at checkout."* The lifecycle package implements it, the
 * transition rows enforce it, and this file is where it becomes a promise the
 * customer can read. `policies.test.ts` asserts that it is still here — a
 * published policy that drifts from the state machine is worse than either one
 * alone, because the customer relies on the policy and the system obeys the code.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Page inventory — policy pages
 * @see §30.4 Consumer-facing legal requirements
 * @see DECISIONS.md C7 — cancellation closes at handover
 * @see packages/order-lifecycle — the machine that enforces it
 */

export interface PolicySection {
  /** Stable anchor. Referenced from support messages, so it does not change. */
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
}

export interface Policy {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  /** ISO date. A policy with no date is one nobody can tell has changed. */
  readonly lastUpdated: string;
  readonly sections: readonly PolicySection[];
}

/**
 * Cancellation and refunds — the C7 policy.
 *
 * The `handover` section is the ruling, in the customer's words. Every clause in
 * it corresponds to a transition row in `@tmm/order-lifecycle`:
 *
 *   in_production / remake / packed → cancelled   (non-personalised, allowed)
 *   shipped → cancelled                            (refused, `cancellation_window_closed`)
 *   in_production → cancelled                      (personalised, refused with §30.4's reason)
 *
 * The asymmetry — a plain candle cancellable while it is still in the building,
 * a personalised one not once it is being made — is stated rather than buried,
 * because it is the clause a customer will argue about and the one that has to
 * be defensible when they do.
 */
const REFUNDS: Policy = {
  slug: 'refunds',
  title: 'Cancellations and refunds',
  summary:
    'When you can cancel, what happens to your money, and why a personalised item is treated differently from a plain one.',
  lastUpdated: '2026-08-08',
  sections: [
    {
      id: 'before-production',
      heading: 'Before we start making it',
      paragraphs: [
        'You can cancel any order for a full refund at any point before we begin production. Message us and we will confirm the cancellation the same working day.',
        'For a personalised item, production begins when you approve the proof — not when you place the order. So you have from checkout until your approval, which is usually two to four days.',
      ],
    },
    {
      id: 'handover',
      heading: 'Once we have started',
      paragraphs: [
        /*
         * C7's ruling, in full and in plain words. "While the goods are in the
         * building they are still ours" is the reasoning DECISIONS.md gives, and
         * stating the reasoning is what makes the personalised exception below
         * read as a fact about the product rather than as a policy we prefer.
         */
        'For a stock item — a candle in one of our standard scents, a plain teddy — you can still cancel after we have started, right up until the parcel is handed to the courier. The refund is in full and the item goes back on the shelf. The line is drawn at handover rather than at the start of production, because until the parcel leaves us nothing has been lost that we cannot sell to someone else.',
        'Once a parcel has been handed to the courier we cannot cancel it. At that point it is a delivery, and the returns section below is what applies.',
        'A personalised item is different, and this is the one place we cannot be flexible. Once you approve the proof and we begin making it, it cannot be cancelled — an item with somebody’s name on it cannot be sold to anyone else, so a cancellation at that point is a total loss rather than a delay. This is why we do not start until you have approved a proof, and why we give you up to three rounds of changes before you do.',
      ],
    },
    {
      id: 'remakes',
      heading: 'If something arrives wrong',
      paragraphs: [
        'If a personalised item differs from the proof you approved, or arrives damaged, we remake it or refund it in full — your choice. Send us a photograph and we will not ask you to return it first.',
        'That applies to what you approved, not to what you meant. This is the reason the proof step exists: the approved proof is what we make from, and it is the record we both work to.',
      ],
    },
    {
      id: 'returns',
      heading: 'Returns',
      paragraphs: [
        'Unopened stock items can be returned within seven days of delivery. Once a candle has been lit we cannot resell it, so a burned candle is not returnable unless there is a fault.',
        'Personalised items cannot be returned, for the same reason they cannot be cancelled once made.',
      ],
    },
    {
      id: 'money',
      heading: 'How refunds are paid',
      paragraphs: [
        'Refunds go back to the method you paid with. UPI and card refunds usually appear within five to seven working days; the delay is at the bank’s end, not ours, and we will send you the reference the moment we raise it.',
        'For a cash-on-delivery order we will ask for bank details to make the transfer, and we will only ever ask for them through a message from the number you already have.',
      ],
    },
  ],
};

const SHIPPING: Policy = {
  slug: 'shipping',
  title: 'Shipping and delivery',
  summary:
    'Where we deliver, what it costs, how we work out the date we give you, and what happens at Diwali.',
  lastUpdated: '2026-08-08',
  sections: [
    {
      id: 'cost',
      heading: 'What it costs',
      paragraphs: [
        'Delivery is free on orders over ₹999, anywhere in India. Below that it is charged at cost and shown in your cart before you reach checkout — enter a pincode there and you will see both the cost and the date.',
      ],
    },
    {
      id: 'dates',
      heading: 'The date we give you',
      paragraphs: [
        /*
         * §12.2 — "a date, not a duration", and this page is where the promise
         * behind that date is written down. The mechanics matter to a customer
         * planning a birthday, so they are stated rather than summarised as
         * "3–5 days".
         */
        'We show a delivery date rather than a number of days, because a date is what you are actually planning around. It is worked out from four things: whether the item is in stock or made to order, how long production takes, how long the courier takes to your pincode, and our daily dispatch cut-off.',
        'For a personalised item the clock starts when you approve your proof, not when you order. Approving quickly is the single thing that moves the date.',
      ],
    },
    {
      id: 'festive',
      heading: 'Diwali and other festive weeks',
      paragraphs: [
        'Festive weeks have a cut-off date, published on the site and in our emails ahead of time. Orders placed after it will still be made, but we will not promise them before the festival — we would rather tell you that at checkout than apologise for it afterwards.',
      ],
    },
    {
      id: 'tracking',
      heading: 'Tracking',
      paragraphs: [
        'A tracking link is emailed and sent on WhatsApp the moment a parcel is handed to the courier. If tracking has not moved for two working days, message us — we chase couriers rather than asking you to.',
      ],
    },
  ],
};

const PRIVACY: Policy = {
  slug: 'privacy',
  title: 'Privacy',
  summary:
    'What we collect, why, how long we keep it, and what happens to a photograph you upload for a personalised item.',
  lastUpdated: '2026-08-08',
  sections: [
    {
      id: 'what',
      heading: 'What we collect',
      paragraphs: [
        'To fulfil an order: your name, email address, phone number and delivery address. To make a personalised item: the text and any image you supply. Nothing else is required to buy from us.',
        'We do not store your card details. This site does not take card payments: we send UPI details directly once your order is confirmed.',
      ],
    },
    {
      id: 'consent',
      heading: 'Marketing, separately',
      paragraphs: [
        /*
         * §30.3 — "three independent consents", stated to the customer as three
         * independent things. A privacy policy that says "we may contact you"
         * describes a single blanket permission the system deliberately does not
         * have.
         */
        'Order updates, proofs and invoices are part of the order, and we send them whether or not you have opted in to anything. Marketing emails and marketing messages on WhatsApp are two separate opt-ins, and you can withdraw either without affecting the other or your order updates.',
        'We record when each consent was given and what it said at the time, so we can always show you what you agreed to.',
      ],
    },
    {
      id: 'uploads',
      heading: 'Photographs you upload',
      paragraphs: [
        'An uploaded image is used to make your item and to produce your proof. It is scanned for malware, stripped of location and camera metadata, and stored separately from the version we print from.',
        'A design you never order is deleted after thirty days. A design attached to an order is kept as long as we need it to remake the item if something goes wrong, and no longer.',
      ],
    },
    {
      id: 'rights',
      heading: 'Asking us for your data, or asking us to delete it',
      paragraphs: [
        'Write to us and we will send you a copy of everything we hold about you, or delete it. Some records we are required to keep — a tax invoice, for instance — and we will tell you which those are rather than quietly keeping them.',
      ],
    },
  ],
};

const TERMS: Policy = {
  slug: 'terms',
  title: 'Terms of service',
  summary: 'The short version of what you can expect from us and what we ask in return.',
  lastUpdated: '2026-08-08',
  sections: [
    {
      id: 'orders',
      heading: 'Orders',
      paragraphs: [
        'An order is confirmed when payment succeeds. If an item turns out to be unavailable after you have paid — which is rare and is our error — we will tell you within one working day and refund you in full.',
        'Prices are shown in rupees and no tax is added at checkout. We are not currently registered for GST, so we cannot issue a GST invoice. We reserve the right to correct an obviously wrong price before an order is accepted, and we will always contact you rather than simply cancelling.',
      ],
    },
    {
      id: 'personalisation',
      heading: 'What you can put on a personalised item',
      paragraphs: [
        'You are responsible for the text and images you supply, and for having the right to use them. We will not print anything that infringes somebody else’s trade mark or copyright, or anything abusive, and we will refund you in full if we decline.',
        'We check every design before production. If we decline yours we will tell you why, not just that we did.',
      ],
    },
    {
      id: 'safety',
      heading: 'Candles are fire',
      paragraphs: [
        'Every candle ships with safety instructions and they are on each product page. Burn on a heat-resistant surface, never leave one unattended, keep away from children, pets and anything that catches, and stop when 10 mm of wax remains.',
      ],
    },
  ],
};

const PERSONALISATION: Policy = {
  slug: 'personalisation-policy',
  title: 'How personalisation works',
  summary:
    'The proof step, what you can change, how many rounds you get, and what happens if you do not reply.',
  lastUpdated: '2026-08-08',
  sections: [
    {
      id: 'proof',
      heading: 'Nothing is made until you approve it',
      paragraphs: [
        'After you order, we produce a proof — a photograph of your design on the actual product — and send it by email and WhatsApp. Production starts when you approve it, and not before.',
        'The link works without a login, on whichever phone you happen to be holding. It can be used once and it expires.',
      ],
    },
    {
      id: 'rounds',
      heading: 'Three rounds of changes',
      paragraphs: [
        'You can ask for changes up to three times. Beyond that we will call you, because at that point something has been misunderstood and a conversation fixes it faster than a fourth proof.',
      ],
    },
    {
      id: 'no-reply',
      heading: 'If you do not reply',
      paragraphs: [
        /*
         * ADR 0002 — the proof non-response ruling. Stated here because the
         * customer's delivery date depends on it and a policy that leaves it
         * unsaid is one that surprises them.
         */
        'We will remind you twice. If we still have not heard from you, your order waits rather than being made — we will not guess at an approval for something with a name on it. Your delivery date moves with your approval, so a proof left unanswered for a week is a delivery a week later.',
      ],
    },
    {
      id: 'limits',
      heading: 'What we can and cannot print',
      paragraphs: [
        'Each product page states its character limit, the fonts and colours available, and the minimum resolution for an uploaded image. These are physical limits of the printing method rather than preferences.',
        'Emoji cannot be printed. They do not exist in the fonts we license for commercial print, and a substitute would be a different character from the one you typed.',
      ],
    },
  ],
};

export const POLICIES: readonly Policy[] = Object.freeze([
  SHIPPING,
  REFUNDS,
  PRIVACY,
  TERMS,
  PERSONALISATION,
]);

export function policyBySlug(slug: string): Policy | undefined {
  return POLICIES.find((policy) => policy.slug === slug);
}
