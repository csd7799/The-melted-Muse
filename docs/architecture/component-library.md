# The §5.4 component library — specification and status

Roadmap task **E1**: *"The thirteen components in §5.4 with every listed state, in Storybook."*

§5.4's states exist only inside `Website_Planning_Document_v6.docx`, where nothing can grep them and
no reviewer can diff them. This file is that list, extracted verbatim, so "every listed state" is a
checklist rather than a memory test. It is a **transcription, not a ruling** — where it and the
planning document disagree, the planning document wins.

Implementation lives in [`packages/ui`](../../packages/ui/). §5.4's own framing: *"Build these once,
document them, and reuse. Every one of them appears on at least four pages."*

---

## Status

Numbered in §5.4's own order, so these rows and the sections below cannot drift apart.

| # | Component | Status |
|---|---|---|
| 1 | Product card | ✅ built |
| 2 | Button | ✅ built |
| 3 | Badge / tag | ✅ built |
| 4 | Price display | ✅ built |
| 5 | Quantity stepper | ✅ built |
| 6 | Variant selector | ✅ built |
| 7 | Form field | ✅ built |
| 8 | Accordion | ✅ built |
| 9 | Modal / drawer | ✅ built |
| 10 | Toast | ✅ built |
| 11 | Rating display | ✅ built |
| 12 | Empty state | ✅ built |
| 13 | Skeleton loader | ✅ built |

**All thirteen built, each with a `.stories.tsx` covering the states below.**

E1 is five bullets, not one. The thirteen components are the second:

| E1 bullet | |
|---|---|
| Tokens → Tailwind theme; "no raw hex" enforced by a gate, not a convention (§5.1) | ✅ |
| The thirteen components in §5.4 with every listed state, in Storybook | ✅ |
| Motion vocabulary (§5.3a) inside the 15KB budget; `prefers-reduced-motion` global | ✅ |
| Fixed aspect-ratio image slots with fallbacks (§5.6) | ✅ |
| Accessibility baseline per component: focus-visible, keyboard, live regions (§33.1) | ✅ |

The last three are cross-cutting rather than per-component, and are described under *Obligations*
below. What remains open on E1 is tooling — Chromatic and axe — not code.

```bash
npm run storybook       --workspace @tmm/ui   # dev, port 6006
npm run build-storybook --workspace @tmm/ui   # static build, verified green
```

Storybook renders against the same generated Tailwind theme the storefront uses — `preview.css` is a
generated artefact composed from `@tmm/design-tokens`, exactly as the storefront's entry stylesheet
is. If the two diverged, §32's visual regression would be testing a design system nobody ships.

**Still open on E1:** Chromatic is not wired, so visual regression (§32) does not run yet.

---

## The thirteen, with §5.4's states

### 1. Product card
Image (with hover swap to lifestyle shot), name, price, scent/variant hint, badge slot.
**States:** default · hover · out of stock · made-to-order · on sale.

Image slot is **4:5** and fixed (§5.6). Every slot needs a fallback: *"A product without a lifestyle
shot must still render correctly rather than collapsing the card."*

### 2. Button
Primary (amber fill, espresso text), secondary (outline), text/link, destructive.
**States:** default · hover · focus-visible · loading · disabled.

⚠ **§5.4's parenthetical is superseded.** "Amber fill, espresso text" measures **4.08:1** — below the
4.5:1 floor for a normal-size button label. The primary button is `onAmberDeep` on `amberDeep`
(**4.79:1**), asserted in `contrast.test.ts`. See §5.5 below.

### 3. Badge / tag
Bestseller · New · Personalisable · Bundle · Sale · Low stock · Made to order.

### 4. Price display
Current price, strikethrough compare-at, per-unit hint for bundles, tax-inclusive note.

### 5. Quantity stepper
Minimum **44×44px** touch targets; respects stock limits and per-order maximums.

### 6. Variant selector
Swatches for colour, pills for size/scent. *"Unavailable combinations disabled with an explanation,
never silently hidden."*

### 7. Form field
Label above, helper text, inline validation, *"error message tied to the input for screen readers"*
— i.e. `aria-describedby`, not proximity.

### 8. Accordion
FAQ, product details, care instructions, shipping. **One shared implementation.**

### 9. Modal / drawer
Cart drawer, size guide, image lightbox, quick view. *"Focus trapped, closes on Escape."*

### 10. Toast
Added to cart, saved, error. *"Announced politely to assistive technology"* — `aria-live="polite"`.

### 11. Rating display
Stars, count, and distribution bar. Links to reviews section.

### 12. Empty state
Empty cart, empty wishlist, no search results — *"each with a route back into the catalogue."*

### 13. Skeleton loader
*"Matches the final layout dimensions exactly, to avoid layout shift"* (§29).

---

## Obligations that cut across all thirteen

These are not per-component decisions. Re-litigating any of them in a component review is the
failure mode this section exists to prevent.

**No authored values (§5.1).** No colour, size, radius, shadow or duration is written in
`packages/ui`. Every one is a Tailwind utility resolving to a `--tmm-*` property, or a `var()`
reference. A rebrand touches `tokens.ts` and nothing here. Enforced by the `no-raw-hex` CI gate and
`no-authored-values.test.ts`.

**Touch targets (C4).** 44×44 is the house rule; CI asserts the WCAG 2.2 AA floor of 24×24. The
stricter number is a brand standard, the looser one is the legal floor. §33.1 permits genuine
exceptions — inline text links, dense admin tables.

**Never signal with colour alone (§5.5).** *"Sale, low stock, and out of stock must each carry a
label or icon as well as a colour."* This binds Badge, Product card and Variant selector directly.

**The palette was measured and §5.5 corrected twice.** `brand.amber` on cream is **2.93:1** — below
3:1, so it is illegal for borders, icons and focus rings too, not merely for text. And the amber-fill
button above. Both are asserted in `packages/design-tokens/src/contrast.test.ts`.

**Fixed aspect ratios (§5.6).** Product card 4:5 · gallery primary 4:5 · gallery secondary 1:1 ·
collection banner 16:9 · editorial hero 3:2. Declared in the component, enforced by the CDN. This is
how §29.1's CLS budget is met.

All five live in [`image-slot.tsx`](../../packages/ui/src/image-slot.tsx) as one component taking the
**role** — `ratio="editorialHero"` — rather than a number, so a slot cannot drift to a shape that
looked better on the day. It reserves the box before anything loads, applies `object-cover` to the
child so a source of the wrong shape crops instead of overflowing, and renders a toned box when
there is no photograph at all. `product-card.tsx` keeps its own 4:5 slot, which predates this and
works; adopting the shared one there is a refactor, not a fix.

**Motion (§5.3a).** Transform and opacity only. Nothing on the LCP element. Nothing loops.
`prefers-reduced-motion` is honoured by **removing** the animation, not shortening it. Total
animation JavaScript ≤ **15KB gzipped**.

§5.3a names three motions — *wick catch*, *wax settle*, *warm glow* — and
[`motion.ts`](../../packages/ui/src/motion.ts) holds them as named class strings alongside three neutral
primitives, so a component reaches for a motion rather than assembling one from a duration and a
curve. `motion.test.ts` asserts the rules the tokens declare: every duration resolves through a
`--tmm-*` token, `transition-all` and numeric durations are refused, nothing loops, and all four
durations are zeroed under `prefers-reduced-motion` — the design-tokens suite checks only one of the
four, and the two it misses are the longest motions on the site.

The vocabulary costs **0KB** against the 15KB budget: these are class strings and the motion is CSS.
The budget stays whole for the studio's live preview (E4.5).

⚠ **`wickCatch` goes on a layer above the hero, never on the hero image itself** — the hero is the
likeliest LCP element and `motionBudget.allowedOnLcpElement` is `false`. No type expresses that and
no linter catches it, so a test asserts the warning is still attached to the definition.

**Accessibility baseline per component (§33.1, roadmap E1).** Visible `focus-visible`, full keyboard
operation, and live regions where content changes without a navigation.

---

## Open against this list

| | |
|---|---|
| **Chromatic** | Not wired. Storybook builds, but §32's visual regression needs a Chromatic project token in CI. This is the last piece of E1's tooling. |
| **§42.1 #10** | Typefaces not finally chosen — `Fraunces` and `Inter` are defaults. Components must not assume either. |
| **Hover & focus states** | Cannot be captured as static stories without testing a lookalike, so `Button/AllVariants`, `ProductCard/HoverSwap`, `Accordion` and `Modal` are reviewed by hovering and tabbing. Chromatic can capture hover; keyboard focus traps still need a human or an e2e test. |
| **axe** | §33.3's automated accessibility checks run on the storefront's purchase path, not yet on the component library. Running axe against the Storybook build would catch component-level regressions earlier. |
