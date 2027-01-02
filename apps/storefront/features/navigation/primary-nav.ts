/**
 * §9.1's primary navigation, as data — cut down to what the shop actually sells.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NO LONGER §9.1's TABLE
 *
 * §9.1 specifies five top-level items — Candles, Personalised, Gifts, Corporate,
 * Our Story — each with a populated dropdown. That table describes the shop at
 * maturity: three product families, a personalisation pipeline, occasion and
 * recipient landing pages, and a bulk-gifting sales motion.
 *
 * None of that exists yet. The catalogue is sixteen hand-poured candles, and
 * every link in §9.1's table apart from the retail path resolves through the
 * commerce backend, which is not deployed (ADR 0003). Shipping the full menu now
 * would put nine dead ends in the header — a customer clicking "Gifts" would get
 * a 500, and "Corporate" would invite a bulk enquiry nobody can price or fulfil.
 *
 * A menu that advertises what the business cannot yet do costs more than a small
 * menu. So the launch navigation is **flat and short**, and every destination in
 * it is a page that exists and renders today.
 *
 * §9.1's cap is still enforced — five items maximum — and the reasoning behind
 * it ("gifting brands lose customers in over-built menus") argues for this shape
 * rather than against it. The dropdowns go too: a sixteen-product shop has
 * nothing to subdivide, and a panel holding one link is a panel that should have
 * been a link.
 *
 * **Restore §9.1's table as each section becomes real** — when collections are
 * seeded, when the personalisation studio is wired to a backend, when there is
 * someone to answer a corporate enquiry. This file is where that happens, and
 * `primary-nav.test.ts` states the launch shape so growing back is a deliberate,
 * reviewed diff rather than a drift.
 *
 * EVERY `href` IS A PAGE THAT RENDERS
 *
 * That is the launch-stage invariant, and it is stricter than §9.3's URL rules
 * (which still apply). The test asserts the shape; the honest check is that each
 * one is a statically prerendered route in the build output.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §9.1 Primary navigation · §9.3 URL structure
 * @see apps/storefront/lib/catalogue/static-catalogue.ts — why /shop is the only listing
 */

export interface NavLink {
  readonly label: string;
  readonly href: string;
}

export interface NavItem {
  readonly label: string;
  /** Where the top-level item itself goes. Always a real page, never `#`. */
  readonly href: string;
  /**
   * §9.1's "Contains" column.
   *
   * Empty is legitimate at launch and means "this item is a link, not a menu" —
   * the header renders no panel at all rather than an empty box on hover.
   */
  readonly children: readonly NavLink[];
}

/**
 * Four items: candles, the made-on-request range, who we are, and how to get help.
 *
 * "Candles" rather than "Shop" because it is the more specific word and everything
 * with a price on it is a candle — naming the category tells a first-time visitor
 * what this shop is before they click anything.
 */
export const PRIMARY_NAV: readonly NavItem[] = Object.freeze([
  {
    label: 'Candles',
    href: '/shop',
    /*
     * No children. Sixteen products need no taxonomy — every scent, size and
     * shape fits on one page, and a dropdown splitting them into fours would be
     * an extra click to reach a shorter list.
     */
    children: [],
  },
  {
    /* Quoted by message rather than sold from a listing: no prices are published yet. */
    label: 'Crochet & Hampers',
    href: '/custom-orders',
    children: [],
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
       * section of it would be two pages competing for one search term (§25.3).
       */
      { label: 'Craft and process', href: '/about#craft' },
      { label: 'Contact', href: '/contact' },
    ],
  },
  {
    label: 'Help',
    href: '/faq',
    children: [
      { label: 'Frequently asked questions', href: '/faq' },
      { label: 'Shipping and delivery', href: '/shipping' },
      { label: 'Cancellation and refunds', href: '/refunds' },
    ],
  },
]);

/**
 * §9.2's utility and policy pages, for the footer.
 *
 * Trimmed on the same rule as the header: every link is a page that renders.
 * "Track your order" is gone with the rest of the account area, which needs the
 * backend; a customer tracking an order at this stage is told where it is on
 * WhatsApp by the person who poured the candle.
 */
export const FOOTER_SECTIONS: readonly { label: string; links: readonly NavLink[] }[] =
  Object.freeze([
    {
      label: 'Shop',
      links: [
        { label: 'All candles', href: '/shop' },
        { label: 'Crochet', href: '/custom-orders#crochet' },
        { label: 'Gift hampers', href: '/custom-orders#hampers' },
        { label: 'Bulk orders', href: '/custom-orders#bulk' },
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
      ],
    },
    {
      label: 'The Muse Studio',
      links: [
        { label: 'About', href: '/about' },
        { label: 'Craft and process', href: '/about#craft' },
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
