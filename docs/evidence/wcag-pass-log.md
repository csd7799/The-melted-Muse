# WCAG 2.2 AA — manual pass log

**Feeds §33.3's two manual thirds and E12's accessibility gate.** Procedure:
[`accessibility-pass.md`](../archive/accessibility-pass.md).

> *"Automation covers roughly a third of WCAG, and none of the third that this site is most likely
> to fail."*

The automated third runs in CI. This file is the other two, which are procedures nobody has
executed. **Record the date, the build SHA, the scope, and who did it. An undated pass is not
evidence — and neither is one whose scope nobody wrote down.**

---

## Keyboard pass — every release

| Date | Build SHA | Operator | Verifier | Scope | Result | Findings |
|---|---|---|---|---|---|---|
| — | — | — | — | — | — | **Not yet run.** See *Partial scope is available now*, below. |

### Partial scope is available now — and it covers the highest-risk criterion

`accessibility-pass.md` records this pass as *"Not yet run — no release"*. That was true when
written and is now only half true: **`next build` passes** (repaired 2026-08-08, 37 routes) and the
homepage and PDP render without a database, the PDP via `TMM_PDP_FIXTURE=1` — the same two routes
the axe job already covers.

```sh
TMM_PDP_FIXTURE=1 npm run build --workspace @tmm/storefront
TMM_PDP_FIXTURE=1 npm run start --workspace @tmm/storefront
# Then: hands off the mouse. accessibility-pass.md, steps 1–5.
```

**That partial scope contains the single most likely 2.2 failure on this site.** §33.1's
*focus not obscured* (2.4.11) requires *"scrolling with a sticky header and a sticky add-to-cart bar
present"* — and the PDP has both today. The code already anticipates the failure:
[`add-to-cart.tsx`](../../apps/storefront/features/product/zones/add-to-cart.tsx) marks the sticky
bar `aria-hidden` and removes its button from the tab order, and the PDP page sets `pb-24` on small
screens to clear it.

**Both are mitigations, and a mitigation is a claim until somebody tabs through it.** That is
precisely what axe cannot see, and it is testable on a laptop this afternoon with no database, no
vendor and no environment.

**Record it as a partial pass with the scope named.** A partial pass recorded as a pass is worse
than no record, because the studio and checkout — §33.2 calls the studio *"the hardest surface on
the site"*, and R10 is the risk of retrofitting it — will have been silently marked green.

### The six steps, as a worksheet

Full text in [`accessibility-pass.md`](../archive/accessibility-pass.md#the-keyboard-pass--every-release).
Twenty minutes, no mouse, no trackpad.

| # | Check | Home | PDP | Category | Studio | Cart | Checkout |
|---|---|---|---|---|---|---|---|
| 1 | Tab reaches every interactive element, in visual order; skip link first and lands on `#main` | | | | | | |
| 2 | Focus indicator visible at every stop, on **both** cream and card surfaces (§5.5) | | | | | | |
| 3 | **Nothing obscured** by the sticky header or sticky CTA — **2.4.11, the likeliest failure** | | | | | | |
| 4 | No traps: drawer, lightbox, modal. Escape closes and returns focus to the trigger | | | | | | |
| 5 | Operate, don't just reach: variant selectors, quantity stepper, accordions, gallery | | | | | | |
| 6 | Studio — every drag interaction has a keyboard equivalent producing **the same print artefact** | | | | | | |

*(✓ pass · ✗ fail · — not reachable in this scope)*

---

## Screen-reader pass — before launch, then quarterly

NVDA on Windows **and** VoiceOver on iOS. Both, because they disagree, and the mobile one is what
customers use.

| Date | Build SHA | Operator | Verifier | Reader | Scope | Result | Findings |
|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | **Not yet run.** Needs the purchase path against real data. |

Walk the path with the screen off. The question is not *"does it announce something"* but
**"could I complete this purchase"**.

| Concentration point | Check | NVDA | VoiceOver |
|---|---|---|---|
| **The personalisation preview** | Alt text describes **what is configured** — not "preview image". A blind customer buying a personalised gift must be able to confirm the name they typed is the name that will be printed, **spelled correctly** | | |
| **Dynamic updates** | Add to cart, price change, validation error, stock change. Does the announcement *arrive and make sense* — not whether `aria-live` is in the markup | | |
| **Checkout errors** | Announced, linked to the field, never conveyed by colour alone | | |

The first row is *"the accessibility requirement most specific to this business and the one nobody
thinks of"*. It is also the one that cannot be checked until E4's studio runs against a real
template with a measured placement — which is the same photography dependency that gates S2's goal.

---

## Motion — 30 seconds, skipped every time

| Date | Build SHA | Operator | OS setting on? | Candle flicker off? | Hover zoom off? | Anything else moving? |
|---|---|---|---|---|---|---|
| — | — | — | — | — | — | **Not yet run.** |

§33.1 requires *all* decorative animation off under `prefers-reduced-motion`, including the candle
flicker and hover zoom, both named. The component library enforces the primitive in code
([`motion.test.ts`](../../packages/ui/src/motion.test.ts)); **what needs a human is whether anything
bypassed it** — which a test by construction cannot tell you.

This is on this page because it is on no page's checklist, which is why it is skipped every time.

---

## What automation will never fill in

Four of these eight are the specifically **2.2** additions — *"the automated tooling covers almost
none of what makes 2.2 different from 2.1."*

| §33.1 requirement | Why axe cannot see it |
|---|---|
| Keyboard operability, no traps | Requires operating the page |
| **Focus not obscured** (2.4.11) | Requires scrolling with the sticky header and CTA present |
| Target size 24×24 | Depends on layout at a real viewport |
| Meaningful alt text | It sees that alt exists, never that it is *right* |
| Dynamic updates announced | Requires a reader listening while the cart changes |
| Redundant entry (3.3.7) | Requires completing checkout twice |
| Accessible authentication (3.3.8) | Requires trying a password manager and paste |
| Motion under `prefers-reduced-motion` | Requires the OS setting on |
