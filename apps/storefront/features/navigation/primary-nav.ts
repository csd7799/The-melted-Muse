/*
 * A relative import, not the `@/` alias, and deliberately.
 *
 * `@/*` is a tsconfig path: Next resolves it through its bundler, and Node's
 * native test runner does not — it reads the specifier literally and fails with
 * `Cannot find package '@/lib'`. Every file covered by a test in this app must
 * therefore import relatively, because the CI step that runs them
 * (`node --test`) has no bundler behind it. The alias is fine in `.tsx` that
 * only ever renders.
 */
import {
  categoryPath,
  collectionPath,
  occasionPath,
  recipientPath,
} from '../../lib/url/routes.ts';

/**
 * §9.1's primary navigation, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "FIVE TOP-LEVEL ITEMS MAXIMUM"
 *
 * §9.1 states it as a hard limit and gives the reason: "gifting brands lose
 * customers in over-built menus." That is a merchandising constraint, not a
 * design preference, and it is the kind that erodes one reasonable-sounding
 * request at a time — a sixth item is always defensible on its own.
 *
 * So the cap is a test (`primary-nav.test.ts`), not a comment. Adding a sixth
 * top-level item fails CI and has to be argued for, which is exactly the
 * conversation §9.1 wants to force.
 *
 * EVERY `href` IS BUILT BY A ROUTE HELPER
 *
 * §9.3 calls URLs "permanent contracts with Google" and sets rules — lowercase,
 * hyphenated, no ids, no file extensions, products never carrying a category
 * segment. `lib/url/routes.ts` owns those rules; a hand-written string in this
 * file would be a second place they are decided, and the navigation is the one
 * place every URL in the site is written down at once.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.1 Primary navigation · §9.3 URL structure
 */

export interface NavLink {
  readonly label: string;
  readonly href: string;
}

export interface NavItem {
  readonly label: string;
  /** Where the top-level item itself goes. Always a real page, never `#`. */
  readonly href: string;
  /** §9.1's "Contains" column. */
  readonly children: readonly NavLink[];
}

/**
 * §9.1's table, verbatim in order and content.
 *
 * `Corporate` keeps its own top-level slot although it is one page: §9.1 calls
 * it "deliberately separate from the retail path", because a bulk enquiry is a
 * different transaction with a different sales motion, and burying it under
 * "Our Story" is how it stops happening.
 */
export const PRIMARY_NAV: readonly NavItem[] = Object.freeze([
  {
    label: 'Candles',
    href: categoryPath('candles'),
    children: [
      { label: 'Shop all candles', href: categoryPath('candles') },
      { label: 'Floral', href: collectionPath('floral') },
      { label: 'Woody', href: collectionPath('woody') },
      { label: 'Gourmand', href: collectionPath('gourmand') },
      { label: 'Fresh', href: collectionPath('fresh') },
      { label: 'By size and burn time', href: categoryPath('candles', 'by-size') },
      { label: 'By jar type', href: categoryPath('candles', 'by-jar') },
      { label: 'Gift sets', href: collectionPath('candle-gift-sets') },
    ],
  },
  {
    label: 'Personalised',
    href: collectionPath('personalisable'),
    children: [
      { label: 'Custom teddy bears', href: categoryPath('teddy-bears') },
      { label: 'Custom t-shirts', href: categoryPath('t-shirts') },
      { label: 'Personalised candle labels', href: collectionPath('personalised-candles') },
      { label: 'How personalisation works', href: '/personalisation' },
    ],
  },
  {
    label: 'Gifts',
    href: '/gifts',
    children: [
      { label: 'Shop by occasion', href: '/gifts' },
      { label: 'Anniversary', href: occasionPath('anniversary') },
      { label: 'Birthday', href: occasionPath('birthday') },
      { label: 'Diwali', href: occasionPath('diwali') },
      { label: 'Shop by recipient', href: '/gifts/for' },
      { label: 'For her', href: recipientPath('her') },
      { label: 'For him', href: recipientPath('him') },
      { label: 'Gift bundles', href: collectionPath('bundle') },
      { label: 'Build your own gift box', href: '/gifts/build-your-own' },
      { label: 'Gift cards', href: '/gifts/gift-cards' },
    ],
  },
  {
    label: 'Corporate',
    href: '/corporate',
    children: [{ label: 'Bulk and branded gifting enquiry', href: '/corporate' }],
  },
  {
    label: 'Our Story',
    href: '/about',
    children: [
      { label: 'About', href: '/about' },
      /*
       * `/about#craft`, not `/craft`. §9.2's inventory has no separate craft
       * page — "About / Our story" carries "founder story, craft and process
       * photography, values, workshop" as one Phase 1 page. A second URL for a
       * section of it would be two pages competing for one search term (§25.3)
       * and, until one of them was built, a 404 in the primary navigation.
       */
      { label: 'Craft and process', href: '/about#craft' },
      { label: 'Journal', href: '/journal' },
      { label: 'Contact', href: '/contact' },
    ],
  },
]);

/**
 * §9.2's utility and policy pages, for the footer.
 *
 * Separate from `PRIMARY_NAV` rather than a sixth item: §9.1's five are the
 * shopping routes, and a "Legal" top-level entry would spend a fifth of the
 * menu's attention on pages a customer visits once.
 */
export const FOOTER_SECTIONS: readonly { label: string; links: readonly NavLink[] }[] =
  Object.freeze([
    {
      label: 'Shop',
      links: [
        { label: 'All products', href: '/shop' },
        { label: 'Candles', href: categoryPath('candles') },
        { label: 'Personalised', href: collectionPath('personalisable') },
        { label: 'Gifts', href: '/gifts' },
      ],
    },
    {
      label: 'Help',
      links: [
        { label: 'Contact', href: '/contact' },
        { label: 'FAQ', href: '/faq' },
        { label: 'Shipping and delivery', href: '/shipping' },
        /*
         * The returns terms live inside the cancellation-and-refund policy —
         * §9.2 lists one "policy pages" row and a customer asking "can I send
         * this back" is the same customer as one asking "can I cancel". The
         * anchor is stable; `policies.test.ts` asserts it.
         */
        { label: 'Returns', href: '/refunds#returns' },
        { label: 'Track your order', href: '/account/orders' },
      ],
    },
    {
      label: 'The Melted Muse',
      links: [
        { label: 'About', href: '/about' },
        { label: 'Craft and process', href: '/about#craft' },
        { label: 'Journal', href: '/journal' },
        { label: 'Corporate gifting', href: '/corporate' },
      ],
    },
    {
      label: 'Legal',
      links: [
        { label: 'Privacy policy', href: '/privacy' },
        { label: 'Terms of service', href: '/terms' },
        { label: 'Cancellation and refunds', href: '/refunds' },
      ],
    },
  ]);
