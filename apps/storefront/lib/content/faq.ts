/**
 * §9.2's FAQ, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE QUESTIONS ARE THE ONES THAT BLOCK A FIRST PURCHASE
 *
 * §10.1's row 17 says exactly what an FAQ is for: it "answers the shipping and
 * personalisation questions that block first purchases". Not every question
 * anyone might have — the ones standing between a visitor and a first order,
 * which for this catalogue are: when will it arrive, what happens if the name is
 * wrong, and can I cancel.
 *
 * §16.1 names deadline risk as the number-one conversion barrier for a gifting
 * brand, so the delivery questions come first and answer with mechanism rather
 * than reassurance.
 *
 * EVERY ANSWER POINTS AT THE POLICY THAT GOVERNS IT
 *
 * An FAQ that paraphrases a policy is a second version of that policy, and the
 * two drift. So the answers are short and each carries a link to the document
 * that actually binds — which is also §25.3's internal linking, and the reason
 * `policies.ts` gives every section a stable anchor.
 *
 * §25.2 PUTS `FAQPage` MARKUP IN PHASE 2, AND THAT IS RESPECTED
 *
 * The structured data is not emitted. It is cheap to add and it is a
 * manual-action risk if the markup and the rendered answers diverge, which they
 * do the moment one is edited without the other — and this file exists precisely
 * so that there is one source. When it is added, it is generated from here.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.2  Contact / FAQ
 * @see §16.1 Deadline risk
 * @see §25.2 FAQPage is Phase 2
 */

export interface FaqEntry {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
  /** The policy section that governs this answer, if one does. */
  readonly link?: { readonly label: string; readonly href: string };
}

export interface FaqGroup {
  readonly heading: string;
  readonly entries: readonly FaqEntry[];
}

export const FAQ_GROUPS: readonly FaqGroup[] = Object.freeze([
  {
    heading: 'Delivery',
    entries: [
      {
        id: 'when',
        question: 'When will my order arrive?',
        answer:
          'Every product page and your cart show a date rather than a number of days. It is worked out from whether the item is in stock or made to order, how long production takes, the courier’s transit time to your pincode, and our daily dispatch cut-off. For a personalised item the clock starts when you approve your proof.',
        link: { label: 'How we work out the date', href: '/shipping#dates' },
      },
      {
        id: 'cost',
        question: 'How much is delivery?',
        answer:
          'Free over ₹999, anywhere in India. Below that it is charged at cost and shown in your cart before checkout — enter a pincode there and you will see both the cost and the date.',
        link: { label: 'Shipping and delivery', href: '/shipping#cost' },
      },
      {
        id: 'festive',
        question: 'Will it arrive before Diwali?',
        answer:
          'Festive weeks have a published cut-off date. Order before it and the date we show you is the date we hold to. After it we will still make your order, but we will not promise it before the festival — we would rather say so at checkout than apologise afterwards.',
        link: { label: 'Festive cut-offs', href: '/shipping#festive' },
      },
    ],
  },
  {
    heading: 'Personalisation',
    entries: [
      {
        id: 'proof',
        question: 'What if the name comes out wrong?',
        answer:
          'It cannot get as far as being made. We send you a proof — a photograph of your design on the actual product — and nothing is poured or printed until you approve it. You get up to three rounds of changes.',
        link: { label: 'How personalisation works', href: '/personalisation-policy#proof' },
      },
      {
        id: 'characters',
        question: 'How much can I fit on it?',
        answer:
          'Each product page states its character limit, the fonts and colours available, and the minimum resolution for an uploaded photograph. Those are physical limits of the printing method, not preferences — which is also why emoji cannot be printed.',
        link: { label: 'What we can print', href: '/personalisation-policy#limits' },
      },
      {
        id: 'photo',
        question: 'Can I put a photograph on it?',
        answer:
          'On the products that support it, yes. Upload it and the page will tell you immediately whether the resolution is high enough to print at that size — a photograph that looks fine on a phone is often not, and it is better to know before you order.',
      },
      {
        id: 'no-reply',
        question: 'What happens if I miss the proof message?',
        answer:
          'We remind you twice. If we still have not heard from you your order waits rather than being made — we will not guess at an approval for something with a name on it. Your delivery date moves with your approval.',
        link: { label: 'If you do not reply', href: '/personalisation-policy#no-reply' },
      },
    ],
  },
  {
    heading: 'Orders and payment',
    entries: [
      {
        id: 'cancel',
        question: 'Can I cancel?',
        answer:
          'A stock item can be cancelled at any point up until the parcel is handed to the courier — in full, and it goes back on the shelf. A personalised item cannot be cancelled once you have approved the proof and we have started making it, because it cannot be sold to anyone else.',
        link: { label: 'Cancellations and refunds', href: '/refunds#handover' },
      },
      {
        id: 'cod',
        question: 'Do you take cash on delivery?',
        answer:
          'On stock items, in most pincodes, up to a value limit that is shown at checkout. Not on personalised items — those are made specifically for you and cannot be resold, so we ask for payment upfront.',
      },
      {
        id: 'invoice',
        question: 'Will the recipient see what I paid?',
        answer:
          'Not if you tick "leave the invoice out of the parcel" at checkout. Your tax invoice still comes to you by email.',
      },
      {
        id: 'gst',
        question: 'Do I get a GST invoice?',
        answer:
          'Yes, with every order, emailed when your parcel ships. Prices on the site already include GST.',
      },
    ],
  },
  {
    heading: 'The candles themselves',
    entries: [
      {
        id: 'wax',
        question: 'What are they made of?',
        answer:
          'One hundred per cent natural soy wax, phthalate-free fragrance oils, and a braided cotton wick with no lead in it. Each product page states the fragrance load rather than describing it as "highly scented".',
      },
      {
        id: 'first-burn',
        question: 'Why does the card say to burn it for four hours first?',
        answer:
          'Soy wax remembers its first burn. If the melt pool does not reach the edge of the jar the first time, it will tunnel down the middle for the rest of its life and you will lose about a third of it. Four hours is what it takes.',
      },
    ],
  },
]);
