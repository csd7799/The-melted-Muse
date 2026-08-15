import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FOOTER_SECTIONS, PRIMARY_NAV } from './primary-nav.ts';

/**
 * §9.1's navigation rules, as a gate.
 *
 * The five-item cap is the one that matters. It erodes one reasonable request at
 * a time — a sixth item is always defensible on its own — so it is enforced
 * rather than remembered.
 */

describe('§9.1 — primary navigation', () => {
  it('has five top-level items, the stated maximum', () => {
    // "Five top-level items maximum. Gifting brands lose customers in
    // over-built menus." A merchandising constraint, not a design preference.
    assert.equal(PRIMARY_NAV.length, 5);
  });

  it('is §9.1’s five, in the document’s order', () => {
    assert.deepEqual(
      PRIMARY_NAV.map((item) => item.label),
      ['Candles', 'Personalised', 'Gifts', 'Corporate', 'Our Story'],
    );
  });

  it('keeps Corporate at the top level, off the retail path', () => {
    /*
     * §9.1 calls it "deliberately separate from the retail path". A bulk enquiry
     * is a different transaction with a different sales motion; folded under
     * "Our Story" it stops happening, and it is the highest-value lead on the
     * site.
     */
    const corporate = PRIMARY_NAV.find((item) => item.label === 'Corporate');
    assert.notEqual(corporate, undefined);
    assert.equal(corporate?.href, '/corporate');
  });

  it('gives every top-level item a real destination, never “#”', () => {
    /*
     * A menu heading that goes nowhere is a dead end on touch, where there is no
     * hover to reveal the children — §19 makes mobile the default, and a
     * `href="#"` top-level item is unusable there.
     */
    for (const item of PRIMARY_NAV) {
      assert.match(item.href, /^\/[a-z0-9/-]*$/u, `${item.label} has no usable href`);
      assert.notEqual(item.href, '#');
    }
  });

  it('gives every item at least one child, as §9.1’s “Contains” column requires', () => {
    for (const item of PRIMARY_NAV) {
      assert.ok(item.children.length > 0, `${item.label} contains nothing`);
    }
  });
});

describe('§9.3 — the URL contract', () => {
  const allLinks = [
    ...PRIMARY_NAV.flatMap((item) => [
      { label: item.label, href: item.href },
      ...item.children,
    ]),
    ...FOOTER_SECTIONS.flatMap((section) => section.links),
  ];

  it('uses lowercase, hyphenated paths with no ids, dates or extensions', () => {
    // §9.3: "URLs are permanent contracts with Google." The navigation is the
    // one place every URL in the site is written down at once, so it is the
    // cheapest place to catch a violation.
    //
    // The fragment is separated before the path is checked, and deliberately so.
    // §9.3's rules govern the address a server resolves and a crawler indexes,
    // and a fragment is neither: it never leaves the browser, it does not create
    // a second URL, and it cannot be redirected. Two menu entries use one —
    // "Craft and process" points at `/about#craft` and "Returns" at
    // `/refunds#returns`, because §9.2's inventory gives each of those a section
    // of a page rather than a page. Requiring them to be separate URLs would be
    // §9.3 enforcing something it does not say, at the cost of two pages
    // competing for one search term (§25.3).
    //
    // The fragment is still checked for shape: an anchor is quoted in support
    // messages, so `#Craft Section` would be as broken as a bad slug.
    for (const link of allLinks) {
      const [path, fragment] = link.href.split('#');
      assert.ok(path !== undefined);
      assert.match(path, /^\/[a-z0-9]+(?:[-/][a-z0-9]+)*\/?$/u, `${link.href} breaks §9.3`);
      assert.doesNotMatch(path, /\.[a-z]{2,4}$/u, `${link.href} has a file extension`);
      assert.doesNotMatch(path, /\d{4}-\d{2}/u, `${link.href} contains a date`);
      if (fragment !== undefined) {
        assert.match(fragment, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u, `${link.href} has a malformed anchor`);
      }
    }
  });

  it('never puts a category segment in a product URL', () => {
    /*
     * §9.3: "Product URLs never include the category, so a product can be
     * re-categorised without breaking its link." Nothing in the nav links
     * directly to a product today; this is what notices when something does.
     */
    for (const link of allLinks) {
      if (link.href.includes('/products/')) {
        assert.match(link.href, /^\/products\/[a-z0-9-]+$/u, `${link.href} is not §9.3's shape`);
      }
    }
  });

  it('routes occasions to /gifts and collections to /collections', () => {
    const hrefs = allLinks.map((link) => link.href);
    assert.ok(hrefs.includes('/gifts/anniversary'));
    assert.ok(hrefs.includes('/collections/woody'));
  });

  it('has no duplicate destinations within one menu', () => {
    /*
     * Two entries pointing at the same page is a menu that looks larger than it
     * is — the failure §9.1's cap exists to prevent, arriving by a different
     * route. Repetition ACROSS menus is fine and deliberate: "Candles" is
     * reachable from the header and the footer.
     */
    for (const item of PRIMARY_NAV) {
      const childHrefs = item.children.map((child) => child.href);
      assert.equal(
        new Set(childHrefs).size,
        childHrefs.length,
        `${item.label} lists the same destination twice`,
      );
    }
  });
});

describe('the footer', () => {
  it('carries the §9.2 policy pages the header deliberately omits', () => {
    // They are not a sixth nav item: §9.1's five are shopping routes, and a
    // "Legal" top-level entry would spend a fifth of the menu on pages a
    // customer visits once.
    const legal = FOOTER_SECTIONS.find((section) => section.label === 'Legal');
    const hrefs = legal?.links.map((link) => link.href) ?? [];

    assert.ok(hrefs.includes('/privacy'));
    assert.ok(hrefs.includes('/terms'));
    assert.ok(hrefs.includes('/refunds'));
  });

  it('gives every section at least one link', () => {
    for (const section of FOOTER_SECTIONS) {
      assert.ok(section.links.length > 0, `${section.label} is empty`);
    }
  });
});
