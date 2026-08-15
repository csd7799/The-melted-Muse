import { collectionPath, occasionPath, recipientPath, shopPath } from '../../lib/url/routes.ts';

/**
 * The homepage's authored copy.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A FILE AND NOT A CMS TABLE — YET
 *
 * §10.1a calls the craft story and the bestsellers row "two CMS blocks", which
 * is what they will be: the owner should be able to change a headline for Diwali
 * without a deployment. Nothing models homepage content today, and inventing a
 * `home_block` table to hold four paragraphs would be schema written ahead of a
 * requirement that E8's admin will specify properly.
 *
 * So it is a typed constant, and the seam is that every section component takes
 * its copy as props from here. When the admin lands, this file is replaced by a
 * fetch and no section changes.
 *
 * WHAT IS DELIBERATELY ABSENT: CUSTOMER REVIEWS
 *
 * §10.1's section 10 is "three or four reviews with photographs, weighted
 * towards personalised orders", and there is no review data anywhere in the
 * system — E10 builds it. Writing plausible reviews here would be fabricated
 * testimony, which is the same failure §6.5 names for the press strip: "an empty
 * or invented press strip is the fastest way to look untrustworthy". §25.2 says
 * the same thing about marking up ratings that do not exist, and calls it a
 * manual-action risk.
 *
 * The reviews section therefore renders nothing until real reviews exist, and
 * the homepage drops the empty section rather than framing a gap. That is the
 * same rule the PDP applies to its unmodelled zones.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §6.2  The hero specification
 * @see §6.3  The copy formula
 * @see §10.1 Section order and phasing
 */

export interface HeroContent {
  /** §6.2 — one promise. The LCP text; kept to one line on mobile (§10.2). */
  readonly headline: string;
  readonly subhead: string;
  readonly primaryAction: { readonly label: string; readonly href: string };
  /** §10.2: "hero image, one line of copy, one button. Nothing else." */
  readonly image: { readonly src: string; readonly alt: string };
}

/**
 * §6.2's hero, and §11.2a's hero *collection* — the same word, two things.
 *
 * §11.2a: "the personalised hand-poured candle ... This is the product the
 * homepage hero shows, the packaging is designed around, the photography budget
 * is spent on, and every paid ad leads with." So the hero image is the hero
 * product, and the primary action goes to the personalised-candles collection
 * rather than to `/shop` — sending the highest-intent click on the site to an
 * undifferentiated grid is the failure §11 opens with.
 */
export const HERO: HeroContent = Object.freeze({
  headline: 'A candle with their name on it, poured the week you order it.',
  subhead:
    'Hand-poured soy candles from a small workshop in Pune. Choose a scent, add a name, approve the proof — we make it after you have seen it.',
  primaryAction: { label: 'Personalise a candle', href: collectionPath('personalised-candles') },
  image: {
    src: '/home/hero.jpg',
    alt: 'A lit amber glass candle on a linen-covered table, the name “Ananya” printed on its label.',
  },
});

/**
 * §10.1's announcement bar: "one message at a time — a rotating carousel here is
 * read by nobody."
 *
 * One string, not an array. The type is what enforces the rule: a list here
 * would be a carousel within a month, because a second message is always
 * defensible on its own.
 */
export const ANNOUNCEMENT: { readonly message: string; readonly href?: string } = Object.freeze({
  message: 'Free delivery on orders over ₹999, anywhere in India.',
  href: shopPath(),
});

export interface CraftStoryContent {
  readonly heading: string;
  /** §10.1a: "one workshop image, two sentences ... this is a doorway, not the About page." */
  readonly body: string;
  readonly link: { readonly label: string; readonly href: string };
  readonly image: { readonly src: string; readonly alt: string };
}

export const CRAFT_STORY: CraftStoryContent = Object.freeze({
  heading: 'Made by hand, in batches of twenty-four',
  body: 'Every candle is poured by hand in a workshop in Pune, from natural soy wax and phthalate-free oils, in batches small enough that one person checks each one. It takes longer and costs more than paraffin poured in the thousands, and it is the reason the scent reaches the other side of a room.',
  link: { label: 'Read the founder’s story', href: '/about' },
  image: {
    src: '/home/workshop.jpg',
    alt: 'A workbench of amber glass jars being filled with soy wax, a thermometer resting in the pouring jug.',
  },
});

export interface PersonalisedContent {
  readonly heading: string;
  readonly body: string;
  readonly action: { readonly label: string; readonly href: string };
  readonly image: { readonly src: string; readonly alt: string };
}

/**
 * §10.1 section 6: "the differentiator, shown as **real customer results**
 * rather than as a category tile."
 *
 * The photograph is the whole section, and it must be a real finished order — a
 * rendered mock-up would be the category tile §10.1 rules out, dressed up. The
 * alt text describes a real piece for the same reason.
 */
export const PERSONALISED: PersonalisedContent = Object.freeze({
  heading: 'Their name, printed and checked before we pour',
  body: 'Type a name, see it on the actual jar, and approve a proof before anything is made. Up to three rounds of changes, and nothing enters production until you say so.',
  action: { label: 'See how personalisation works', href: '/personalisation' },
  image: {
    src: '/home/personalised.jpg',
    alt: 'Three finished candles in a row, each label carrying a different name in a serif typeface.',
  },
});

/**
 * §13.2's gift finder, as a homepage entry point.
 *
 * The finder itself is roadmap E9. This section is the module §10.1 asks for —
 * "occasion → recipient → budget" — and each of the three is a real link into a
 * page that exists today, so the entry point works before the quiz does. A
 * disabled "coming soon" tile in the highest-value module for the undecided
 * shopper would be worse than no section at all.
 */
export const GIFT_FINDER_STEPS: readonly {
  readonly step: string;
  readonly question: string;
  readonly examples: readonly { readonly label: string; readonly href: string }[];
}[] = Object.freeze([
  {
    step: 'Occasion',
    question: 'What is it for?',
    examples: [
      { label: 'Birthday', href: occasionPath('birthday') },
      { label: 'Anniversary', href: occasionPath('anniversary') },
      { label: 'Housewarming', href: occasionPath('housewarming') },
    ],
  },
  {
    step: 'Recipient',
    question: 'Who is it for?',
    examples: [
      { label: 'A partner', href: recipientPath('her') },
      { label: 'A parent', href: recipientPath('mother') },
      { label: 'A colleague', href: recipientPath('colleague') },
    ],
  },
  {
    step: 'Budget',
    question: 'What are you spending?',
    examples: [
      { label: 'Under ₹1,000', href: collectionPath('gifts-under-1000') },
      { label: 'Under ₹2,000', href: collectionPath('gifts-under-2000') },
    ],
  },
]);

/**
 * §10.1 section 11: "email capture with a **specific incentive**, placed after
 * trust has been built rather than before."
 *
 * "Subscribe to our newsletter" is the version with no incentive. The offer here
 * is a real thing we can deliver — early access to a festive drop is a date, not
 * a discount we would have to fund.
 */
export const NEWSLETTER: {
  readonly heading: string;
  readonly incentive: string;
  readonly consentNote: string;
} = Object.freeze({
  heading: 'First look at the festive pour',
  incentive:
    'Diwali and Raksha Bandhan collections sell out before the cut-off. Subscribers get the link a week early, plus the delivery cut-off dates in writing.',
  /*
   * §30.3 — "three independent consents", each with a timestamp, a source and a
   * version. This line is the source text for the marketing-email consent, and
   * it is stated at the point of collection because a consent record that cannot
   * say what the customer agreed to is not a consent record.
   */
  consentNote:
    'One or two emails a month about new collections and delivery cut-offs. Unsubscribe in one click; we never pass your address on.',
});
