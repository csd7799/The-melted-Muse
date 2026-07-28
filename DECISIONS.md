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
| **Ruling** | Medusa v2 (Node/TypeScript), self-hosted on **Render (Singapore) with Neon Postgres** — see [ADR 0003](docs/adr/0003-hosting-platform.md) — Razorpay hosted fields for card data |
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

---

## 2. Source-document contradictions — rulings

| # | Conflict | **Ruling** | Reasoning |
|---|---|---|---|
| **C1** | Proof non-response: §14.5 auto-approve after 72h vs §43.3 `cancelled_no_response` + refund | **§43.3 wins — chase at 24h and 72h, then cancel and refund at the cut-off.** Never guess and produce. | It is the later decision; it carries no liability for producing a misspelled gift that cannot be resold (§30.4); and §36.2 step 6's "proceed" only ever made sense for proofs the customer never disputed. The clock starts at `proof_sent`. The machine refuses to cancel until both chases are recorded (`REQUIRED_CHASE_ATTEMPTS = 2`) — a customer is not refunded because one message went unread. **The cut-off hour itself is not stated in §43.3; the scheduler default is 96h (24h after the second chase) and is an owner input — see `docs/OPEN_QUESTIONS.md` OQ3.** Published on the site as policy and stated on the proof itself. |
| **C2** | Upload cap: §14.4 15 MB vs §43.5 20 MB | **15 MB.** | The stricter of the two, and the one in the pipeline spec rather than in an acceptance story. One constant, in `@tmm/contracts`, consumed by the client validator, the server validator and the storage bucket policy — so the three cannot drift. |
| **C3** | Upload moderation: §14.4 has malware scan only; §43.5 implies a moderation gate | **Both. Automated pre-moderation, then human decision.** | Automated NSFW/violence pre-screening runs before the proofing queue and flags; a human still decides (§30.4). §30.3 notes uploads frequently show children — reducing staff exposure to illegal content is a duty-of-care matter, not only a UX one. Implements improvement **I5**. |
| **C4** | Touch targets: §5.4/§19 44×44 vs §33.1 24×24 | **44×44 is the house rule; CI asserts the WCAG 2.2 AA floor of 24×24.** | Stated once in the token spec so it is never re-litigated per component. The stricter number is a brand standard; the looser one is the legal floor, and the automated check enforces the floor while review enforces the standard. |
| **C5** | Launch conversion: §0.5 "1.2%+ at launch" vs §20.3 "0.8%–1.8% realistic first year" | **Restated: "conversion within the §20.3 range, measured after 100 orders."** | §0.5 is a *success criterion for the build*. Ship-gating on a number the document elsewhere calls the middle of a range is how a healthy launch gets called a failure — §20.1's own warning. Implements improvement **I11**. |
| **C6** | §25.1 and §29 both cite "§28" for Core Web Vitals budgets | **Budgets are in §29.** | Cross-reference error. Noted so the next reader does not chase it. |

---

## 3. Standing assumptions (correct these and dates move)

Stated rather than assumed silently, because every one of them changes the plan if it is wrong.

| # | Assumption | What changes if wrong |
|---|---|---|
| **S1** | **Team:** 1 tech lead / full-stack, 1 frontend, 1 backend, 0.5 designer, 0.5 QA, founder as product owner. Two-week sprints. | Every date in roadmap §7 moves. |
| **S2** | **No launch date pinned to a festive season inside 12 weeks.** | If false, D1 flips to Shopify and the plan is rebuilt around a hosted checkout. |
| ~~**S3**~~ | ~~Hosting: AWS ap-south-1 (Mumbai)~~ — **no longer an assumption. Ruled 2026-07-28: Render + Neon, Singapore** ([ADR 0003](docs/adr/0003-hosting-platform.md)) | Settled. The team is one operator, which is the exact condition architecture §17.2 attached to the lighter path. Costs ~40–60ms latency and moves residency out of India; both accepted in the ADR. Unexpected gain: Neon branching closes risk **R9** (per-PR backend previews). |
| **S4** | **A developer relationship continues after launch** (§26.3's condition on self-hosting). | If false, D1 flips. |
| **S5** | The §42.2 parallel owner track — **photography above all**, plus brand story, copy, packaging spec, unit economics — is starting now, not in Sprint 5. | §41.1 names photography as the most common cause of a delayed launch; E2's publish gate blocks on it (risk R12). |

---

## 4. Improvements adopted

All twelve from roadmap §4, unchanged: **I1** modular monolith · **I2** monorepo · **I3** contract-first
with generated types and shared Zod schemas · **I4** transactional outbox · **I5** automated
pre-moderation · **I6** `template.status` gated on a recorded physical sample · **I7** feature flags
from Sprint 1 · **I8** Delivery Promise as a first-class module · **I9** both homepage orders behind a
flag · **I10** audit log and stock ledger seeded from day one · **I11** restated conversion criterion ·
**I12** WhatsApp templates drafted in Sprint 0.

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
| 2026-07-28 | **Hosting ruled: Render + Neon, Singapore** ([ADR 0003](docs/adr/0003-hosting-platform.md)). Supersedes assumption **S3** and the AWS clause in **D1**. `TECHNICAL_ARCHITECTURE.md` §0, §2, §3.3, §4, §7, §15, §16, §17, §21 and §22 updated to match. Risk **R9** closed. Owner ruling: team is one operator. |
| 2026-07-28 | Per-decision ADRs added under [`docs/adr/`](docs/adr/) — the location `TECHNICAL_ARCHITECTURE.md` §4 specifies. This register remains the index; ADRs carry the detail. |
| 2026-07-28 | **D8** added — lint toolchain (`eslint@9`, `@medusajs/eslint-plugin`, root `jiti@2`). Root `lint` script added, delegating to workspaces. All three CI gates now pass locally: 146 tests, `tsc --build` clean, `medusa lint` clean. |
