# The Melted Muse — Decision Register

**Status:** Ruled. Sprint 0 is unblocked and implementation has begun.
**Date of ruling:** 2026-07-28
**Ruled by:** Owner (Chetanya Dabi), instruction: *"resolve all the blockers and go ahead."*
**Recorded by:** Technical Architect

This file is the written sign-off the roadmap's `E0.1` demands and the architecture document's §0
was waiting on. It resolves every item on `IMPLEMENTATION_ROADMAP.md` §10 (blocking list): the six
technical decisions **D1–D6** and the six source-document contradictions **C1–C6**.

**Rule of precedence from here on:** planning document → this file → `TECHNICAL_ARCHITECTURE.md` →
`IMPLEMENTATION_ROADMAP.md`. Where this file and the planning document disagree, this file wins,
because every entry below exists precisely to settle something the planning document left open or
said twice in two ways.

**Reversal cost is stated for each.** None of these is free to change after the sprint named in the
*Locked after* column — that column is the honest deadline for a different answer, not a formality.

---

## 1. Technical decisions

### D1 — Commerce engine → **Medusa v2, self-hosted, with Razorpay hosted fields**

| | |
|---|---|
| **Ruling** | Medusa v2 (Node/TypeScript), self-hosted on **Render (Singapore) with Neon Postgres** — see [ADR 0003](../adr/0003-hosting-platform.md) — Razorpay hosted fields for card data |
| **Rationale** | Roadmap §1 D1 in full. Four of this specification's non-negotiables live *inside* checkout, not before it: capacity-gated delivery dates (§21.4, §38.2), COD rules by value + pincode + custom-item flag (§18.2, §20.1), the hide-invoice flag (§8.1, §12.2), and server-computed personalisation pricing (§27.2). A hosted checkout makes each of those an app, a workaround, or a Plus upgrade. PCI scope stays SAQ-A either way because Razorpay carries the card data in both options. |
| **Assumption this rests on** | **No festive launch date inside 12 weeks, and a continuing developer relationship after launch.** Both are the conditions roadmap §1 D1 attaches to this recommendation. If either is false, say so now — this is the one ruling on this page whose reversal is a restart rather than a refactor. |
| **Locked after** | **Sprint 3.** A change after S3 is a restart, not a refactor (risk R1). |
| **Cost if reversed** | Shopify → architecture §3, §5, §6, §7, §8 substantially rewritten; ~2 weeks of plan returned; the three mechanisms above downgraded to workarounds. |

Closes gap **G1** (engine not named). Everything in the plan was unestimable until this line.

### D2 — Service topology → **modular monolith; one backend, one PostgreSQL**

| | |
|---|---|
| **Ruling** | One deployable backend, one Postgres database, schema-per-module. Commerce, personalisation, proofing, production, delivery-promise and compliance are Medusa modules in one repository, communicating through typed in-process interfaces — not HTTP. |
| **Separately deployed anyway** | Workers (render / print artefact / messaging / index sync / retention / outbox dispatch) — CPU-bound, bursty, and a rendering crash must never take checkout with it. Plus the vendor-owned pieces: media pipeline, search, CMS. |
| **Rationale** | §41.2's own assumptions — one maintainer, order volumes in the tens per day. A network boundary between the cart and the design that prices it buys nothing at that volume and costs distributed transactions on the cart↔design path, two pipelines, two secret stores, and the near-certainty of design and order disagreeing about state. SOLID is satisfied by module boundaries and dependency inversion, not by HTTP hops. |
| **Extraction path** | Module interfaces are defined so personalisation can be lifted into its own service later without changing a caller. That is the correct time to pay the cost — if load ever justifies it. |
| **Locked after** | Sprint 2 (schema boundaries set). |
| **Cost if reversed** | Two services → +1 sprint, distributed transactions on the cart↔design path, two deployment pipelines. |

Supersedes §27.1's two-runtime split. Implements improvement **I1**.

### D3 — Production artefacts → **typed, with manual embroidery digitising**

| | |
|---|---|
| **Ruling** | A `production_artefact` abstraction with a `type` discriminator: `print_raster` (t-shirt DTF/DTG), `print_vector` (candle label, box sleeve), `embroidery_stitch` (teddy). Embroidery stitch files are produced by a **manual digitising task** in the proofing queue — created by the system, uploaded by staff or the digitising supplier, versioned against the approved proof. |
| **Rationale** | §14.1 says teddies are personalised by embroidery; §14.3 says the system generates a print-ready DPI/CMYK raster. An embroidery machine consumes a stitch file (DST/PES/EXP) from licensed digitising software — a partly manual craft step. **No renderer can generate it.** As the document is written, the teddy production path has no artefact at all. |
| **Consequences** | The teddy proof shows a *rendered simulation*, and the §36.2 step-8 QC compares the physical stitch-out to the approved proof, not to a file. A digitising supplier must be identified before Sprint 4 (risk R2). |
| **Locked after** | Sprint 0 — it is a schema decision. |
| **Cost if reversed** | Reverting leaves the teddy line with no production path. This one is not reversible in any useful sense. |

Closes gaps **G5** and part of **G4**.

### D4 — Order state ownership → **`order.lifecycle_state` is the single operational machine**

| | |
|---|---|
| **Ruling** | The commerce engine's own statuses stay authoritative for **money** (`payment_status`) and **shipment** (`fulfilment_status`). `order.lifecycle_state` implements §43.3 in full and is authoritative for **operations**. Transitions are the only writer. Guards live in one place. Every transition writes to `audit_log`. **No screen writes the column**, and no administrative override skips a state — exceptions are transitions carrying a reason code, so they appear in the data. |
| **Rationale** | §43.3 says state is stored, never derived, and defines one machine; an engine has its own. Two state machines over one order is exactly the failure §43.3's third bullet warns about, and it makes every operational metric in §34 unreliable. |
| **Locked after** | Sprint 0 — `E0.6` implements it before any screen that changes an order status exists. |
| **Cost if reversed** | Drift between the two machines; §34 metrics become unreliable. |

Implemented in `packages/order-lifecycle/`. Mitigates risk R6.

### D5 — Admin panel → **extend the engine's admin in place; no separate admin application**

| | |
|---|---|
| **Ruling** | Medusa's native admin serves products, variants, inventory, discounts, customers, shipping and taxes (7 of §21.5's 11 modules, zero build cost). The four screens the owner lives in — **orders, proofing queue, inventory alerts, founder dashboard** — are built as **custom routes and widgets inside that same admin**, not as a separate Next.js application. Content and SEO go to the CMS. |
| **Rationale** | This is the one place `IMPLEMENTATION_ROADMAP.md` D5 (separate custom admin app) and `TECHNICAL_ARCHITECTURE.md` A5 (extend in place) disagree. **A5 wins** — it is the later artefact and the cheaper one: Medusa v2's admin extension API gives custom routes first-class treatment, so we get authentication, RBAC, layout and the design system for free instead of rebuilding them. A separate app costs +2–3 sprints and a second auth integration for no capability we need. |
| **Locked after** | Sprint 3. |
| **Cost if reversed** | Separate app → +2–3 sprints, second auth surface. |

### D6 — Auth topology → **engine identity for both surfaces; proof links outside auth entirely**

| | |
|---|---|
| **Ruling** | Storefront customers use the engine's customer accounts (guest checkout remains first-class per §18.2). Admin uses the same identity provider with **mandatory 2FA** (§30.1) and role claims — `owner` / `manager` / `staff` / `production` — enforced per transition, not per screen. **Proof approval links carry no session:** signed, single-purpose, expiring tokens, one order, one action, revoked on use (§43.4). |
| **Rationale** | Follows D2 — one backend means one identity surface. Proof links must work from a WhatsApp message on a phone the customer has never logged in on; putting them behind auth would kill the approval rate the whole pipeline depends on. |
| **Locked after** | Sprint 4. |
| **Cost if reversed** | Managed auth provider → a migration of customer credentials, which is unpleasant but bounded. |

### D7 — First approved install → **`typescript` and `@types/node`, dev-only**

| | |
|---|---|
| **Ruling** | Two dev dependencies at the monorepo root: `typescript` (**5.9.3** — see D9; briefly 7.0.2, which Next.js 15 cannot load a `next.config.ts` under) and `@types/node` (24.x), both exact-pinned. Nothing at runtime. The zero-runtime-dependency property of the Sprint 0 domain packages is unchanged. |
| **Rationale** | Node's `--experimental-strip-types` **erases** types; it does not check them. Until this install, `tsconfig.base.json`'s strictness was aspirational — no file in the repository had ever been type-checked, and `.github/workflows/ci.yml` said so in its own guard: *"this gate activates with the first approved install."* `@types/node` follows necessarily: three packages declare `types: ["node"]` because they use the native test runner. |
| **Also required** | A root `tsconfig.json` did not exist, so the `typecheck` script (`tsc --build`) failed with TS6053 before reaching any source. Added as a solution root holding no source of its own (`files: []`) plus a `references` entry per project. `packages/contracts` had no `tsconfig.json` and was therefore unchecked; added. |
| **Locked after** | Not locked. Reversible at any time by removing both packages. |
| **Cost if reversed** | Types stop being checked; CI's `typecheck` and `lint` gates return to skipping. No source change required. |

Activates roadmap task **E0.8**'s type gate. Recorded per owner instruction, 2026-07-28: *"yes fix the blocker."*

### D8 — Lint toolchain → **`eslint@9` + `@medusajs/eslint-plugin`, with `jiti@2` pinned at the root**

| | |
|---|---|
| **Ruling** | Three dev dependencies. In `apps/backend`: `eslint@^9` and `@medusajs/eslint-plugin@2.18.0`. At the root: `jiti@^2`. Nothing at runtime. |
| **Why it was needed** | `.github/workflows/ci.yml` calls `npm run lint`, and no such script existed — so the job failed the moment D7's lockfile made the gate active. A root `lint` script now delegates to workspaces with `--if-present`, which exposed that `apps/backend/eslint.config.ts` imports `eslint/config` and `@medusajs/eslint-plugin`, neither of which was declared. |
| **Why the versions are pinned the way they are** | Two resolution traps, both worth writing down because they will recur on the next machine. **(1)** `@medusajs/eslint-plugin@2.18.0` declares a peer of `eslint@^8.57.0 \|\| ^9.0.0`; npm's default resolution takes eslint 10 and the install fails outright with `ERESOLVE`. Pin to `^9`. **(2)** `jiti` is what eslint uses to load a *TypeScript* flat config. Tailwind 3.4 — pulled in transitively by `@medusajs/admin-bundler` — depends on `jiti@^1`, and npm hoists that v1 copy to the root where the hoisted eslint resolves it first. The result is `Linting failed to run: outdated version of the 'jiti' library`, even with `jiti@2` correctly installed inside `apps/backend`. Declaring `jiti@^2` at the root wins the hoist; npm nests v1 under Tailwind, which still works. |
| **Locked after** | Not locked. Reversible by removing the three packages and the `lint` script. |
| **Cost if reversed** | The §43.6 lint gate stops running. No source change required. |

Activates the lint half of roadmap task **E0.8**. Recorded per owner approval, 2026-07-28.

### D9 — Storefront scaffold → **Next.js 15 + React 19 + Tailwind v4, and TypeScript pinned to 5.x**

| | |
|---|---|
| **Ruling** | `apps/storefront` scaffolded on Next.js 15.5.22, React 19, Tailwind CSS v4 and `@tmm/design-tokens`. Backend and workers are **not** scaffolded here — they follow D1's Medusa work, not the design system. |
| **Next 15, not 16** | 16.2.12 is current, but `TECHNICAL_ARCHITECTURE.md` §3.1 specifies Next.js 15 and that is locked. Moving to 16 is a separate ruling, not a scaffold-time default. |
| **TypeScript pinned to 5.9.3** | D7 installed `typescript@latest`, which resolved to **7.0.2**. Next 15 cannot load a `next.config.ts` under it — the config loader calls `ts.sys.fileExists` and TypeScript 7's JavaScript API does not expose it, so the build dies with `Cannot read properties of undefined` before compiling a line. The whole monorepo type-checks clean on 5.9.3. **Do not let a `typescript@latest` creep back in** until Next supports the 7.x API. |
| **The duplicate-React trap** | Medusa's admin needs React 18 and npm hoisted *it* to the root, where `next` also lives — so Next's runtime loaded 18 while the app loaded 19, and every prerender died with `Minified React error #31`. Aliasing `react` in `next.config.ts` looks like the fix and is not: the alias is global and captures Next's own `react-server` imports, turning the failure into a different and more confusing one. It is fixed by declaring React 19 at the **root** so it wins the hoist, leaving Medusa's `^18.3.1` to nest. See OQ9. |
| **Stylesheet is generated, never authored** | `app/globals.css` is a committed build artefact produced by `scripts/generate-app-css.ts`, carrying only `@import "tailwindcss"` and the `@theme` block. The palette arrives via `import '@tmm/design-tokens/globals.css'` in the layout — resolved by the bundler, not by a CSS `@import` — which keeps every declaration in `apps/` a `var()` reference and `apps/` clean under the §5.1 `no-raw-hex` gate at full strength. |
| **Locked after** | Sprint 1. |
| **Cost if reversed** | The storefront is a scaffold plus one placeholder page; discarding it costs a day. The React-hoisting and TypeScript findings above outlive it and would have to be rediscovered. |

Verified end to end: `next build` succeeds, and the compiled stylesheet resolves
`.bg-surface-page → var(--color-surface-page) → var(--tmm-colour-surface-page) → var(--tmm-colour-brand-cream)`.
Unblocks roadmap **E1**, the §5.4 component library. Recorded per owner approval, 2026-07-28.

### D10 — Component library tooling → **Radix primitives + Storybook, both in `packages/ui`**

| | |
|---|---|
| **Ruling** | Four Radix primitives as runtime dependencies of `@tmm/ui` (`react-dialog`, `react-accordion`, `react-toast`, `react-radio-group`), and Storybook 10 with the **Vite** builder as dev dependencies. Nothing added to the storefront or the backend. |
| **Why Radix** | `TECHNICAL_ARCHITECTURE.md` §3.1 already specifies it, and the five components it covers are the ones where §33 is hardest: focus trapping, Escape handling, `aria-expanded` wiring, roving tabindex. §33 puts the **cart drawer** on the purchase path — a hand-rolled dialog that leaks focus to the page behind does not fail loudly, it fails for the customers least able to recover, on the screen where the money is. 27 packages, zero new vulnerabilities. |
| **Why the Vite builder, not Next** | `packages/ui` must stay usable by the Medusa admin (D5) as well as the storefront. A Storybook that only boots inside Next would quietly make the library Next-only. |
| **Storybook renders the real theme** | `.storybook/preview.css` is a **generated artefact**, composed from `@tmm/design-tokens` by `scripts/generate-storybook-css.ts` — the same arrangement as the storefront's entry stylesheet, and for the same reason `generate-globals-css.ts` deliberately emits no Tailwind artefact of its own: one `@theme` block with two committed homes is the drift the token package exists to prevent. Each CONSUMER composes its own. If Storybook and the storefront diverged, §32's visual regression would test a design system nobody ships. |
| **Two traps worth recording** | **(1)** A CSS `@import` of a bare package specifier is resolved by the bundler's CSS pipeline, which does **not** honour a package `exports` map — it fails with an opaque `resolveExportsOrImports` error. Token CSS is imported from JavaScript in `preview.ts` instead. **(2)** Tailwind v4's automatic content detection walks up to the repository root and scans the whole monorepo, including `apps/backend`'s Medusa tree, where it dies on a manifest it cannot read. `source(none)` plus an explicit `@source` scope fixes it and is correct anyway. |
| **Locked after** | Sprint 2. |
| **Cost if reversed** | Dropping Radix means hand-rolling five components' worth of focus and keyboard behaviour, and re-testing all of it. Dropping Storybook removes E1's acceptance surface and §32's visual-regression basis. |

Completes roadmap **E1**'s component work: all thirteen §5.4 components built, each with a
`.stories.tsx` covering the states §5.4 lists. Chromatic is not yet wired, so §32's visual regression
does not run. Recorded per owner instruction, 2026-07-29: *"Complete E1."*

### D11 — Contract codegen → **`openapi-typescript`, dev-only, output committed**

| | |
|---|---|
| **Ruling** | One dev dependency in `packages/contracts`: `openapi-typescript@^7`. It generates `src/generated.ts` from `openapi.yaml`; that file is **committed**, and `npm run contracts:check` regenerates it to a temp path and fails if the committed copy is stale. Nothing at runtime, nothing in any app. |
| **Why it was needed** | The package's own description promised *"types are generated from it and CI fails on divergence"* and no types were generated. §43.4 and roadmap **E0.5** both require generated types **on both sides**; what existed was a parity test comparing two enum blocks by reading the YAML as text. That checks a contract is not contradicted — it does not give either side a type to compile against. |
| **Why the output is committed, not built on install** | A consumer must be able to read the types it compiles against without running a generator first, and a committed artefact is one a diff can catch. The gate then asks the right question — *does this file match the spec right now* — rather than `git diff`'s question, *has this file been edited since the last commit*, which is true for legitimate work in progress and false for a `generated.ts` that was committed already stale. |
| **What it found immediately** | **`openapi.yaml` was not valid YAML.** One `description:` contained `` `valid: false` `` unquoted, so a colon-space inside a plain scalar broke the parse at line 163. Every reader to date had been the parity test, which reads the file as text — so a spec that no parser could load had been merged, and would have stayed that way until the first person tried to generate a client from it. |
| **Locked after** | Not locked. Reversible by deleting the package, the two scripts and the CI job; `generated.ts` would then be hand-maintained, which is the state §43.4 exists to forbid. |
| **Cost if reversed** | The spec→types direction stops being checked. The types→implementation direction (`contract-parity.test.ts`) is unaffected. |

Completes roadmap **E0.5** and improvement **I3**. Recorded per owner approval, 2026-07-29.

### D12 — RBAC → **§8's capability grid as a pure package, and `can()` never returns a boolean**

| | |
|---|---|
| **Ruling** | A new zero-dependency package, `@tmm/rbac`, holding TECHNICAL_ARCHITECTURE.md §8's fourteen capabilities × four staff roles as a frozen table. `can(role, capability)` returns `allow`, `deny`, or `allow_within` carrying a **scope**. Denials carry everything an audit row needs; the package builds the row and never writes it, exactly as `@tmm/order-lifecycle` names effects without performing them. |
| **Why a package and not a helper in the backend** | §8 says the answer is checked server-side *and* used by the admin UI to disable what a role cannot do. Two consumers, one answer. A helper inside `apps/backend` would be copied into the admin, and the copy is where the two drift. |
| **Why not a boolean** | Four of §8's fifty-six cells are qualified — *production-relevant only*, *pack/ship*, *production consumption only*, *capped*. A boolean has nowhere to put the qualifier, so it drops it, and the qualifier **is** the control: "production may adjust stock for production consumption" reduced to "production may adjust stock" is a stock-fraud control removed by a type choice. |
| **Why a table rather than conditionals** | Same reason §43.3's transitions are data. A `switch` hides the cells that are *missing*, and the default it would fall back to is the whole argument — `deny` by default is safe but silent, `allow` by default is escalation by omission. Neither is a decision, and §30.1 asks for least privilege to be decided. The test walks all fifty-six. |
| **Why `system` and `customer` are denied with their own code** | `ActorRole` has six members because the lifecycle machine must name everyone who can *cause* a transition; only four are staff. The outbox dispatcher legitimately transitions orders, and someone wiring it through this matrix would break the payment path — so `not_an_admin_role` is distinct from `capability_not_granted`, and §8's "repeated denials are a signal" stays a usable signal. |
| **The deliberate asymmetry** | An unrecognised role claim is **downgraded** to `staff` when deciding *who* someone is (OQ12 — a broken claim should not lock a fulfilment account out of viewing an order) and **denied** when deciding *what they may do*. Downgrading at the authorisation step would hand a malformed claim every capability `staff` happens to hold. |
| **What it surfaced** | Thirteen of §8's fourteen rows are answerable from the document. The manager refund cap is not — §8 says `⚠️ capped` and names no figure. The package ships **without one**: the scope note instructs the caller to refuse a refund when no cap is configured rather than treat an unset cap as unlimited. Raised as **OQ20**. |
| **Locked after** | Not locked. The table is data; a capability or a role is an edit plus the test that walks them. |
| **Cost if reversed** | Every route handler decides for itself again, which is the state this replaced — two admin routes already record the actor's role without checking a capability against it, and one had invented its own two-member role type. |

Completes roadmap **E0.11**'s "RBAC roles defined". The other two thirds of E0.11 — a secret manager
and 2FA on all admin accounts — are account and infrastructure work and remain owner-owned.

### D13 — E1's cross-cutting bullets → **motion and image ratios are shared modules, not per-component habits**

| | |
|---|---|
| **Ruling** | Two additions to `@tmm/ui`, no new dependencies. `motion.ts` holds §5.3a's three named motions plus three neutral primitives as class strings; `image-slot.tsx` holds all five §5.6 ratios as one component taking the **role** rather than the number. Both are exported from the barrel and as subpaths. |
| **Why a vocabulary and not tokens alone** | The tokens already existed and were already correct. What did not exist was the named motion as one thing to reach for — so every component assembled its own from a property, a duration and a curve. That is right in the first fifteen components and wrong in the twentieth, which picks `standard` where `micro` was meant on a card in a grid of forty. §5.3a's whole premise is that these motions are *recognisable*; one assembled fresh each time is not a vocabulary. |
| **Why the class maps are written longhand** | Tailwind v4 finds classes by scanning source **text**. A class name built at runtime generates no CSS and fails silently — it lands in the DOM, matches no rule, and the element simply does not animate. So `duration` and `RATIO` are spelled out rather than derived from the token objects, with `satisfies Record<Token, string>` restoring what the loop would have given: add a token and the file stops compiling until it is written out. |
| **Why `@source` was widened to `.ts`** | Same mechanism, one step out. Storybook's generated stylesheet scanned `.tsx` only, so `motion.ts` was inert — every motion present and none of them animating. Widened to `{ts,tsx}`, then `.test.ts` excluded again **specifically because** `no-authored-values.test.ts` names Tailwind's default palette in a regex as the list of colours a component may not use: scanning it would generate that palette, and the file forbidding those colours would be the reason they exist. |
| **What the tests assert that types cannot** | That each duration points at *its own* token (a copy-paste leaving `panel` mapped to `standard` type-checks perfectly); that `duration-200` is refused, being a Tailwind built-in that works and is therefore invisible to review; that exactly one transition property is used, from a four-member allow-list, so `transition-all` cannot animate geometry across a catalogue grid; and that **all four** durations are zeroed under `prefers-reduced-motion` — the design-tokens suite checks one, and the two it misses are the longest motions on the site. |
| **The one test that checks prose** | `wickCatch` is safe only on a layer *above* the hero, never on the hero image, because the hero is the likeliest LCP element and `motionBudget.allowedOnLcpElement` is `false`. No type expresses that and no linter catches it, so the doc comment is the only guard — and a test asserts it is still there. A future tidy-up that removes it fails, and says why. |
| **Budget** | 0KB against §5.3a's 15KB cap. These are class strings; the motion is CSS. A test fails if the vocabulary exceeds a kilobyte of strings, at which point "obviously free" needs arguing rather than assuming. The budget stays whole for the studio's live preview (E4.9). |
| **What was deliberately not done** | `product-card.tsx` keeps its own 4:5 slot and its own hand-written transitions. Both work. Adopting the shared modules there is a refactor of working code and needs its own approval. |
| **Locked after** | Not locked. Both are data plus a test; a sixth motion or a sixth ratio is an edit. |
| **Cost if reversed** | Every E3 page invents its own image box and its own transitions again — which is not one visible mistake but four components that each reserved space slightly differently, none of which looks wrong alone, and together spend §29.1's CLS budget. |

Completes roadmap **E1**'s remaining three bullets — motion vocabulary, fixed aspect-ratio image
slots with fallbacks, and the accessibility baseline. **All five E1 bullets are now built.** What
remains open on E1 is tooling and is owner-blocked: **Chromatic** needs a project token before §32's
visual regression can run, and **axe** does not yet run against the Storybook build (§33.3 covers the
storefront purchase path only).

---

### D15 — WhatsApp deferred → **email is the sole automated channel at launch**

| | |
|---|---|
| **Ruling** | **WhatsApp Cloud API is out of Phase 1.** BSP submission (`E0.12`) is not made, the WhatsApp Business Account is not provisioned (`E0.13`), and no launch flow depends on a WhatsApp send. Every §23.1 transactional message — order confirmation, proof ready, both chases, cancellation, shipped, delivered, payment recovery — ships on **email only**. The nine drafts in [`docs/archive/whatsapp-templates.md`](../archive/whatsapp-templates.md) stay in the repository, finished and unsubmitted. |
| **Owner instruction** | *"skip whatsapp for now"* — 2026-08-07. |
| **Why this is safe to do** | The architecture already refused to let WhatsApp be load-bearing. §23.1 names **email the guaranteed channel and WhatsApp additive**; risk **R4**'s mitigation is written as *"keep email as the guaranteed proof channel so the pipeline never depends on a single BSP approval"*; and [ADR 0002](../adr/0002-proof-non-response.md) states the chase sequence must never make WhatsApp the only attempt. Deferring it therefore removes a channel, not a mechanism. The proof link itself is unaffected: **D6** puts it outside auth entirely — a signed, expiring, single-purpose token works identically in an email. |
| **What this buys** | The one launch dependency with an *external calendar* and no substitute is removed. BSP approval ran days to weeks, could be rejected for mechanical reasons, and gated `E5.6`, `E5.8` and `E11`. It was the item most likely to hold a finished build. |
| **What this costs — stated plainly** | Proof approval by email will convert **worse** than by WhatsApp, and the proof loop is the pipeline every personalised order passes through. §36.2's chase sequence now has one channel to fail in, so email deliverability stops being hygiene and becomes a **launch-critical dependency**: SPF, DKIM, DMARC and a warmed sending domain are now `E11` work, not `E12` polish. If approval rates disappoint after launch, this is the first thing to reverse. |
| **What is explicitly *not* deferred** | **Click-to-chat stays.** A published `wa.me` link and the WhatsApp number in §15.2's trust set need no BSP, no template and no API — they are a phone number on a page. §15.2's "published contact and WhatsApp" ships as written. What is deferred is the *automated Cloud API send*, nothing else. |
| **What the code must keep** | The notification layer stays **channel-pluggable** — templates addressed by event and locale, dispatched through the outbox (**I4**), with the channel a row rather than a branch. WhatsApp returns as an adapter or it returns as a rewrite, and the difference is decided now, while there is exactly one channel to design against. `consent_record` keeps **all three** §30.3 consents including WhatsApp marketing; the column is free today and a migration later is not. |
| **Locked after** | **Not locked, and deliberately cheap to reverse** — but reversal has a lead time that code cannot shorten. Submitting to the BSP the week WhatsApp is wanted means waiting days to weeks with a finished build. If it is wanted for launch, submit before **S5**. |
| **Cost if reversed** | Low in code — one adapter behind the existing outbox and the nine drafts, which stay current — and unavoidable in calendar. The expensive mistake is not deferring it; it is letting the notification layer harden around a single channel in the meantime, which the row above exists to prevent. |

---

### D16 — Displayed prices are **GST-inclusive**; tax is extracted, never added

| | |
|---|---|
| **Ruling** | Every price in the system — product page, cart, checkout, the amount handed to Razorpay — is **inclusive of GST**. The taxable value and the CGST/SGST/IGST split are back-computed from it at invoice time by `@tmm/tax-invoice`. Nothing anywhere adds a tax component to a total. |
| **Why** | ₹1,299 on the product page must be ₹1,299 at the payment screen. Indian retail quotes the price paid; a checkout that adds 18% at the last step is the most reliable way to lose an Indian cart, and §18.2's "no surprises at checkout" says so directly. |
| **What follows from it, and is not optional** | (a) `computeCartTotals` produces the amount charged, full stop — there is no later tax step to forget. (b) `splitTaxInclusive` runs `taxable = inclusive × 10000 / (10000 + rate_bps)`, which is **not** interchangeable with adding tax to a net price; the two differ by a paisa often enough to matter across a year. (c) Rates are **basis points**, never percentages — 0.18 is not representable and 5,000 invoices multiplied by an inexact rate drift. |
| **The conflict this creates, and its resolution** | Two invariants both have to hold and they fight on roughly half of all amounts: **taxable + tax must equal what was charged** (or the invoice does not tie to the payment, and §11.3's nightly reconciliation reports a discrepancy with no order attached), and **CGST must equal SGST** (they are two halves of one rate; an invoice printing ₹58.51 and ₹58.50 is visibly wrong and wrong on the return). An odd number of paise of tax cannot satisfy both naively. **Resolution: move one paisa out of tax and into the taxable value**, so the tax is even and halves cleanly. The inclusive total is untouched, the halves are equal, and the paisa lands where it understates nothing. Asserted across a range of amounts at every legal rate, in both supply types, rather than at hand-picked points. |
| **Where the rate and HSN code come from** | Variant metadata. **A missing one refuses checkout rather than defaulting** — see `apps/backend/src/lib/checkout-cart.ts`. A defaulted rate produces an invoice that is *plausible and wrong*: the customer pays the right total (prices are inclusive, so nothing moves), the document looks correct, and the tax filed against that HSN code is wrong until somebody notices at a return. There is no error and no symptom. Refusing is loud, immediate, and fixable in the admin in thirty seconds. |
| **Locked after** | **Effectively locked at the first real invoice.** Flipping to tax-exclusive display afterwards means every price in the UI, the extraction direction in `@tmm/tax-invoice`, and a year of filed documents that were computed the other way. |
| **Cost if reversed** | High and rising with order count. This is the one E7 decision whose reversal is a re-pricing exercise rather than a refactor. |

Implements **G7** and §30.4. The gapless serial that carries it is a row lock in
`apps/backend/src/modules/compliance/service.ts` — **not** a Postgres `SEQUENCE`, because `nextval`
does not roll back: a checkout that allocates 47 and then fails leaves 47 consumed and never issued,
which is a gap in the one series where a gap is a statutory problem, produced by the mechanism chosen
to prevent gaps.

---

## 2. Source-document contradictions — rulings

| # | Conflict | **Ruling** | Reasoning |
|---|---|---|---|
| **C1** | Proof non-response: §14.5 auto-approve after 72h vs §43.3 `cancelled_no_response` + refund | **§43.3 wins — chase at 24h and 72h, then cancel and refund at the cut-off.** Never guess and produce. | It is the later decision; it carries no liability for producing a misspelled gift that cannot be resold (§30.4); and §36.2 step 6's "proceed" only ever made sense for proofs the customer never disputed. The clock starts at `proof_sent`. The machine refuses to cancel until both chases are recorded (`REQUIRED_CHASE_ATTEMPTS = 2`) — a customer is not refunded because one message went unread. **The cut-off hour itself is not stated in §43.3; the scheduler default is 96h (24h after the second chase) and is an owner input — see `docs/archive/OPEN_QUESTIONS.md` OQ3.** Published on the site as policy and stated on the proof itself. |
| **C2** | Upload cap: §14.4 15 MB vs §43.5 20 MB | **15 MB.** | The stricter of the two, and the one in the pipeline spec rather than in an acceptance story. One constant, in `@tmm/contracts`, consumed by the client validator, the server validator and the storage bucket policy — so the three cannot drift. |
| **C3** | Upload moderation: §14.4 has malware scan only; §43.5 implies a moderation gate | **Both. Automated pre-moderation, then human decision.** | Automated NSFW/violence pre-screening runs before the proofing queue and flags; a human still decides (§30.4). §30.3 notes uploads frequently show children — reducing staff exposure to illegal content is a duty-of-care matter, not only a UX one. Implements improvement **I5**. |
| **C4** | Touch targets: §5.4/§19 44×44 vs §33.1 24×24 | **44×44 is the house rule; CI asserts the WCAG 2.2 AA floor of 24×24.** | Stated once in the token spec so it is never re-litigated per component. The stricter number is a brand standard; the looser one is the legal floor, and the automated check enforces the floor while review enforces the standard. |
| **C5** | Launch conversion: §0.5 "1.2%+ at launch" vs §20.3 "0.8%–1.8% realistic first year" | **Restated: "conversion within the §20.3 range, measured after 100 orders."** | §0.5 is a *success criterion for the build*. Ship-gating on a number the document elsewhere calls the middle of a range is how a healthy launch gets called a failure — §20.1's own warning. Implements improvement **I11**. |
| **C6** | §25.1 and §29 both cite "§28" for Core Web Vitals budgets | **Budgets are in §29.** | Cross-reference error. Noted so the next reader does not chase it. |
| **C7** | §43.3 allows cancellation before `in_production` and refuses it after production *for personalised goods*. It is silent on a **non-personalised** order at or after `in_production` — the plain candle that has been poured but not yet handed over. | **Cancellation closes at handover, not at production start.** A non-personalised order may be cancelled from `in_production`, `remake` and `packed`: full refund, and the unit returns to stock. From `shipped` it is refused (`cancellation_window_closed`). A personalised order is still refused from `in_production` onward, with §30.4's reason. | The line is drawn on a physical fact rather than an internal milestone: while the goods are in the building they are still ours, so nothing is given away that cannot be sold again. `packed` gets an `unpack_order` effect ahead of `restock_unit` because that is warehouse work with a cost, not a database write. `remake` refunds but does **not** restock — that unit failed QC (§36.3) and must not re-enter sellable stock. Refusing after handover is what keeps returns out of Phase 1: §43.3 defines no return states, and inventing them here is the quiet policy authorship the lifecycle package exists to prevent. Both answers sit on the same transition rows, guarded, so the personalised case can never fall through to a generic `illegal_transition` and rob the customer of the §30.4 reason. **This must appear in the published cancellation policy (§9.2) and at checkout.** Resolves `docs/archive/OPEN_QUESTIONS.md` OQ2. |

---

## 3. Standing assumptions (correct these and dates move)

Stated rather than assumed silently, because every one of them changes the plan if it is wrong.

| # | Assumption | What changes if wrong |
|---|---|---|
| **S1** | **Team:** 1 tech lead / full-stack, 1 frontend, 1 backend, 0.5 designer, 0.5 QA, founder as product owner. Two-week sprints. | Every date in roadmap §7 moves. |
| **S2** | **No launch date pinned to a festive season inside 12 weeks.** | If false, D1 flips to Shopify and the plan is rebuilt around a hosted checkout. |
| ~~**S3**~~ | ~~Hosting: AWS ap-south-1 (Mumbai)~~ — **no longer an assumption. Ruled 2026-07-28: Render + Neon, Singapore** ([ADR 0003](../adr/0003-hosting-platform.md)) | Settled. The team is one operator, which is the exact condition architecture §17.2 attached to the lighter path. Costs ~40–60ms latency and moves residency out of India; both accepted in the ADR. Unexpected gain: Neon branching closes risk **R9** (per-PR backend previews). |
| **S4** | **A developer relationship continues after launch** (§26.3's condition on self-hosting). | If false, D1 flips. |
| **S5** | The §42.2 parallel owner track — **photography above all**, plus brand story, copy, packaging spec, unit economics — is starting now, not in Sprint 5. | §41.1 names photography as the most common cause of a delayed launch; E2's publish gate blocks on it (risk R12). |

---

## 4. Improvements adopted

All twelve from roadmap §4, unchanged: **I1** modular monolith · **I2** monorepo · **I3** contract-first
with generated types and shared Zod schemas · **I4** transactional outbox · **I5** automated
pre-moderation · **I6** `template.status` gated on a recorded physical sample · **I7** feature flags
from Sprint 1 · **I8** Delivery Promise as a first-class module · **I9** both homepage orders behind a
flag · **I10** audit log and stock ledger seeded from day one · **I11** restated conversion criterion ·
~~**I12** WhatsApp templates drafted in Sprint 0~~ — **adopted and then superseded by D15.** The
templates were drafted in Sprint 0 as I12 asked; the submission they were drafted for is deferred out
of Phase 1. The drafts are kept, not deleted — I12's purpose was to make approval a calendar item
rather than a Sprint 4 surprise, and a finished draft sitting ready is that purpose honoured, not lost.

---

## 5. Still outstanding — does not block Sprint 0, blocks launch

These are the owner's *commercial* decisions (§42.1) and the parallel non-build track (§42.2). Sprint 0
proceeds without them; Phase 1 cannot finish without them.

- §42.1 **#4** personalisation pricing model — needed by **S3** (E4.6 computes it server-side)
- §42.1 **#5** daily production capacity per capability — needed by **S3** (E6 gates delivery dates on it)
- §42.1 **#6** final launch product list — needed by **S2**
- §42.1 **#13** packaging specification and cost — needed by **S5**
- §42.1 **#2** launch date and festive targeting — **confirm now**; it is the condition under S2 above
- The remaining fourteen of §42.1's eighteen — needed before launch
- §42.2 next steps, photography first (risk R12)

---

## 6. Change log

| Date | Change |
|---|---|
| 2026-07-28 | Register created. D1–D6 and C1–C6 ruled. Sprint 0 implementation started. |
| 2026-07-28 | **D7** added — first approved install (`typescript`, `@types/node`, dev-only). Root `tsconfig.json` and `packages/contracts/tsconfig.json` created; the whole monorepo type-checks clean. |
| 2026-07-28 | **D9** added — `apps/storefront` scaffolded (Next 15, React 19, Tailwind v4). TypeScript re-pinned 7.0.2 → 5.9.3; D7 amended to match. `next build` verified green. |
| 2026-07-28 | **Hosting ruled: Render + Neon, Singapore** ([ADR 0003](../adr/0003-hosting-platform.md)). Supersedes assumption **S3** and the AWS clause in **D1**. `TECHNICAL_ARCHITECTURE.md` §0, §2, §3.3, §4, §7, §15, §16, §17, §21 and §22 updated to match. Risk **R9** closed. Owner ruling: team is one operator. |
| 2026-07-28 | Per-decision ADRs added under [`docs/adr/`](../adr/) — the location `TECHNICAL_ARCHITECTURE.md` §4 specifies. This register remains the index; ADRs carry the detail. |
| 2026-07-28 | **D8** added — lint toolchain (`eslint@9`, `@medusajs/eslint-plugin`, root `jiti@2`). Root `lint` script added, delegating to workspaces. All three CI gates now pass locally: 146 tests, `tsc --build` clean, `medusa lint` clean. |
| 2026-07-29 | **C7** ruled by the owner — cancellation of a non-personalised order closes at handover, not at production start. Three transition rows added to `@tmm/order-lifecycle`, two effects (`restock_unit`, `unpack_order`), `REFUSAL_RULES` narrowed to `shipped`. Resolves OQ2. Owed to the published policy (§9.2) before launch. |
| 2026-07-29 | **E0.10** — the sandbox order harness built and run green against a live server ([`docs/archive/e0-10-sandbox-order.md`](../archive/e0-10-sandbox-order.md)). Recorded **PARTIAL**: the walk cannot pass `pending_payment` until E7's Razorpay webhook exists, so the §43.6 gate stays open. |
| 2026-07-29 | **D11** added — `openapi-typescript`, dev-only, completing **E0.5**/**I3**. Found and fixed an unquoted `description:` that made `openapi.yaml` unparseable by any YAML reader. New CI job `contract-types` fails the build on spec↔types drift. |
| 2026-07-29 | **D12** added — §8's capability matrix built as `@tmm/rbac`, completing the code third of **E0.11**. Fifty-six explicit grants, scoped rather than boolean, cross-checked against `allowedActors` in `@tmm/order-lifecycle` so neither table can widen privilege alone. Raised **OQ20** (the manager refund cap has no figure anywhere in the source documents). |
| 2026-07-29 | **Priority sweep.** The owner ruled on every 🟠 open question that was not blocked by an external party. Four resolved, one deferred, one raised by a resolution. Details below. |
| 2026-07-29 | **D13** added — `bullmq` and `ioredis` approved, the first *runtime* dependencies in the repository (D7, D8 and D11 were all dev-only). Resolves **OQ16**: `apps/workers/src/queue/bullmq.ts` implements the existing five-method port, so nothing outside `src/queue/` changed to gain durability. Verified against a live Redis — dedupe by `jobId`, the policy's exponential retry ladder, and graceful shutdown. |
| 2026-07-29 | **D14** added — `ioredis` in the backend, and §30.1's rate limits built on it. Resolves **OQ22**: the `429` the contract had published since E0.5 is now reachable. Fail-**closed** on the two public routes that write (`/store/uploads/sign` mints a signed write URL and a row on every call), fail-**open** on the two that do not; a unit test asserts that classification so a new writing endpoint cannot be added with `failOpen: true` unnoticed. |
| 2026-07-29 | **C8** ruled — **HEIC and HEIF are accepted.** `openapi.yaml` now matches §14.4's allow-list; §43.4's contract-is-source rule made the disagreement a contract bug rather than a code one. HEIC has been the iPhone camera default since iOS 11, so the omission refused a *segment* at the one interaction that sells the product (§19). Resolves **OQ21**, raises **OQ23** — acceptance obliges transcoding (no browser outside Safari renders HEIC, so the studio preview and the proofing queue would both show an empty box), and neither the codec nor an answer on HEVC patent licensing exists yet. |
| 2026-07-29 | **C9** ruled — **the stock ledger keeps `sale` for a reservation.** No `reservation_created` value, no migration, and therefore no permanent split in an append-only history. Resolves **OQ18**. The consequence accepted: the stock report cannot distinguish reserved from paid, and the cost of reopening rises with every order — so the moment to change one's mind is before the first real one. |
| 2026-08-07 | **D15** added — **WhatsApp deferred out of Phase 1** on the owner's instruction. Email becomes the sole automated channel; the nine drafts are kept unsubmitted; click-to-chat is unaffected. Removes the one external-calendar dependency that had no substitute, and moves email deliverability (SPF/DKIM/DMARC, warmed domain) from E12 polish to **E11 launch-critical**. `E0.12` closed as **deferred**, not outstanding. |
| 2026-08-08 | **Supabase evaluated and deferred** ([ADR 0005](../adr/0005-supabase-evaluated.md)). Raised by the owner as a backend option; **Supabase is not a commerce engine**, so the real question was Postgres and storage under Medusa, replacing Neon and R2. Deferred, not rejected: its Mumbai region addresses both costs ADR 0003 accepted, but acting now would cost Neon branching — the mechanism that closed **R9** — for a latency improvement nobody has measured. **D1 and ADR 0003 both stand.** The host carries none of D1's lock (`pg_dump` portable), so the decision stays cheap; the trigger is p75 TTFB from India in RUM, or the first DPDP question. One cheaper check owed first: whether **Neon** has added Mumbai. |
| 2026-08-08 | **Checked: Neon has no India region**, and none announced — nearest is the Singapore region already in use. The hoped-for shortcut (same provider, change region, keep branching) **does not exist**, so ADR 0003's latency and residency costs are **structural, not temporary**: resolving them means leaving Neon, and the candidate set is wider than Supabase (RDS `ap-south-1` is ADR 0003's own superseded A7 column). Supabase Mumbai (`ap-south-1`) confirmed available. The deferral stands unchanged — the reasons were branching, pooling and an unmeasured latency figure, none of which this check moves. **Consequence to act on now:** the §9.2 privacy policy must be written for **Singapore** (E10), not drafted for Mumbai and corrected later. |
| 2026-08-07 | **E0.13 partially satisfied** — the owner confirms the **Razorpay account already exists**. Removes the KYC lead time from the S4 critical path; what remains for E7 is the sandbox key pair and, before go-live, the **webhook signing secret** ([`docs/secrets.md`](../secrets.md)) — `guardPaymentSignatureVerified` refuses without it, so the account existing is not yet the integration being ready. |
| 2026-08-08 | **D16** added, and **E7 built through the payment path.** Three pure packages — `@tmm/checkout` (§18.1 totals, §18.2/§20.1 COD, §27.2's reservation TTL, §23.1 recovery), `@tmm/tax-invoice` (§30.4's GST split, place of supply, HSN summary, **G7**'s gapless serial, credit notes) and `@tmm/payments` (Razorpay signature verification, webhook classification, amount reconciliation) — **188 tests**, three new CI gates. Backend: `invoice_sequence` + `invoice` in compliance with the row-locked allocator; a `payments` module (`cod_risk_rule`, `payment_attempt`, `recovery_link`); `POST /store/checkout`; `POST /hooks/razorpay`; `POST /store/checkout/recover`; and the reservation TTL sweeper. **`POST /hooks/razorpay` closes the E0.10 gate**: `guardPaymentSignatureVerified` has refused `payment_confirmed` since Sprint 0 for want of a boolean nothing produced, which is why [`e0-10-sandbox-order.md`](../archive/e0-10-sandbox-order.md) records the §43.6 walk as PARTIAL — that boolean now has exactly one producer, and it is a verified HMAC. Raised **OQ28** (§43.3 states no TTL figure; the default is 30 minutes and is an owner input). Cart endpoints, discount wiring and invoice issuance on both the prepaid and COD paths landed in the same pass; the storefront's `getCart` seam is wired to the real endpoint through a mapper. **Recorded in [`docs/archive/e7-cart-checkout-payments.md`](../archive/e7-cart-checkout-payments.md) as ◐ — code landed, goal not demonstrated:** nothing has been run, and that record lists the thirteen items that must be executed. **Still open on E7:** invoice *PDF rendering* (deliberate — the row is written inside the payment transaction because the number carries the statutory deadline and the PDF is a rendering of a row that already exists), refunds (blocked on **OQ20**), and R11's "tested under load" on the allocator. |
| 2026-08-08 | **E5 built** — the proofing and production pipeline. Two rulings were tested by it and both held. **D3** is now a database constraint rather than a convention: `production_artefact_origin_matches_type` refuses a rendered stitch file and an uploaded raster with equal firmness, so the teddy line's production path cannot be bypassed by a script. **C1** is obtained structurally rather than by arithmetic — a due chase always beats a due cut-off, so a chase that failed to send stays due forever and the scheduler can never reach `cut_off` until the message has actually gone out; an order with broken messaging is retried and visible instead of quietly refunded. **D15** changed nothing in the token path, which is the point of D6 putting the proof link outside authentication: the channel is a delivery detail. Seven open questions raised (OQ40–OQ46); **OQ43** and **OQ44** are the two worth reading. |
| 2026-07-29 | **OQ20 deferred to E7** by the owner. `@tmm/rbac` still holds no figure and still refuses rather than treating an unset cap as unlimited, so nothing can leak in the meantime. The three sub-questions (per refund or per order; whether owner approval may exceed it; fixed amount or share of order value) remain owed before the first refund is issuable. |
