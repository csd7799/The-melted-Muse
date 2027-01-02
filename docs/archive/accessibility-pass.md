# WCAG 2.2 AA — the pass, and what automation cannot do

§33 targets WCAG 2.2 Level AA across the site, with the purchase path — home, category, product,
studio, cart, checkout — **held to it strictly**. §33.3 asks for three things, and they are not
interchangeable:

1. Automated axe checks in CI
2. A manual keyboard pass
3. A screen-reader pass (NVDA and VoiceOver)

**Automation covers roughly a third of WCAG, and none of the third that this site is most likely to
fail.** That is not a criticism of axe; it is what axe's own documentation says. This file exists so
the two manual passes are a written procedure with an owner rather than an intention.

---

## What runs automatically

The `accessibility` job in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs axe-core
tagged `wcag2a,wcag2aa,wcag21a,wcag21aa,wcag22aa`. Lighthouse CI asserts a perfect accessibility
score on the same routes, which is a subset of the same engine.

**It runs against the routes that render without a database**, which today is the homepage and the
product page — the PDP via `TMM_PDP_FIXTURE=1`. The category, collection and gift routes exist and
are not covered, for the same reason they are not in
[`page-budgets.mjs`](../../scripts/page-budgets.mjs)'s measurable set: a CI runner has no seeded
backend. **Extending the URL list is gated on a service container, not on writing more config**, and
until then this job's coverage is narrower than the route table suggests.

It catches: missing alt attributes, unlabelled form controls, insufficient text contrast, bad
heading order, missing document language, invalid ARIA.

**It does not catch — and every item here is on §33.1's own list:**

| §33.1 requirement | Why axe cannot see it |
|---|---|
| Keyboard operability, no traps | Requires operating the page |
| **Focus not obscured** (2.4.11, new in 2.2) | Requires scrolling with a sticky header and a sticky add-to-cart bar present |
| Target size 24×24 | Computed size depends on layout at a real viewport; axe flags only some cases |
| Meaningful alt text | It sees that alt exists, never that it is *right* |
| Dynamic updates announced | Requires a screen reader listening while the cart changes |
| Redundant entry (3.3.7, new in 2.2) | Requires completing checkout twice |
| Accessible authentication (3.3.8) | Requires trying a password manager and paste |
| Motion under `prefers-reduced-motion` | Requires the OS setting on |

Four of those eight are the specifically *2.2* additions, which is worth stating plainly: **the
automated tooling covers almost none of what makes 2.2 different from 2.1.**

---

## The keyboard pass — every release

Twenty minutes, unassisted, on a real build. No mouse, no trackpad. Hands off it entirely.

1. **Tab from the top of the page to the bottom.** Every interactive element receives focus, in the
   order it appears visually. The skip link is first — it already exists in
   [`layout.tsx`](../../apps/storefront/app/layout.tsx) and it must actually land on `#main`.
2. **The focus indicator is visible at every stop.** §33.1: never remove an outline without
   replacing it. Check it against both the cream and card surfaces — an indicator that passes 3:1 on
   one background and not the other is the common failure of this palette (§5.5).
3. **Nothing is obscured.** Tab down a long product page with the sticky header and the sticky
   add-to-cart bar in play. If a focused element ends up underneath either, that is 2.4.11 and it is
   a fail. **This is the single most likely 2.2 failure on this site.**
4. **No traps.** Open the cart drawer, the image lightbox and any modal, then Tab. Focus stays
   inside while open, returns to the trigger on Escape, and Escape works.
5. **Operate, don't just reach.** Every control does its job from the keyboard: variant selectors
   with arrow keys, the quantity stepper, accordions, the gallery.
6. **The studio.** Budget the time here — §33.2 calls it the hardest surface on the site and R10 is
   the risk of retrofitting it. Every control that has a drag interaction needs a keyboard
   equivalent that produces the same result, and "the same result" means the same print artefact.

**Record the date, the build, and who did it.** An undated pass is not evidence.

---

## The screen-reader pass — before launch, then quarterly

NVDA on Windows and VoiceOver on iOS. Both, because they disagree, and the mobile one is the one
customers use.

Walk the purchase path end to end with the screen off, or eyes closed. The question is not "does it
announce something" but **"could I complete this purchase"**.

The three places to concentrate:

- **The personalisation preview.** §33.1 requires alt text "describing what is configured" — not
  "preview image". A blind customer buying a personalised gift has to be able to confirm the name
  they typed is the name that will be printed, spelled correctly. This is the accessibility
  requirement most specific to this business and the one nobody thinks of.
- **Dynamic updates.** Adding to cart, a price changing, a validation error, a stock change. §33.1
  requires live regions; the test is whether the announcement arrives and is comprehensible, not
  whether `aria-live` is in the markup.
- **Checkout errors.** Announced, linked to the field, and not conveyed by colour alone.

---

## The one that is not a page

**Motion.** Turn on `prefers-reduced-motion` at the OS level and reload. §33.1 requires *all*
decorative animation off — including the candle flicker and hover zoom, both named. This is a
30-second check that is skipped every time because it is not on any page's checklist, so it is on
this one.

The component library enforces the primitive in code ([`motion.test.ts`](../../packages/ui/src/motion.test.ts));
what needs a human is whether anything bypassed it.

---

## Status

**Results go in [`evidence/wcag-pass-log.md`](../evidence/wcag-pass-log.md)** — a dated, scoped,
append-only log with an operator and a separate verifier. This file is the procedure; that one is
the record.

| Pass | Frequency | Status |
|---|---|---|
| Automated axe in CI | Every PR | ◐ Job written; covers the routes that render without a backend |
| Keyboard | Every release | ⬜ Not yet run — **but partial scope is now available**, see below |
| NVDA + VoiceOver | Before launch, then quarterly | ⬜ Not yet run |
| Motion under `prefers-reduced-motion` | Every release | ⬜ Not yet run |

**"No release" is now only half true.** `next build` passes (repaired 2026-08-08, 37 routes) and the
homepage and PDP render without a database — the PDP via `TMM_PDP_FIXTURE=1`. That partial scope
contains **2.4.11, the criterion named above as the single most likely 2.2 failure on this site**,
because the PDP carries both a sticky header and a sticky add-to-cart bar today.
[`add-to-cart.tsx`](../../apps/storefront/features/product/zones/add-to-cart.tsx) already mitigates it —
the bar is `aria-hidden` with its button out of the tab order — and **a mitigation is a claim until
somebody tabs through it.** No database, no vendor, no environment: a laptop and twenty minutes.

Record it as a **partial** pass with the scope named. A partial recorded as a pass silently marks
the studio green, and §33.2 calls the studio the hardest surface on the site.

**The honest position: the automated third is wired, and the two thirds that catch the failures this
site is most likely to have are procedures nobody has executed.** The purchase path §33 holds
"strictly" is still missing its studio and checkout, so neither manual pass can be run end to end
yet. This is a §32.1 launch gate — see [`launch-checklist.md`](launch-checklist.md).

Risk **R10** is exactly this going wrong: *"Accessibility retrofitted — the studio is the hardest
surface on the site."* The mitigation on the register is "axe in CI from commit one; the studio's
form-control parity designed in S2, not added in S6." The first half is now true. The second half is
a Sprint 2 design decision, not a Sprint 6 test.
