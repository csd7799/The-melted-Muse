# `@tmm/design-tokens`

**Website Planning Document v6.0 §5** in code, implemented as roadmap task **E0.7** and placed here
by improvement **I2**. Relocated from `lib/tokens/` on 2026-07-28, closing **OQ6**.

> §5.1: *"No colour appears anywhere in the codebase as a raw hex value. Every colour is referenced
> through a token."*

`src/tokens.ts` is the only file in the repository where a hex literal may appear. CI enforces that
as a gate, not a review comment — see the `no-raw-hex` job in
[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).

## The four layers

The split is the point. Each layer knows only about the one beneath it, so a consumer can be added
or replaced without any layer above it changing.

| Layer | File | Role |
|---|---|---|
| **Data** | `src/tokens.ts` | The §5 values. Zero imports. The only hex in the repository. |
| **Derivation** | `src/index.ts` | Pure helpers — `rem()`, `typeStyle()`, `resolveColour()`, `up()`. |
| **Emission** | `src/css-variables.ts` | Those values as CSS custom properties, plus the shadcn/ui alias layer. |
| **Output** | `src/globals.css.ts`, `src/tailwind-theme.ts` | A stylesheet and a Tailwind v4 `@theme` block. |

## The three rules this package enforces

1. **Aliases stay aliases.** `surface.page` *is* `brand.cream`; `text.heading` *is* `brand.espresso`.
   Emitting the resolved hex for both would break the relationship silently on a rebrand, so a
   semantic colour whose value matches a brand colour is emitted as `var(--tmm-colour-brand-cream)`.
   One variable changes and every alias follows — which is also what makes dark mode a small diff
   rather than a second palette. Asserted in `globals.css.test.ts`.
2. **Contrast is measured, not asserted by hand.** `contrast.test.ts` computes WCAG ratios from the
   hex values and fails the build when `colourContrast` in `tokens.ts` disagrees with them — the
   ratios are not carried from the planning document on trust. That measurement corrected §5.5 twice:
   `brand.amber` on cream is **2.93:1**, so it is illegal even for borders and icons (not 3:1 as
   §5.5 estimated), and the primary button is **`onAmberDeep` on `amberDeep` (4.79:1)**, because the
   espresso-on-amber pairing §5.5 specified measures 4.08:1 — below the floor for a normal-size
   button label. The shadcn `--primary` alias maps to the corrected pairing, so every `<Button>`
   inherits a compliant primary without a component being touched.
3. **The spacing scale has gaps, deliberately.** §5.3: *"4, 8, 12, 16, 24, 32, 48, 64, 96px. Nothing
   in between."* There is no `--tmm-space-5`, and the test asserts absence as well as presence.

## What it will not do

- **It imports nothing.** No React, no Tailwind, no CSS-in-JS runtime — not even a test library. That
  constraint is what lets the same values drive the storefront, the Medusa admin, the Tailwind theme
  and transactional email templates without one of them drifting.
- **It touches no DOM and writes no file.** The one impure act — putting generated CSS on disk — is
  isolated in `src/generate-globals-css.ts`, so `globals.css.ts` stays importable from a React Server
  Component, a test and a build step alike.
- **It does not emit breakpoints as custom properties.** CSS forbids `var()` inside a media query
  condition, so `@media (min-width: var(--tmm-breakpoint-md))` never matches and is dropped silently.
  Breakpoints are consumed at build time through `up()` and `media` in `src/index.ts`. This omission
  is intentional.
- **It does not define a dark palette.** §5 does not specify one, and inventing brand colours outside
  `tokens.ts` would break the rule the package exists to enforce. The *mechanism* ships —
  `themeSelector()`, `darkThemeOverrides`, a selector-agnostic serialiser — and the override map is
  empty until approved values exist.

## Usage

```ts
import { colour, rem, typeStyle, media } from '@tmm/design-tokens'
import { cssVar } from '@tmm/design-tokens/css-variables'

typeStyle('display.xl')   // { fontSize: '3rem', mobileFontSize: '2.25rem', lineHeight: 1.15, … }
cssVar('colour', 'brand', 'amberDeep')   // 'var(--tmm-colour-brand-amber-deep)'
```

A Tailwind config references the **variables**, never the values — a config compiled against hex is
frozen at build time, one compiled against `var()` can be re-themed at runtime:

```ts
import { tailwindTheme } from '@tmm/design-tokens/tailwind-theme'
```

The stylesheet is imported as a file:

```ts
import '@tmm/design-tokens/globals.css'
```

## `globals.css` is a build artefact

It is **committed** — so the app never depends on a generation step at runtime, and so a reviewer can
see the diff a token change produces — and it is **generated**, never hand-edited.

```bash
npm run generate       --workspace @tmm/design-tokens   # rewrite it
npm run generate:check --workspace @tmm/design-tokens   # CI form; non-zero when stale
```

`globals.css.test.ts` asserts the same thing, so a token changed without regenerating fails the test
run. Without that check the failure mode is silent: the site renders the old colour indefinitely with
no error and no warning — exactly the drift §5.1 exists to prevent. The banner deliberately carries
**no timestamp**; a file that stamps its own generation time changes on every run, which makes the
drift check unusable and trains reviewers to skim past the diffs that matter most.

## Running the tests

No install required — Node 22.6+ strips the types natively.

```bash
node --test --experimental-strip-types packages/design-tokens/src/*.test.ts
```

## Open against this package

| | |
|---|---|
| **§42.1 #10** | The display and body typefaces are not finally chosen. `Fraunces` and `Inter` are the defaults, both variable fonts with metric-matched fallbacks (§29.3). Changing either is a one-line edit in `tokens.ts`. |
| **§5.5** | Ratios are computed from the hex and asserted, so they cannot drift. What remains open is the *design* consequence: §5.5's own amber-fill button was measured non-compliant and replaced, and `brand.amber` is now legal only as a decorative fill — never for text, borders, icons or focus rings. Both need sign-off from whoever owns the brand. |
| **§5.3 vs §5.3a** | §5.3 says "two shadow levels only"; §5.3a adds the amber `glow` for product-card hover. The later section wins and the exception is flagged at the token. |

## Files

| File | Contents |
|---|---|
| `src/tokens.ts` | Colour, typography, spacing, radius, elevation, motion, aspect ratio, targets, breakpoints |
| `src/index.ts` | Typed helpers, px→rem, colour resolver, media queries, reduced-motion constant |
| `src/css-variables.ts` | `--tmm-*` custom properties, the shadcn/ui alias layer, theme serialisation |
| `src/globals.css.ts` | The pure generator for `globals.css`, plus the drift check |
| `src/generate-globals-css.ts` | The only impure file: writes the artefact to disk |
| `src/tailwind-theme.ts` | The Tailwind v4 `@theme` block, mapped to the variables |
| `src/globals.css` | **Generated.** Do not edit. |
| `src/contrast.test.ts` | §5.5's contrast rules asserted rather than commented |
| `src/globals.css.test.ts` | The drift check, determinism, and the token→CSS invariants |
