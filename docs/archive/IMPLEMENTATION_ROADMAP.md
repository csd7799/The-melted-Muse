# The Melted Muse — Implementation Roadmap

**Derived from:** `Website_Planning_Document_v6.pdf` (v6.0, July 2026) — the single source of truth.
**Status:** Approved and in delivery. **Sprint 0 complete; Sprint 1 complete** (see §7.1).
**Author:** Technical Architect
**Rule of precedence:** Where this roadmap and the planning document disagree, the planning document wins — except where a contradiction inside the document itself is flagged in §2, which must be resolved by the owner before Sprint 1.

---

## 0. What I read and what I concluded

The document is unusually good. It is a strategy + specification document with a genuine technical blueprint (§26–§35), a real data model (§28), a real order state machine (§43.3), a real risk register (§41.1), and — rarest of all — an explicit refusal list (§40.2). §43.1 is correct that the PRD does not belong inside it.

So this roadmap does **not** restate the document. It does four things the document deliberately left undone:

1. Converts §39's four phases into **epics → tasks → sprints** with dependencies.
2. Names the **architectural decisions the document left open** — chiefly the commerce engine (§26.4 says "a hosted commerce platform *or* an open-source headless commerce backend", which is not a decision).
3. Lists the **technical gaps and internal contradictions** that will stop a developer mid-sprint.
4. Recommends **improvements**, each with a stated reason and a stated cost.

**The single most important conclusion:** the project's critical path is not the storefront. It is the **personalisation → proof → production-artefact pipeline** (§14, §36.2, §43.3). §41.1 already names under-scoping it as the top risk. This roadmap treats it as a separate workstream with its own sprint track, its own estimate, and its own physical-sample gate, exactly as §43.6 demands.

---

## 1. Architectural decisions still open (blocking)

These are not in §42.1's list of eighteen, because §42.1 lists *commercial* decisions. These are *technical* decisions of equal blocking weight. Each is expensive to reverse — which by the document's own test (§0.9) means it is a decision, not a build, and must be settled in Sprint 0.

### D1 — The commerce engine (blocks everything)

§26.2 chooses Path B. §26.4 does not choose the engine. The two candidates behave very differently against this specification:

| | **Medusa v2 (self-hosted)** | **Shopify (headless, Storefront API)** |
|---|---|---|
| Custom checkout UI | Full control — we build it in Next.js | Hosted checkout; customisation limited without Plus |
| COD rules by value + pincode + custom-item flag (§18.2) | Native to build | App or Plus Functions; constrained |
| Requested delivery date + capacity gating at checkout (§21.4) | Native | Cart attributes only; cannot block on capacity server-side |
| Proof-gated fulfilment (§43.3) | Native — our own state machine | Workable (post-payment), via order tags + custom app |
| Personalisation price computed server-side (§27.2) | Native — one server, one price | Requires custom line-item price via app/Functions |
| PCI scope | SAQ-A (Razorpay hosted fields) | SAQ-A |
| Tax / GST invoice with HSN + place-of-supply (§30.4) | We build it | We build it (Shopify India GST is partial) |
| Ops burden | We own uptime, backups, scaling | Shopify owns it |
| Cost shape | Infrastructure only | Monthly + transaction fees, rising with revenue |
| Time to launch | Reference: the longer end of 10–14 weeks | Reference: the shorter end |
| Platform lock-in risk (§41.1) | Low | Medium — mitigated by data export discipline |

**Recommendation: Medusa v2, self-hosted, with Razorpay hosted fields.**

**Why.** Four of this specification's non-negotiables live *inside* checkout, not before it: capacity-gated delivery dates (§21.4, §38.2), COD rules by value and pincode (§18.2, §20.1 — the RTO problem the document calls a top-three margin risk), the hide-invoice flag (§8.1, §12.2), and server-computed personalisation pricing (§27.2). Shopify's hosted checkout makes each of these an app, a workaround, or a Plus upgrade. Fighting a hosted checkout to deliver the exact mechanisms the document identifies as margin-critical is the same mistake §26.1 warns about in the opposite direction.

The document's own reasoning supports this: it recommends not rebuilding "checkout, payment retries, tax handling, fraud screening" — and Medusa *is* a proven engine for exactly those; we are not writing them from scratch. PCI scope stays at SAQ-A either way because Razorpay's hosted fields carry the card data in both options.

**Choose Shopify instead if** the owner answers "yes" to §42.1 #2 with a festive date under 12 weeks away, or if there will be no ongoing developer relationship (§26.3's condition).

### D2 — Modular monolith, not two services (recommended change to §27.1)

§26.4 and §27.1 place the personalisation service in its own runtime with its own datastore, separate from the commerce engine.

**Recommendation: one deployable backend, one PostgreSQL database, with hard module boundaries** — commerce modules and personalisation modules as separate NestJS/Medusa modules in one repository, communicating through typed in-process interfaces rather than HTTP.

**Why.** The document's own assumptions (§41.2) say "one developer or a small agency maintains the site after launch" and "order volumes in the tens per day". A network boundary between the cart and the design that prices it buys nothing at that volume and costs a great deal: distributed transactions when a cart line references a design, two deployment pipelines, two sets of secrets, cross-service auth, and the near-certainty of the design and the order disagreeing about state. §41.1 lists key-person dependency as a risk — two services doubles the surface one person must hold.

SOLID is satisfied by module boundaries and dependency inversion, not by HTTP hops. The interfaces are defined so the personalisation module can be extracted into its own service later without changing a single caller — that is the correct time to pay that cost, if load ever justifies it.

**Kept from §27.1 as genuinely separate:** the media pipeline (vendor), search (vendor), CMS (vendor), and the **render/print worker** (see D3), which must be a separate process because it is CPU-bound and must never block a web request (§27.2).

### D3 — Production artefacts are not all "print files" (gap in §14.3)

§14.1 states teddy bears are personalised by **embroidery**. §14.3 states the system generates "a high-resolution, print-ready file generated server-side at the specified DPI and colour profile."

An embroidery machine does not consume a DPI/CMYK raster. It consumes a stitch file (DST, PES, EXP) produced by digitising software, which is a licensed, partly manual craft step. **No renderer can generate it.** As written, the teddy production path has no artefact.

**Recommendation:** model a `production_artefact` abstraction with a `type` discriminator — `print_raster` (t-shirt DTF/DTG), `print_vector` (candle label, box sleeve), `embroidery_stitch` (teddy) — where the embroidery type is produced by a **manual digitising task** in the proofing queue, uploaded by staff, and versioned against the approved proof. This also means the teddy's proof shows a *rendered simulation*, and the QC step (§36.2 step 8) compares the physical stitch-out to the approved proof, not to a file.

Cost of not doing this: discovered in Sprint 4, it forces a schema change and a proofing-queue redesign after the admin screens are built.

### D4 — Order state ownership (gap between §21.5, §27.1 and §43.3)

§43.3 defines a single state machine and says "state is stored, never derived". A commerce engine also has its own order/payment/fulfilment statuses. Two state machines over one order is the exact failure §43.3's third bullet warns about.

**Recommendation:** the commerce engine's statuses remain authoritative for **money** (`payment_status`) and **shipment** (`fulfilment_status`). Our `order.lifecycle_state` column implements §43.3 in full and is authoritative for **operations**. Transitions are the only writer; guards are enforced in one place; every transition writes to `audit_log` (§28.3). No screen writes the column directly.

### D5 — Admin panel: engine-native or custom (scope difference of weeks)

§21.5 lists eleven Phase 1 modules; §27.1 says admin is "layered over" the two systems. That is compatible with two very different builds.

**Recommendation:** use the commerce engine's native admin for products, variants, inventory, discounts, customers, shipping and taxes (7 of 11 modules, zero build cost), and build **one custom admin application** for the three screens §21.5 itself says the owner uses ninety percent of the time — **orders, the proofing queue, inventory alerts** — plus the founder dashboard (§34.4). Content and SEO go to the CMS. This is the difference between ~2 sprints and ~5 sprints of admin work, and it puts the build effort exactly where the document says it belongs.

### D6 — Auth topology

§26.4 says "platform customer accounts, or a managed auth provider" and does not choose. With D2 (one backend), the engine's customer accounts serve the storefront; admin uses the same identity provider with mandatory 2FA (§30.1) and role claims (owner/manager/staff/production). Proof links stay out of auth entirely — signed, single-purpose, expiring tokens (§43.4).

---

## 2. Contradictions inside the source document (must be resolved before Sprint 1)

These are not criticisms; they are places where two sections give a developer opposite instructions. Each needs a one-line ruling from the owner.

| # | Conflict | §A says | §B says | Why it blocks |
|---|---|---|---|---|
| **C1** | **Proof non-response** | §14.5: after 72h, **auto-approve** and "proceed on the last proof", recorded | §43.3: after the chase cut-off, **`cancelled_no_response`** — refund; "Never guess and produce" | These are opposite outcomes for the same event, on the money path. It is a transition guard in code and a published policy on the site. **Cannot be built ambiguously.** My recommendation: follow §43.3 (cancel + refund) — it is the later decision, it carries no liability for a misspelled gift, and §36.2 step 6's "proceed" only makes sense for proofs the customer never disputed. But this is the owner's call. |
| **C2** | **Upload size cap** | §14.4: max **15 MB** | §43.5: "no more than **20MB**" | Validation constant, client + server + storage policy. Trivial to fix, expensive to discover in QA. |
| **C3** | **Upload moderation** | §14.4 pipeline: no moderation step (scan is *malware* only) | §43.5: "Given an upload that fails **moderation**, the order is held…" | §30.4 resolves it toward human review in the proofing queue, but the story implies an automated gate. See Improvement I5 — I recommend adding automated pre-screening. |
| **C4** | **Touch target size** | §5.4/§19: minimum **44×44** | §33.1: minimum **24×24**, 44×44 *recommended* | WCAG 2.2 AA is 24×24; the brand standard is stricter. Recommendation: adopt 44×44 as the house rule and let the CI a11y check assert the WCAG floor. Note it once in the token spec so nobody re-litigates it per component. |
| **C5** | **Launch conversion target** | §0.5: **1.2%+** at launch | §20.3: realistic first-year range **0.8%–1.8%** | Not a build blocker, but §0.5 is a *success criterion for the build*. Ship-gating a build on a number the document elsewhere calls the middle of a range is how a healthy launch gets called a failure (§20.1's own warning). Recommend restating §0.5's conversion line as "within the §20.3 range, measured after 100 orders". |
| **C6** | Cross-reference errors | §25.1 and §29 both point to "§28" for Core Web Vitals budgets | Budgets are in **§29** | Cosmetic; note it so the next reader does not chase it. |

---

## 3. Missing technical detail (gaps, not contradictions)

Ranked by how early they bite. Each becomes a Sprint 0 or Sprint 1 task in §6.

| # | Gap | Where it should have been | Consequence if left |
|---|---|---|---|
| G1 | **Commerce engine not named** | §26.4 | Nothing can be estimated. Blocks D1. |
| G2 | **Cart-line ↔ design integration contract** — who prices personalisation, who validates on add-to-cart, what happens when a template changes while a design sits in a cart | §27.2, §28.3 (`cart_item.design_id`) | The most likely source of a price-manipulation bug (§27.2 calls this "the single most commonly exploited weakness"). |
| G3 | **Delivery Promise engine is not a named component** | §27.1 lists nine components; this is not one | Yet §12.2, §18.2, §21.4, §36.1 and §38.2 all depend on it: pincode serviceability × stock × personalisation lead time × daily production capacity × courier cut-off × festive cut-off. It is a real service with real caching (§27.4 does list it). Unowned. |
| G4 | **Print/render runtime unspecified** — rasteriser, font licensing for embedded faces, ICC profile handling, CMYK conversion | §14.3 | Font licences for commercial print/embroidery are a legal purchase with a lead time. Discovering this in Sprint 4 delays the physical-sample gate. |
| G5 | **Embroidery has no artefact path** | §14.1 vs §14.3 | See D3. |
| G6 | **`idempotency_key` and outbox tables absent from §28** | §28.3 / §43.6 mentions idempotency keys as an entity "that only appears under load" | §43.4 makes idempotency mandatory on money and stock. Needs a table and a sweeper job. Add a transactional outbox for webhook/job dispatch. |
| G7 | **GST invoice numbering** — sequential per financial year, non-reusable, credit notes for refunds, HSN per product, place-of-supply from ship-to state | §30.4 states the requirement, not the mechanism | Invoice sequence gaps are a statutory problem, and a naive `count(*)+1` breaks under concurrency. Needs a dedicated sequence with a gapless allocator. |
| G8 | **Search index sync** — trigger, payload, reindex strategy, and how `personalisable`, tags (§21.2) and stock state reach the index | §27.1 names the service only | Stale index = out-of-stock products in search, which §27.2's graceful-degradation rule does not cover. |
| G9 | **SEO field ownership** — product `seo_title`/`seo_description` live in the catalogue (§28.1) *and* the CMS owns "SEO metadata overrides" (§27.1) | §25.3 | Two editors, one `<title>`. Needs a documented precedence rule. |
| ~~G10~~ | ~~**WhatsApp template approval lead time**~~ — **CLOSED 2026-08-07 by D15** | §23.1, §26.4, §36.2 | BSP approval took days to weeks and templates could not be changed freely, which put proof-approval messaging on the critical path. **The channel is deferred out of Phase 1, so the lead time is not spent.** The gap reopens intact the day WhatsApp is reinstated — which is why the drafts are kept rather than deleted. |
| G11 | **Malware scanner not chosen** | §14.4 step 3 ("non-negotiable") | Blocks the upload pipeline. |
| G12 | **Preview environments for the backend** | §31.1 promises one ephemeral deployment per PR | Trivial for the Next.js storefront, non-trivial for a container backend + Postgres. Needs an ephemeral-DB strategy or an honest downgrade to a shared dev backend. |
| G13 | **Physical-sample gate has no system representation** | §32 ("the test that matters most"), §43.5 definition of done | Recommend `personalisation_template.status` cannot reach `published` without a recorded sample verification (actor, date, photo). Otherwise it is a promise, not a gate. |
| G14 | **Retention/purge jobs unscheduled** | §30.3 ("enforced by an automated job, not by intention") | 30-day design purge, order-asset purge, log retention. Needs a scheduler and a dry-run mode. |
| G15 | **COD/RTO risk inputs undefined** | §20.1, §30.2 | "Pincode risk rules" and a "repeat-refuser list" need data sources and a store. Cold-start: begin with value ceiling + serviceability + manual blocklist. |
| G16 | **Edge protection / WAF unnamed** | §30.1 rate limits, bot protection | Recommend Cloudflare in front of everything; it also serves G8's caching and §29.3's edge delivery. |

---

## 4. Recommended improvements

Each is a change to the document's plan, with the reason and the cost stated so it can be refused.

| # | Improvement | Why | Cost |
|---|---|---|---|
| **I1** | **Modular monolith over two services** (D2) | Matches the one-maintainer assumption in §41.2; removes distributed-transaction risk on the cart↔design path | None — it is less work |
| **I2** | **Monorepo (Turborepo)** with packages: `design-tokens`, `ui`, `api-contract`, `config`, apps: `storefront`, `admin`, `backend`, `workers` | §5's token rule ("no raw hex anywhere") and §43.4's generated-types rule are both enforceable only if tokens and contracts are packages, not copies | ~2 days setup |
| **I3** | **Contract-first with generated types + shared Zod schemas** | §43.4 already requires OpenAPI as source with CI divergence checks. Sharing validation schemas between browser and server makes §27.2's "validate again on the server" structurally true rather than a discipline | Small; pays back every sprint |
| **I4** | **Transactional outbox for all webhooks and jobs** (G6) | §27.2 requires idempotent, replayable webhooks and async long work. An outbox makes "the DB write and the message send both happened" a single transaction | ~3 days |
| **I5** | **Automated image pre-moderation before the proofing queue** (C3, G11) | §30.3 notes uploads frequently show children. Automated NSFW/violence screening ahead of human review reduces staff exposure to illegal content and is a duty-of-care matter, not only a UX one. Human review still decides (§30.4) | Vendor cost per image; ~3 days |
| **I6** | **`template.status` gated on a recorded physical sample** (G13) | Turns §32's most important test from a checklist item into something the system enforces | ~2 days |
| **I7** | **Feature flags from Sprint 1** | §31.2 already asks for them. With them, the studio can ship dark and Phase 2 items can be merged without branching | ~2 days |
| **I8** | **Delivery Promise as a first-class module with its own tests** (G3) | It is the mechanism behind the document's #1 conversion barrier (§16.1 "deadline risk") and its #1 seasonal failure mode (§38.3). Unit-testable pure logic; deserves the same coverage class as pricing (§32) | ~1 sprint, already counted |
| **I9** | **Ship the two homepage orders behind a flag** | §10.1a explicitly says both should be built and settled by test — but §35.2 forbids A/B tests below ~5,000 sessions/month. A flag lets the owner switch by hand and observe sequentially, which is the §35.2-appropriate method | ~1 day |
| **I10** | **Seed the audit log and stock ledger from day one, in Sprint 1** | §28.3 and §43.3 both treat these as append-only truth. Retrofitting an audit trail means a period of history that cannot be explained | None if done first; expensive later |
| **I11** | **Restate §0.5's conversion criterion** (C5) | See C5 | None |
| ~~**I12**~~ | ~~**Draft WhatsApp templates in Sprint 0** (G10)~~ — **superseded by D15.** Drafted as asked; the submission is deferred out of Phase 1 | Approval *was* a calendar dependency outside our control, on the critical path. D15 removes the dependency by removing the channel | None — sequencing only. The drafts are kept as the reversal path |

---

## 5. Phase structure

Carried from §39, with Sprint 0 made explicit per §43.6 and the studio broken out as a parallel workstream per §41.1.

| Phase | Goal | Duration | Trigger to start | Exit criteria |
|---|---|---|---|---|
| **Phase 0 — Sprint Zero** | The starting line in §43.6 exists | 2 weeks | Owner signs the nine decisions (§0.2) + D1–D6 | All eight §43.6 conditions true |
| **Phase 1 — Launch** | A store that sells reliably and produces correct custom orders | 12 weeks (6 sprints) | Phase 0 complete | §39.1: 50 real orders incl. 20 personalised, <5% remakes; CWV met in field data 2 weeks; owner operates admin unaided; §32.1 checklist complete |
| **Phase 2 — Growth** | Increase the value of traffic already arriving | 8 weeks (4 sprints) | Phase 1 exit met **and** ~3,000+ monthly sessions | §39.2: cart recovery contributing revenue; organic growing MoM; reviews on top 20 products |
| **Phase 3 — Premium** | Deepen relationships, reduce paid dependence | Conditional | Repeat rate >~15% | Per §39.3 |
| **Phase 4 — Scale** | B2B, warehouse, forecasting | Conditional | Sustained volume / real B2B pipeline | Per §39.4 |

**Total to launch: 14 weeks of build**, against §39.1's 10–14. The difference is Sprint 0, which §39 assumed and §43.6 then proved does not exist yet. I am not padding the estimate; I am moving work that was uncounted into view.

**Team assumed** (state this back to me if it is wrong — every date below moves if it is): 1 tech lead / full-stack, 1 frontend, 1 backend, 0.5 designer, 0.5 QA, founder as product owner. Two-week sprints.

**Explicitly outside this build** and on the owner's calendar in parallel, per §42.2: brand story, photography, packaging specification, unit economics, product copy, SOPs. §41.1 names photography as the most common cause of a delayed launch — it has the longest lead time of anything in the project and it starts now, not in Sprint 5.

---

## 6. Phase 1 — Epics and tasks

Twelve epics. **E4 (studio) and E5 (proofing/production) form the parallel critical-path workstream** and carry their own estimate per §43.6.

### E0 — Sprint Zero foundations *(Sprint 0)*
- E0.1 Sign off §0.2 nine decisions + D1–D6 + C1–C6 rulings, in writing
- E0.2 Brand-name clearance status confirmed (§0.6) — trademark classes 4/21/35, domains, handles
- E0.3 Monorepo scaffold (I2): apps `storefront`/`admin`/`backend`/`workers`; packages `design-tokens`/`ui`/`api-contract`/`config`
- E0.4 Render §28 as an ERD in the repo (§43.2), **including** `audit_log`, `stock_ledger`, `idempotency_key`, `outbox` (G6)
- E0.5 OpenAPI 3.1 skeleton for checkout + personalisation paths; generated types wired into CI (§43.6)
- E0.6 Order state machine (§43.3) implemented as enum + transition guards + tests — **before any screen that changes order status** (§43.6)
- E0.7 Design tokens from §5 in code, with §5.5's contrast corrections applied and verified
- E0.8 CI: lint, types, unit, Lighthouse budgets (§29.2), axe checks (§33.3), bundle-size gates, dependency scan — enforced from the first commit
- E0.9 Environments (§31.1): local seeded, preview, staging with sandbox Razorpay + Shiprocket; production skeleton
- E0.10 One end-to-end sandbox order pushed through staging (§43.6)
- E0.11 Secret manager, 2FA on all admin accounts, RBAC roles defined (§30.1)
- ~~E0.12 **Draft WhatsApp message templates and submit for BSP approval** (I12, G10)~~ — **drafted; submission DEFERRED out of Phase 1 by D15.** Email is the sole automated channel at launch
- E0.13 Accounts provisioned: ~~Razorpay~~ **(exists — owner, 2026-08-07)**, Shiprocket, ~~WhatsApp BSP~~ **(deferred, D15)**, CDN, search, CMS, Sentry, GA4, Search Console (§42.2)
- E0.14 Sequence diagrams: checkout, payment, proofing, production, shipment (§43.2)

**Gate:** all eight §43.6 conditions demonstrably true. No feature estimate is credible before this.

### E1 — Design system and component library *(Sprints 1–2)*
- Tokens → Tailwind theme; the "no raw hex" rule enforced by a lint rule, not a convention (§5.1)
- The thirteen components in §5.4 with every listed state, in Storybook
- Motion vocabulary (§5.3a) inside the 15KB budget; `prefers-reduced-motion` global; nothing on the LCP element
- Fixed aspect-ratio image slots with fallbacks (§5.6)
- Accessibility baseline per component: focus-visible, keyboard operation, live regions (§33.1)

### E2 — Catalogue, tagging, bundles *(Sprints 1–2)*
- Products, variants, options, option values, media, categories, collections (§28.1)
- Tagging layer across the four dimensions in §21.2 — this powers gift finder, occasion pages, facets, related products and email segmentation, so it ships in Phase 1 even though most consumers are Phase 2
- Automatic collections with rules (price bands, bestsellers, new arrivals, personalisable, bundles) per §11.2
- Bundles as real products with component stock logic and longest-inherited lead time (§21.3)
- **Publish gate:** the five mandatory shots in §7.1 must be present before a product can go live
- Inventory with `stock_ledger` (append-only) and atomic reservation (§21.4, §27.2)
- CSV bulk import/export (§21.4)

### E3 — Storefront pages *(Sprints 1–5)*
- Home per the §10.1a revised order, Phase 1 sections only, max eleven; both orderings behind a flag (I9)
- Shop / category / collection with faceted filters and canonical rules (§9.3, §25.1)
- **PDP** — the full §12.1 Phase 1 zone list, in order
- Cart (§18.1), checkout (§18.2), order confirmation, account (§18.3 Phase 1 rows)
- About, contact, FAQ, policy pages (§9.2)
- URL structure and slug immutability with DB-stored 301s (§9.3)
- Structured data: Product+Offer, BreadcrumbList, Organization, WebSite+SearchAction (§25.2 Phase 1)

**Status:** ◐ **Code landed, goal not demonstrated** — [`docs/archive/e3-storefront-pages.md`](e3-storefront-pages.md).
Twenty-six new pages, one migration, two store endpoints, 122 tests. **Nothing has been run**: the
`redirect` migration has never touched Postgres, `GET /store/listing` has never served a request, and
no browser has loaded `/shop`. See §6 of the record for the nine things that must be executed.

| | Holds? |
|---|---|
| Home in §10.1a's order, Phase 1 only, capped at eleven — the cap is a test | ✅ |
| Both orderings behind a flag, defaulting to the revised one (I9) | ✅ |
| Shop / category / subcategory / collection / gift, with facets and pagination | ✅ |
| §25.1's canonical rules — filtered views to the base, page N to itself | ✅ |
| Facets cost zero JavaScript; the only client component is the mobile sheet | ✅ code · ⚠️ unproven until a browser loads it with JS off |
| Facet counts exclude their own group's selection | ✅ code · ⚠️ **the number most likely to be quietly wrong; §6.5 of the record** |
| **PDP** — the full §12.1 Phase 1 zone list, in order | ✅ verified in S1 |
| Cart, checkout, order confirmation, account Phase 1 rows | ✅ pages · see E7 for the submit path |
| About, contact, FAQ, five policy pages; C7's ruling published and asserted | ✅ |
| DB-stored 301s: table, CHECKs, endpoint, middleware | ✅ code · ❌ migration never applied |
| Organization, WebSite+SearchAction, BreadcrumbList | ✅ |
| Contact and newsletter **forms** (§9.2) | ❌ Deliberate — nowhere to post until E10; §5 of the record |
| §11.3's default sort as a *blend* of bestseller rank and stock | ⚠️ Degrades to hero-then-stock until E8 aggregates orders |
| Colour and size facets (§13.1) | ❌ Deliberate — free-text option values; arrives with E9's index |

### E4 — Personalisation studio *(Sprints 2–5 — parallel workstream)*
> §41.1: "the most likely source of overrun in this project". §43.6: estimate it separately. It is estimated separately here.

- E4.1 `personalisation_template`, `personalisation_area`, `design`, `design_asset` (§28.2)
- E4.2 Constraint engine — max characters, charset (emoji excluded at charset level, §14.6), fonts, colours, min resolution — shared schema, browser + server (I3, §27.2)
- E4.3 Upload pipeline, all eight steps of §14.4: signed direct-to-storage URL, type/size verification by content, malware scan (G11), EXIF strip, resolution-vs-print-DPI check, derivative generation, retention scheduling
- E4.4 **Automated pre-moderation** ahead of human review (I5)
- E4.5 Live preview composited over a real product photograph — **mobile-first**, preview above, controls below, no pinch-to-position (§19)
- E4.6 Server-side price computation per area (§14.3, §27.2) — the browser never sends a price
- E4.7 Design persistence, cart attachment, **snapshot-on-order immutability** (§14.3)
- E4.8 Accessibility per §33.2 — every action available through form controls; live text summary of the configuration; upload errors stating problem *and* remedy
- E4.9 Code-split so the studio never enters the PDP bundle (§29.2)
- E4.10 Analytics events: `personalisation_started`, `_field_completed`, `_upload`, `_completed` (§34.1)

**Status:** ◐ **Code landed, goal not demonstrated** — [`docs/archive/e4-personalisation-studio.md`](e4-personalisation-studio.md).
E4.1, E4.2 and E4.6 landed in Sprint 1. E4.3–E4.10 add three pure modules, twelve columns on
`design_asset`, the print-area placement on `personalisation_template`, four ports, a drainer, three
store routes and the studio itself — **110 new tests, all passing**. **The pipeline cannot execute**:
all four of its edges are unbound, because no object store, scanner, image processor or moderation
vendor has been approved. Nothing has been run — no migration applied, no request served, no browser
opened. See §6 of the record for the twelve things that must be executed.

| | Holds? |
|---|---|
| §14.4's eight steps, in order, **none skippable** — enforced by the data, not by discipline | ✅ |
| Content verified by inspecting the bytes, not the declaration (§14.4 step 2) | ✅ |
| EXIF stripped and promoted out of quarantine in one operation (step 4) | ✅ |
| Pre-moderation flags, a human decides; one combination refused and escalated (I5, C3) | ✅ |
| A `minor_present` signal never flags and never reaches a reviewer (§30.3) | ✅ |
| Retention scheduled on the row at step 8, on `DRAFT_DESIGN_TTL_DAYS` (§30.3) | ✅ |
| Live preview composited over a real photograph, mobile-first, no pinch-to-position (§19) | ✅ code · ⚠️ no template has a measured placement yet |
| Every action through form controls; live text summary; problem **and** remedy (§33.2) | ✅ code · ❌ **no axe run, no keyboard pass** |
| Studio never enters the PDP bundle — separate route, no import edge (E4.9, R8) | ✅ · ⚠️ its own budget is unmeasured |
| Four §34.1 events, carrying shape and never what the customer typed | ✅ |
| `design_id` survives onto the order line; the design freezes to `ordered` (E4.7, §14.3) | ✅ |
| The print specification frozen at the instant the price is agreed, not at proof time | ✅ |
| **The scan actually running** — ClamAV is unprovisioned | ❌ **G11** |
| Moderation actually running — no vendor chosen | ❌ **I5** |
| Derivatives actually generated — `sharp` unapproved | ❌ **OQ23** |
| HEIC, the iPhone camera default, reaching a print file | ❌ Halts at step 7 with a remedy — **OQ23** |
| The print master in the template's colour profile | ❌ Deliberate — sRGB until **E5.4**; §5 of the record |
| The frozen snapshot consumed by a proof | ❌ Blocked on **OQ29** — the reader exists, nothing calls it |

### E5 — Proofing and production pipeline *(Sprints 3–5 — parallel workstream)*

**Status: ◐ code landed, goal not demonstrated** (2026-08-08) — [`docs/archive/e5-proofing-production.md`](e5-proofing-production.md).

The rules are in `@tmm/proofing` (pure, zero-dependency, 256 tests including a parity suite that fails
the build when its borrowed constants drift from the lifecycle machine, the constraint engine or the
delivery promise). The schema is seven tables plus two with the templates, carrying the constraints that
make **D3**, §37.3, §27.3 and **I6** true at the database rather than only in code. The customer path,
the batch-review path and the three staff paths are written.

**Neither migration has been applied, no proof has been rendered, and no request has reached
`GET /store/proofs/{token}`.** §8 of the record lists what must be executed — and its third item is
**OQ43**, the only gate in this system with two enforcement points that no test compares.

| Task | Status |
|---|---|
| E5.1 `proof` with `design_snapshot` — a frozen copy, never a reference (§28.2) | ✅ [`snapshot.ts`](../../packages/proofing/src/snapshot.ts) + a `proof_snapshot_frozen` trigger narrower than append-only, because the row's *other* columns must stay mutable. It **refuses rather than repairs**: a value for an area the template does not define is a template that changed under a design, and dropping it prints a gift with a line missing |
| E5.2 proof render worker with §14.5 auto-flagging | ◐ the flag pass is [`flags.ts`](../../packages/proofing/src/flags.ts) and `proof.render` has a name, payload and retry policy; **the processor is a stub** — `apps/workers` has no data layer and E5.2 also needs a rasteriser and an ICC engine (**OQ44**) |
| E5.3 typed production artefacts + the manual digitising task (D3, G5) | ✅ `planArtefact` returns a render job **or a task for a human**, and `production_artefact_origin_matches_type` is D3 as a database constraint. `POST /admin/digitising-tasks/:id` works the task. **The generator is a stub** for OQ44's reason |
| E5.4 ICC, CMYK, bleed, safe margins, licensed embedded fonts (G4) | ✅ [`print-spec.ts`](../../packages/proofing/src/print-spec.ts) + `font_asset`. Embedding and embroidery are **separately granted** rights — one flag would make every embroidery order look licensed because the print licence was bought |
| E5.5 proofing queue: single and **batch/grid** review | ✅ `GET/POST /admin/proofs/batch`. `planBatch` **partitions, never filters** — "38 sent, 2 held, here's why". Ranking stays in `@tmm/operations`, which has the order rows (**OQ45**) |
| E5.6 approval by signed expiring token, email only (D15), no login | ✅ `GET /store/proofs/{token}`, `POST …/respond`. The digest is checked **first**; all a wrong token learns is `token_invalid`. Aligned to the contract's names, which were published in Sprint 0 |
| E5.7 change loop bounded at three rounds, then escalation | ✅ …and the escalation is a **row with a deadline**, not a refusal. Implemented as a refusal alone, the bound produces the stall C1 then cancels and refunds (**OQ42**) |
| E5.8 non-response per the **C1** ruling | ✅ [`proof-chase.ts`](../../apps/backend/src/jobs/proof-chase.ts), hourly. A due chase **always beats** a due cut-off, so a chase that never sent stays due forever and cancellation is unreachable until the message goes out |
| E5.9 print-file download, access-logged and audited (§27.3, §30.1) | ◐ `POST /admin/artefacts/:id/download` writes the row **before** it answers, and `artefact_download` is append-only by trigger. It returns the storage key rather than a signed URL, and its order-closed guard is not wired (**OQ46**) |
| E5.10 `production_capacity` per capability per day (§21.4) | ✅ the table is E6's (the promise engine is what it is *for*); E5 added the write half — `consumeCapacity` / `releaseCapacity`, all-or-nothing across pools, conditional in the WHERE clause so the loser of a race fails rather than over-books |
| E5.11 template physical-sample gate (I6, G13) | ✅ `template_sample_verification` + `template_published_requires_sample`, and `GET/POST /admin/templates/:id/sample-verification` — the gate's only writer, and therefore the only way it can ever be satisfied. `spec_fingerprint` is the half that bites |

Original task list, for reference:

- E5.1 `proof` with `design_snapshot` — a frozen copy, never a reference (§28.2)
- E5.2 Proof generation worker: high-resolution render, auto-flagging of borderline resolution / character count / contrast (§14.5)
- E5.3 **Production artefact abstraction** with `print_raster` / `print_vector` / `embroidery_stitch` types (D3, G5), including the manual digitising task for embroidery
- E5.4 Colour-managed output: ICC profiles, CMYK conversion, bleed, safe margins, licensed embedded fonts (G4)
- E5.5 Proofing queue admin: single and **batch/grid review** — §38.3 says one-at-a-time does not survive Diwali, so batch is Phase 1, not Phase 2
- E5.6 Customer approval via signed expiring token — **email only at launch (D15)**, no login (§14.5, §43.4). The token carries no session either way (D6), so the channel is a delivery detail and WhatsApp returns as an adapter
- E5.7 Change-request loop, bounded at three rounds then escalation (§43.3)
- E5.8 Non-response handling **per the C1 ruling**
- E5.9 Print-file download, access-logged and audited (§27.3, §30.1)
- E5.10 `production_capacity` per capability per day, enforced in the delivery promise (§21.4)
- E5.11 Template physical-sample gate (I6, G13)

### E6 — Delivery Promise engine *(Sprint 3)* — G3
- Pincode serviceability and courier transit lookup
- Stock state, personalisation lead time, proof-turnaround allowance
- Daily production capacity per capability; festive cut-off calendar; daily dispatch cut-off (§36.1)
- Output: a **date**, not a duration (§12.2) — surfaced on PDP, cart, and checkout
- Cached per pincode + lead-time class (§27.4); pure, heavily unit-tested (§32)

**Status: ✅ run end to end 2026-08-15** — [`docs/archive/e6-delivery-promise.md`](e6-delivery-promise.md)

| | |
|---|---|
| ✅ | The five tables (`pincode_serviceability`, `courier_transit`, `production_capacity`, `delivery_cutoff`, `delivery_setting`) in a `delivery` module; `@tmm/delivery-promise` holds the rules, the service holds none |
| ✅ | `GET /store/delivery-estimate` serving the contract that has been published since Sprint 0, with §27.4's Redis cache keyed pincode + lead-time class + shop-local date |
| ✅ | PDP and **cart** surfaced through one shared notice; `computeOrderPromise` folds a basket onto its slowest line, pessimistic on date, COD and festive miss |
| ✅ | The three `PROVISIONAL` constants deleted from the storefront — the numbers that decide a delivery date no longer ship in a client bundle |
| ✅ | **All seven items in §7 of the record executed** against PostgreSQL 16.14: migration applied and every `CHECK` proven to reject (11/11), seed idempotent, endpoint served, cache proven to hit **and to survive Redis being killed**, the 2026-11-06 cut-off and the embroidery capacity gate proven with controls (8/8), PDP and a mixed basket walked in Chromium (8/8) |
| ❌ | **Checkout not surfaced** — `features/checkout/` renders no promise; it lands with E7 and needs two imports |
| ⚠️ | **Seven defects were found by running it**, four of which stopped the application dead and none of which are delivery-promise bugs — see §8 of the record. Three raised **OQ48–OQ50** |
| ⚠️ | `production_capacity` is filed as E5.10 and lives in this module — the promise is the only thing that reads it, and E5 is not built. E5's pipeline decrements it through the module's service |

### E7 — Cart, checkout, payments *(Sprints 3–4)*
- Cart with personalisation thumbnail + summary + edit-returns-to-studio (§18.1)
- Cross-device persistence; free-shipping progress; pincode estimate in cart
- Guest checkout, single scrollable page (§18.2)
- Razorpay: UPI intent + QR, cards, net banking, wallets, EMI
- **COD rules** by value, pincode, and custom-item flag; optional partial advance (§18.2, §20.1)
- Gift note, gift wrap upgrade, **hide-invoice flag** (§8.1, §12.2)
- Atomic stock reservation with TTL and release (§27.2, §43.3)
- Idempotent, signature-verified payment webhooks (§43.4, I4)
- Failure handling that never loses cart or personalisation; recovery link by **email (D15)**
- GST invoice with HSN, place-of-supply, gapless sequence (G7)

**Status:** ◐ **Code landed, goal not demonstrated** — [`docs/archive/e7-cart-checkout-payments.md`](e7-cart-checkout-payments.md).
Three pure packages (188 tests), two migrations, six routes, a TTL sweeper, and an integration suite
for the allocator. **Nothing has been run**: no migration applied, no Razorpay sandbox call, no HTTP
request served. The record's §5 lists the thirteen things that must be executed and partitions them
by their two blockers — six need only a `DATABASE_URL` reaching any Postgres, and seven need Razorpay
sandbox credentials. Neither is work; both are procurement. The second is **P2.1** in
[`docs/archive/procurement.md`](procurement.md), which carries what remains after the account itself:
the key pair, and the separately issued webhook signing secret without which a verified payment event
is not obtainable at all.

| | Holds? |
|---|---|
| Cart line with `design_id`, re-validated and re-priced on every read (G2) | ✅ |
| Free-shipping progress, itemised personalisation, tax disclosure (§18.1, §26.2) | ✅ |
| Server recomputes every number; a request-body price is **refused**, not ignored (R7) | ✅ code · ⚠️ **it had never run.** Every `/store/carts/*` route was shadowed by Medusa's own, because the folder was `[cartId]` and the engine registers `:id` — so the named refusal was dead code and Medusa's generic validator answered instead. Fixed and exercised 2026-08-15; see §8 of [the E6 record](e6-delivery-promise.md) |
| COD by value × pincode × custom-item flag, with partial advance (§18.2, §20.1) | ✅ |
| Gift note, gift wrap, hide-invoice carried to the packing slip (§8.1, §12.2) | ✅ |
| Atomic reservation with a TTL, and a sweeper that releases it (§27.2, §43.3) | ✅ |
| Signature-verified idempotent webhook — **closes the E0.10 gate** (§43.4) | ✅ |
| Recovery link, email only per D15; the cart and its designs survive (§18.2) | ✅ |
| GST invoice, gapless per-FY serial under a row lock, credit notes (G7) | ✅ code · ⚠️ **R11's "tested under load" is written, never run** — 50 concurrent allocations asserted in `backend-integration`; there is no database on the dev machine |
| Guest checkout as a single scrollable page (§18.2) | ⚠️ Pages exist; the submit path is unexercised |
| Razorpay UPI/cards/netbanking/wallets/EMI actually settling | ❌ No sandbox call has been made |
| Invoice **PDF** rendering | ❌ Deliberate — the row is written first; §4 of the record |
| Refunds and credit notes issued | ❌ Blocked on **OQ20**, the manager refund cap |

### E8 — Order management and admin *(Sprints 4–5)*
- Custom admin: orders, proofing queue, inventory alerts, founder dashboard (D5, §34.4)
- Engine-native admin configured for products, inventory, discounts, customers, shipping, taxes
- Order lifecycle screens driven **only** by state-machine transitions (D4) — no status dropdown that writes the column
- Packing slips, invoices, exception queue (§36.1)
- Roles and least privilege, 2FA enforced (§21.5, §30.1)
- Reports: bestsellers, revenue by category, repeat rate, abandoned carts, personalisation attach rate

**Status: ◐ CODE LANDED, GOAL NOT DEMONSTRATED** (2026-08-08) — [`docs/archive/e8-order-management-admin.md`](e8-order-management-admin.md)

| | |
|---|---|
| ✅ | The rules are pure and tested — `packages/operations`, 102 tests: §36.1 exception classification, §38.3 queue ordering, §34.3's five reports, §34.4 tile composition, §36.4 packing slip |
| ✅ | **D4 holds structurally.** Every read returns `available_events` from `legalEventsFrom`; no endpoint and no screen can express a target state |
| ✅ | §8 has an enforcement point. Capability checked per route, second factor checked before it, **every denial written to `audit_log`** |
| ✅ | Roles are grantable — one writer, an owner-only route and a CLI for the bootstrap. **Closes OQ12** |
| ✅ | The E8 surface is published in `openapi.yaml`; `contracts:check` passes |
| ❌ | **Nothing has been run.** No role has ever been granted, no screen has ever been loaded, and whether the claim reaches a custom admin route is unverified — if it does not, every account silently stays `staff` |
| ❌ | 2FA is enforced in code and satisfiable nowhere: the provider must set `app_metadata.mfa_verified` |
| ⚠️ | Invoices are E7's (G7); proof approve/correct/reject are E5.5–E5.7 |
| ⚠️ | The promised dispatch date is read from order metadata, so most queue rows rank on age and say so rather than inventing a deadline |
| ⚠️ | **OQ26** — twelve operational thresholds §36.1 never names. **OQ27** — a role change does not revoke an open session |

### E9 — Discovery: search, facets, gift finder *(Sprint 5)*
- Instant search, typo tolerance, curated synonyms, zero-result recovery, popular searches (§13.1)
- Facets per §13.1; index sync strategy (G8); fallback to DB queries when search is down (§27.2)
- `search_query_log` — zero-result queries are a product roadmap (§28.4)
- **Rule-based** gift finder: occasion → recipient → budget → optional mood; shareable shortlist URL; instrumented by step (§13.2)

**Status: ◐ code landed, goal not demonstrated** — [`docs/archive/e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md)

| | |
|---|---|
| ✅ | [`@tmm/search`](../../packages/search/) and [`@tmm/gift-finder`](../../packages/gift-finder/) hold the decisions — 152 tests, no clock, no network. The `discovery` module holds `search_query_log` and `gift_finder_shortlist` |
| ✅ | `GET /store/search` degrades to a Postgres trigram query rather than erroring, and reports `served_by` so the page knows its facet counts are absent rather than zero (§14, §27.2) |
| ✅ | The synonym dictionary is domain data, so the fallback understands "soft toy" too — a synonym that works only while the index is up disappears when search quality matters most |
| ✅ | `GET\|POST /store/gift-finder` drives the whole flow from one endpoint; `/gift-finder` is a no-JavaScript GET flow and `/gift-finder/s/{code}` decodes a shared brief with **no database read and no identifier in the URL** |
| ✅ | **G8 closed in operation** — `search-index-sync` (5 min, overlapping window, no watermark row) and `search-index-reconcile` (nightly, the only pass that deletes). They live in the backend beside the outbox dispatcher for OQ15's reason; the worker registry now names its owner instead of a stub |
| ✅ | `search_query_log` carries a salted session hash and **no customer id** — the search box on a personalisation store receives people's names (§30.3) — and the report ranks by distinct sessions, not raw count |
| ❌ | **Never run.** No migration applied, no request served, Meilisearch never contacted. §5 of the record lists eleven things to execute |
| ⚠️ | The fallback applies `in_stock`, `personalisable` and `price_band` only. Tag facets are ignored by design: joining `product_tag_assignment` per facet inside the emergency path turns a search outage into a database outage |

### E10 — Content, SEO, trust *(Sprint 5)*
- CMS: policies, About, banners, canonical brand story (§3.4)
- Segmented sitemaps, robots.txt, canonicals, redirects from admin (§25.1)
- SEO fields with a documented precedence rule (G9)
- Launch-phase trust set: founder story, workshop photography, guarantee, published contact and WhatsApp (§15.2) — **unaffected by D15**: a `wa.me` click-to-chat link is a phone number on a page, not a BSP template
- Review engine schema + verified-purchase invite mechanism (display in Phase 1; automated request timing in Phase 2)
- Dynamic OG images; automated internal linking (§25.3)

**Status: ◐ code landed, goal not demonstrated** — [`docs/archive/e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md)

| | |
|---|---|
| ✅ | **G9 closed** — CMS override → entity field → derived → template default, in [`@tmm/seo`](../../packages/seo/). An override must be **non-empty** to count, and the winning layer comes back with the value so an editor can see which field to change. G9's real cost was never that the wrong layer wins; it is that nobody could tell which one did |
| ✅ | Segmented sitemaps (`sitemap_index.xml` + per segment), robots per page kind, `lastmod` omitted rather than invented, and a non-production origin that disallows everything |
| ✅ | `redirect` with **write-time** loop detection — a loop that exists in the table has already broken a URL and its author has left the screen. 301 is the default; 302 needs a reason |
| ✅ | Automated internal linking, capped and earned, with the orphan report §25.3 forgets |
| ✅ | The review engine: eligibility per capability, a screening pass that **flags rather than judges** and has no word list, photo consent separate from the words (§30.3), and a star average withheld below five reviews |
| ✅ | `GET /og` renders the brand card on a bad request rather than a 500 — a crawler caches the absence, and platforms re-fetch on their own schedule |
| ✅ | **§9.2's five legal policies stay in-repo.** [`lib/content/policies.ts`](../../apps/storefront/lib/content/policies.ts) argues it: the set is fixed, a test asserts which five, and *these URLs are quoted*. A CMS-backed `/policies/{slug}` route was built during this work and **removed** rather than left as a second implementation |
| ❌ | **Never run.** No migration applied; nothing has written a `content_document` or a `review` |
| ❌ | Admin screens for redirects and review moderation — both APIs' decisions exist; the screens are E8 (D5 extends the engine's admin in place) |
| ❌ | `/hooks/cms` revalidation, and any storefront page reading `content_document`. Its first real consumer is the journal, in Phase 2 (§8's S7) |
| ⚠️ | The founder story is **owner work** (§42.2, risk **R12**). Nothing renders a placeholder biography — a manufactured founder is §6.1's manufactured urgency with a face on it |

### E11 — Integrations and messaging *(Sprints 4–5)*
- Shiprocket: rates, labels, pickup, tracking webhooks (idempotent, signature-verified)
- Transactional **email** for order, proof, shipped, delivered (§23.1) — **not** marketing. WhatsApp deferred (**D15**); the layer stays channel-pluggable — channel is a row on the outbox, never a branch in a flow — so WhatsApp returns as an adapter
- **Email deliverability is launch-critical, not hygiene** (D15): SPF, DKIM, DMARC and a warmed sending domain. With one channel there is no second attempt, and every proof approval rides on it
- Consent as data: three separate consents with timestamp and source (§30.3)
- Frequency cap set centrally (§23.2)
- Low-stock and proof-queue alerts to the owner (§21.4, §31.3)

**Status: ◐ code landed, goal not demonstrated** — [`docs/archive/e9-e11-discovery-content-messaging.md`](e9-e11-discovery-content-messaging.md)

| | |
|---|---|
| ✅ | [`@tmm/messaging`](../../packages/messaging/) enforces §23.2's three policies in **one** `decideDispatch` — a cap implemented in one sender and forgotten in another is not a cap. Check order is the policy: channel → hard suppression → consent → duplicate → cap → renderability |
| ✅ | **D15 as a disabled row, not a deleted concept.** `Channel` keeps two members, `notification_log` keeps its column, and the registry carries the ruling, the reversal path and the calendar cost. Reinstating WhatsApp is `enabled: true` plus an adapter |
| ✅ | `consent_record` is **append-only by database trigger**, keeps all three §30.3 consents including `whatsapp_marketing` (D15: the column is free today, a migration later is not), and stores a salted hash rather than an address |
| ✅ | A hard bounce outranks even the proof email **and escalates** — with one channel, a spam-foldered proof is R14's silent failure that ends in a C1 cancel-and-refund. A person is told instead |
| ✅ | Cap exemption is per template, not per class: a review invite is transactional and skippable, a proof chase is transactional and load-bearing |
| ✅ | [`@tmm/shipping`](../../packages/shipping/): volumetric billable weight (a hamper is large and light), rate selection that will not save ₹18 by missing §12.2's promised date — it flags `promise_compromised` for §36.1's queue instead — the provider status map, and the monotonic tracking rule |
| ✅ | `POST /hooks/shiprocket` verifies in constant time, claims `idempotency_key` **before acting**, and enqueues the owed lifecycle event through the outbox. It writes no `lifecycle_state` (D4) |
| ❌ | **Never run.** No migration applied, no email sent, no webhook received. Deliverability — SPF, DKIM, DMARC, a warmed domain — is untested, and D15 makes that launch-critical rather than hygiene |
| ❌ | The Shiprocket **outbound** calls (rate lookup, label, pickup). The decisions are tested; the HTTP client lands with the E8 order screens that would consume a label |
| ❌ | The React Email bodies behind the template catalogue, and the low-stock / proof-queue alert **schedulers** (they read E5.10 capacity and the proofing queue) |
| ⚠️ | `send.ts` logs "NOT SENT" in full when Resend is unconfigured, so a local order can be walked end to end without a key — and so a production deploy missing the key is visible in the log rather than silent |

### E12 — Non-functional hardening *(Sprint 6, but enforced from E0.8)*
- Performance budgets met on all five page types (§29.2); RUM by device class and connection
- WCAG 2.2 AA on the purchase path: automated axe, manual keyboard walkthrough, NVDA/VoiceOver pass (§33.3)
- Security: CSP enforced not report-only, headers, rate limits, bot protection off the checkout path, **third-party penetration test** (§30.1, §32)
- Load test at 3× expected peak (§31.4)
- Backups + **tested restore**; rollback tested; runbooks written (§31.4)
- Analytics tracking plan version-controlled; server-side purchase events (§34.1–§34.2)
- **§32.1 pre-launch checklist in full**, including a real personalised order placed, proofed, produced and shipped before the store opens

#### E12 status — the machinery, not the evidence

**Status:** ◐ **The evidence layer landed 2026-08-15; no evidence has been gathered** —
[`docs/archive/e12-evidence-layer.md`](e12-evidence-layer.md).

Three procedures named a ledger reconciliation as a pass condition and delegated it to each other
until the chain terminated in prose — and **the prose was wrong**: it implied `ledger == stocked`,
where OQ18 makes it `ledger == stocked − reserved`. It is now
[`reconcile-stock.ts`](../../apps/backend/src/scripts/reconcile-stock.ts) with 24 tests behind its pure
half, and [`docs/evidence/`](../evidence/README.md) is where a drill result lands. **Every
evidence cell is still empty, and one item — the partial keyboard pass, covering 2.4.11 — is
runnable today with no environment at all.**

"Enforced from E0.8" is the parenthetical that matters, and it is the part that can be built now.
What follows is the honest split between **gates that exist** and **evidence that does not**.

| Bullet | State |
|---|---|
| CSP enforced, headers | ✅ **Done.** [`csp.ts`](../../apps/storefront/lib/security/csp.ts) and [`headers.ts`](../../apps/storefront/lib/security/headers.ts), enforced — not report-only — from the commit that introduced them, with 23 assertions in [`csp.test.ts`](../../apps/storefront/lib/security/csp.test.ts). §29.3's three-script budget is a registry that fails the suite at four rather than a number in a document. One step outstanding: a staging report-only soak once a payment iframe exists to soak. |
| Performance budgets | ◐ **Gate wired, two of five page types measurable.** [`lighthouserc.json`](../../lighthouserc.json) is generated from [`page-budgets.mjs`](../../scripts/page-budgets.mjs) — the single copy of §29's numbers, also read by the bundle gate, with a staleness check in CI. studio and checkout have no route; category has one and needs a seeded backend, which the table records as a separate state rather than folding the two gaps together. |
| WCAG 2.2 AA | ◐ **Automated third wired**, on the routes that exist. The other two thirds are a written procedure in [`accessibility-pass.md`](accessibility-pass.md), which states which 2.2 criteria axe cannot see — four of the eight on §33.1's list. **A partial keyboard pass is now runnable**: `next build` passes and home and the PDP render without a database, and that scope contains **2.4.11**, the criterion the procedure itself names as the likeliest failure here. Results go to [`docs/evidence/wcag-pass-log.md`](../evidence/wcag-pass-log.md), which records scope so a partial cannot be mistaken for a full one. Still nobody has run it. |
| Load test at 3× peak | ◐ **Written, never run — and down to one blocker.** [`load-tests/`](../../load-tests/README.md) derives the peak from §39.2 rather than picking a round number. Of its two blockers, **checkout landed 2026-08-08**; only the staging environment remains. Its stock-invariant pass condition — *"the most important line in this table"* — was a pointer to prose and is now [`reconcile:stock`](../../apps/backend/src/scripts/reconcile-stock.ts). Log: [`docs/evidence/load-run.md`](../evidence/load-run.md). |
| Runbooks | ✅ **All five §31.4 runbooks written**, in [`docs/runbooks/`](../runbooks/README.md). Written now rather than in Sprint 6 for §31.4's own stated reason: one drafted during the incident it describes is a set of guesses with a deadline. |
| Tested restore, rollback | ⛔ **Procedures written and timed; drills not run.** Needs a provisioned Neon project and a scratch environment. RPO < 1h and RTO < 4h remain commitments, not measurements. **§3.3's go/no-go is no longer prose** — it is a command that exits non-zero, and writing it corrected the runbook's identity from `ledger == stocked` to `ledger == stocked − reserved` (OQ18). Log: [`docs/evidence/restore-drill.md`](../evidence/restore-drill.md). |
| Third-party pen test | ⛔ **Not scheduled.** A vendor engagement with a booking lead time and a remediation window. **This has a calendar dependency outside the team** and belongs with photography and brand copy in the chain list above. |
| §32.1 checklist | ⛔ **1 of 8 items partly satisfiable today.** Tracked row by row, with owner, verifier and an empty evidence cell, in [`docs/archive/launch-checklist.md`](launch-checklist.md). |

**The distinction this table is drawing:** every ✅ is a gate that now fails a build when something
regresses. Every ⛔ is evidence of something a human did — a timed restore, a booked pen test, a
parcel that arrived. No amount of code produces the second kind, which is why the checklist is a
document with empty cells rather than a task that can be closed.

---

## 7. Sprint plan — Phase 1

Two-week sprints. **Track A** = storefront/commerce. **Track B** = the studio + proofing workstream, per §41.1 and §43.6.

| Sprint | Weeks | Track A | Track B | Sprint goal / demo |
|---|---|---|---|---|
| **S0** | 1–2 | E0.1–E0.14 | E0.4/E0.6 review of personalisation entities and states | §43.6 gate passed: ERD agreed, OpenAPI merged, state machine tested, tokens in code, CI enforcing budgets, staging order placed |
| **S1** | 3–4 | E1 components; E2 catalogue + ledger + audit log (I10); E3 PDP skeleton | E4.1–E4.2 template model + constraint engine | A product exists, renders on a real PDP, and every stock movement is ledgered |
| **S2** | 5–6 | E2 collections + bundles; E3 category/collection/home | E4.3–E4.5 upload pipeline + live preview (mobile-first) | A customer can type a name and see it on a real photograph, on a phone |
| **S3** | 7–8 | **E6 Delivery Promise**; E7 cart | E4.6–E4.7 server pricing + cart attachment + snapshot | A dated delivery promise appears on the PDP and survives into the cart |
| **S4** | 9–10 | E7 checkout + Razorpay + COD rules + GST; E8 order screens; E11 shipping | E5.1–E5.4 proof generation + production artefacts | A personalised order can be paid for and lands in `awaiting_proof`, never `in_production` |
| **S5** | 11–12 | E9 search + gift finder; E10 content/SEO/trust; E8 dashboard; E11 messaging | E5.5–E5.11 proofing queue, batch review, approval loop, capacity, sample gate | Full round trip: order → proof → customer approval → artefact → production → ship |
| **S6** | 13–14 | E12 hardening; §32.1 checklist; owner training | E4.8–E4.10 a11y + code-split + events; pilot orders | Launch-ready: budgets green, pen test clear, restore tested, real order shipped end to end |

### 7.1 Delivery status

Updated as sprints close. The sprint goal is the test — an epic is "done" when the goal it serves
demonstrably holds, not when its tasks are ticked.

| Sprint | Goal | Status |
|---|---|---|
| **S0** | §43.6 gate passed | ✅ **Complete** |
| **S1** | *"A product exists, renders on a real PDP, and every stock movement is ledgered"* | ✅ **Complete — verified end to end** |
| **S3** | *"A dated delivery promise appears on the PDP and survives into the cart"* | ✅ **Complete — verified end to end 2026-08-15.** The list is §7 of [the E6 record](e6-delivery-promise.md) |
| **S2, S4, S5** | see §7 | ◐ **Code landed, goals not yet demonstrated** — see below |
| **S6** | *"Launch-ready: budgets green, pen test clear, restore tested, real order shipped end to end"* | ◐ **The gates are built; none of the evidence exists** — see the E12 status table in §6 |

### Why S2, S4 and S5 are ◐ and not ✅

This table's own rule is that *"an epic is 'done' when the goal it serves demonstrably holds, not
when its tasks are ticked"*, and S1 was marked complete only after a list of things that were run
rather than reviewed. S2, S4 and S5 have not had that treatment yet.

**S3 has, as of 2026-08-15**, and what it cost is the useful part of the story. The goal itself was
cheap — no vendor, no procurement, no external party, only a database. Standing one up took an
afternoon and then **found seven defects, four of which stopped the application dead**: a GraphQL
enum that aborted every migration, two tables both called `redirect`, five module migrations sharing
two class names so that **ten tables were silently never created while `db:migrate` reported
success**, every product page 500-ing in a browser on an image host, a seed reporting `+` where it
meant `=`, made-to-order variants refused by the cart as out of stock, and every custom cart route
shadowed by a core Medusa one — which meant E7's R7 gate, marked ✅ below, had never executed. See §8
of [the E6 record](e6-delivery-promise.md).

None of those are delivery-promise bugs, and that is the point worth carrying into S2, S4 and S5:
the epics are not wrong, and the first contact with a real environment still cost seven fixes across
five other epics. **The cheapest sprint goal was the most informative one**, and the remaining three
have not yet paid that cost.

**What has landed:** 19 workspace packages and 23 storefront routes, spanning the studio, cart,
checkout, proofing, search, gift finder, SEO, reviews, messaging, shipping, tax and payments.
That is the substance of four sprints of Track A and Track B.

**What has not happened:** the run. As of this update the pure-domain suite is **1,675 of 1,681
passing**, and the six failures are not cosmetic:

- `apps/workers` cannot load `bullmq` at all — a broken install, so the worker tier's tests do not
  execute rather than failing.
- Three §43.4 contract-parity failures: the OpenAPI spec and `@tmm/order-lifecycle` have diverged.
  That gate exists precisely because a spec is only as true as the code that honours it.
- §9.3's URL contract has a failing case, and §9.3 is the rule the roadmap calls a permanent
  contract with Google.
- Two citations point at files that do not exist, both in the in-flight payments work.

None of that says the four sprints are wrong. It says the goals have not been demonstrated, and the
difference between those two statements is the whole point of this table. **Each sprint's goal needs
the S1 treatment — a numbered list of things that were executed — before its row turns green.**

**Re-checked 2026-08-08, on completing E7.** Three of the four failures above no longer reproduce,
and the fourth is an environment fault rather than a code one. Recorded here rather than deleted,
because "this was red and is now green" is the useful statement and a silently edited list is not:

| Listed failure | Now |
|---|---|
| Three §43.4 contract-parity failures | ✅ **9/9 pass.** The spec had diverged; `openapi.yaml` gained `Cart`, `CheckoutResult`, `/hooks/razorpay` and `/store/checkout/recover`, and `generated.ts` was regenerated. `check-drift` is clean |
| §9.3's URL contract had a failing case | ✅ **19/19 pass** |
| Two citations point at files that do not exist | ✅ `Every cited path resolves` |
| `apps/workers` cannot load `bullmq` | ✅ **Resolved 2026-08-08 — and the diagnosis above was wrong.** It was never a broken install: `node_modules` is intact. The shell's default Node is **20.20.2** and the suites need **22.6+** for `--experimental-strip-types`, so on Node 20 the runtime rejects the flag before any test loads and the failure presents as whichever workspace was being looked at. Under the **Node 24.13.0** already installed, with no reinstall: `apps/workers` **38/38**, the full suite **1,736/1,736**, `tsc --build` clean. **The fix is `nvm use 24`, not `npm ci`** — recorded because the prescribed remedy would not have worked, and an unreproducible red suite is how a team stops believing it. See §7 of [the D15 record](d15-whatsapp-deferred.md) |

The pure-domain suite is **1,480 of 1,480 passing** across `packages/**` as of that check. S2–S5 stayed
◐ regardless: none of this was the run, and E7's own goal — *"a personalised order can be paid for"* —
still has thirteen unexecuted items in front of it. **S3 has since had the run** (2026-08-15) and is
✅; S2, S4 and S5 have not.

✅ **That gate is no longer about to fail.** `ROUTE_BUDGETS` in
[`check-bundle-budgets.mjs`](../../scripts/check-bundle-budgets.mjs) mapped three routes against 23 built
ones; it now maps **32**, each assigned to one of §29.2's five page types with the reason stated.
The five listing routes share one `category` budget deliberately — they render the same shell, so a
regression in the shared facet panel shows on all five rather than on whichever one someone
remembered to list. ⚠️ **The mapping is still unproven**: `next build` has not completed on the
development machine (a damaged `npm ci`, §8 of [the E3 record](e3-storefront-pages.md)), so no
manifest has been measured against it. **E4.9's route is among the 32**: `/personalise/[slug]` takes
§29.2's `studio` allowance of 300 KB, paired with the `product` row so that a regression leaking the
editor into the PDP fails the *product* budget rather than the studio's generous one. That is risk
**R8** made checkable — and it is the mapping that most needs the unmeasured caveat above, because
the studio is the heaviest page in the application and the only one whose budget was written for a
route that did not yet exist.

**Re-checked 2026-08-08, on completing E4.3–E4.10.** The pure-domain suite is **1,749 of 1,749**
passing and the backend unit suite is 131 of 131; `check-references` resolves every citation. Two
things are worth recording rather than folding into that number:

- **§43.4's divergence gate is red again, and not for E4's reasons.** Seven `$ref`s under `/admin/*`
  point at schemas E8 has not written yet, so `openapi-typescript` refuses the whole file and
  `generated.ts` cannot be regenerated — which means it does not yet contain E4's three new store
  paths either. One command, once E8's schemas land. See §8 of [the E4 record](e4-personalisation-studio.md).
- **S2's goal is the one this most directly bears on**, and it stays ◐. *"A customer can type a name
  and see it on a real photograph, on a phone"* needs three things that code cannot supply: a bound
  object store and scanner, a placement measured against an actual shot, and somebody opening the
  page on a phone. All three are in §6 of the record.

**Re-checked 2026-08-08, on completing E9–E11.** The repository suite is **1,736 of 1,736 passing**
— the count moved with concurrent Sprint 3–4 work, so it is recorded as measured rather than as a
delta. `check-references` resolves every citation, `tsc --build` is clean across the package graph.
Three things are worth recording rather than folding into that number:

- **§43.4's divergence gate is green again**, and that closes the item the E4 record flagged rather
  than merely adding to it. The seven E9–E11 store paths plus four schemas went into `openapi.yaml`
  and `generated.ts` was regenerated whole — which means E4's three store paths are now in it too.
  `contracts:check` reports `✓ src/generated.ts matches openapi.yaml`. The regeneration also found a
  YAML fault worth knowing about: a tag inserted by line offset landed **inside** a `description: |`
  literal, and `openapi-typescript` reported it as a parse error 40 lines away. Insert relative to a
  named anchor, not an offset.
- **`npm run typecheck:apps` still cannot be run green end to end**, and the reason has moved.
  `@tmm/payments` and `@tmm/tax-invoice` fail `build:cjs` on a literal newline inside their inline
  `node -e`, so `build:packages` stops before producing their `dist/` — and both apps import them.
  Each workspace was typechecked individually instead: **both are clean for every file E9–E11
  authored.** What remains is four `exactOptionalPropertyTypes` errors in `studio-view.test.ts` and
  three `expect`-typing errors at `rate-limit.unit.spec.ts:66–70`, neither in a file this work wrote.
- **S5 stays ◐, and E9–E11's own goal is the clearest case of why.** Search degrading to the Postgres
  fallback and a replayed Shiprocket webhook returning its first response are the two behaviours the
  epics exist to guarantee, and neither can be proven by a unit test — both are in §5 of
  [the E9–E11 record](e9-e11-discovery-content-messaging.md), which lists eleven things to
  execute. Nothing here has touched a database, sent an email, or received a webhook.

**How S1's goal was verified**, rather than asserted:

- **A product exists.** Seeded in Postgres, published, with all five §7.1 shots and §21.2 tags
  across four dimensions.
- **It renders on a real PDP.** `GET /products/amber-oud-soy-candle` returns 200 from the live
  catalogue via `GET /store/product-page/:handle`; an unknown slug 404s. All fifteen §12.1 Phase 1
  zones are built, and the five with no data behind them remove themselves rather than render empty
  frames.
- **Every stock movement is ledgered.** `stock_ledger` is append-only by database trigger, with both
  documented invariants enforced as `CHECK` constraints and proven against the live database.

**Three defects were found by running it that no amount of review would have caught**, and each is
worth recording because each was invisible in the code:

1. `GET /store/product-page/:handle` returned **400 for every product** — Medusa's pricing module
   refuses the whole query without a currency in the context.
2. **Every price was one hundredth of itself.** Medusa v2 stores decimal *major* units; the route was
   written to v1's assumption and labelled them `price_minor`, so ₹1,499 rendered as ₹14.99. A
   plausible-looking number, not a crash.
3. The PDP promised **"Adds ₹0 and 0 working days"** for personalisation, because "not modelled yet"
   had been mapped to zero. §6.1 forbids manufactured urgency; a manufactured *saving* is the same
   failure pointed the other way.

**Carried into S2** — built but not yet fed by real data, because nothing models it: reviews,
"why it costs what it costs", care and safety, and the two merchandising rails (§17.2). The desktop
two-column layout and the §9.1 site shell landed with S1 rather than S2.

---

**Dependency spine — the things that cannot be reordered:**
```
E0.6 state machine ──► E7 checkout ──► E5 proofing ──► E8 order screens
E0.7 tokens ────────► E1 components ─► E3 pages
E2 catalogue ───────► E4 templates ──► E5 proofs ──► production artefacts
E5.10 capacity ─────► E6 delivery promise ──► PDP date ──► checkout date
Photography (owner, external) ──► E2 publish gate ──► launch
Brand story + copy (owner, external) ──► E10 ──► launch
Email domain warm-up + SPF/DKIM/DMARC ──► E11 ──► proof loop        [was: WhatsApp BSP approval]
```
**Updated 2026-08-07.** The seventh chain used to be WhatsApp BSP approval, and it was the worst of
the three external ones — days to weeks, rejectable for mechanical reasons, and sitting on the proof
loop. **D15 removes it.** What replaces it is genuinely smaller: email authentication and domain
warm-up are our own work on our own schedule, measured in days and startable now.

Two of the remaining chains still start **outside the development team** — photography and brand
copy, both owner work — and that is now the whole external schedule risk. It is why §42.2 sits in
Sprint 0 and why **R12** is the register's other Critical.

---

## 8. Phase 2 sprint outline

Trigger: Phase 1 exit criteria met **and** ~3,000+ monthly sessions (§39.2).

| Sprint | Focus |
|---|---|
| **S7** | Journal + occasion landing pages; pillar/cluster architecture (§25.4); FAQPage, Article, ItemList schema |
| **S8** | Full collection architecture (seasonal, mood, recipient); review engine automation with photo reviews and per-category timing; review moderation admin |
| **S9** | Marketing automation: abandoned cart, **abandoned personalisation** (§23.1 — higher intent, specific to this business), welcome series, post-purchase, back-in-stock |
| **S10** | Studio Phase 2: multiple placement areas, curated colours and clipart, save draft, share preview link; wishlist, recently viewed, frequently bought together |
| **S11** | Build-your-own gift box; quantity breaks; corporate gifting page + enquiry pipeline; customer gallery/UGC; gift wrap preview |

Phases 3 and 4 stay as §39.3–§39.4 define them: **conditional, triggered by evidence, not by calendar.** I will not sprint-plan them now — doing so would be the exact roadmap-push behaviour §39's closing note warns against.

---

## 9. Project risk register — technical additions

§41.1 is a genuine risk register and is carried forward whole. These are the *delivery and technical* risks it does not cover, since it was written at business altitude.

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | **Commerce engine chosen late or changed mid-build** | Medium | Critical | D1 decided in Sprint 0, in writing. A change after S3 is a restart, not a refactor | Owner |
| R2 | **Embroidery artefact path discovered in Sprint 4** (G5) | High if unaddressed | High | D3 modelled in Sprint 0; digitising supplier identified before S4 | Tech lead |
| R3 | **Physical sample loop is slower than the sprint** — printing, stitching and shipping a sample takes days per template | High | High | Start sample production in S2 against draft templates; §32's gate is calendar work, not code work | Owner + production |
| ~~R4~~ | ~~**WhatsApp template rejection** (G10)~~ — **CLOSED 2026-08-07 by D15.** WhatsApp is out of Phase 1, so there is no approval to be rejected | — | — | The mitigation was always *"keep email as the guaranteed proof channel"*; D15 is that mitigation taken to its conclusion. **Reopens the day WhatsApp is reinstated** | Tech lead |
| **R14** | **Single-channel proof loop** (D15) — email is now the only automated attempt. A spam-foldered proof is a silent failure that ends in a C1 cancel-and-refund, and the customer never saw it | Medium | **High** | SPF/DKIM/DMARC and a warmed sending domain before the first real order; monitor bounce and open rate on `proof_ready` specifically; both §36.2 chases are still mandatory (`REQUIRED_CHASE_ATTEMPTS = 2`); publish a WhatsApp number for humans to reach us on. **If proof approval rates disappoint, reinstating WhatsApp is the first lever** | Tech lead |
| R5 | **Font licensing for print/embroidery** (G4) | Medium | Medium | Audit licences in S0; commercial-output rights are a purchase, not a download | Designer |
| R6 | **Two state machines drift** (D4) | Medium | High | Single `lifecycle_state`, transitions the only writer, every transition audited | Backend lead |
| R7 | **Price manipulation via cart-line personalisation** (G2) | Medium | Critical | Server recomputes always; request-body prices ignored (§43.4); explicit test suite for this attack | Backend lead |
| R8 | **Studio bundle breaks the §29.2 budget** | High | Medium | Code-split from day one (E4.9); CI budget gate from the first commit, not retrofitted |Frontend |
| R9 | **Preview environments unaffordable for the backend** (G12) | Medium | Low | Decide in S0: ephemeral DB per PR, or shared dev backend + honest downgrade of §31.1 | Tech lead |
| R10 | **Accessibility retrofitted** — the studio is the hardest surface on the site (§33.2) | Medium | High | axe in CI from commit one; the studio's form-control parity designed in S2, not added in S6 | Frontend |
| R11 | **GST invoice sequence gaps under concurrency** (G7) | Medium | High | Gapless allocator with a dedicated sequence; reconciliation job; tested under load | Backend lead |
| R12 | **Owner unavailable for the parallel non-build track** — story, photography, copy, packaging, unit economics | High | Critical | §42.2 items are tracked as first-class dependencies on the same board with the same dates. A build cannot launch a brand that has not been written | Owner |
| R13 | **Scope creep into Phase 1** | High | High | §40's three questions applied to every request; anything added to Phase 1 must displace something in Phase 1 (§41.1's own rule) | PM |

---

## 10. What I need from you to proceed

**Blocking — Sprint 0 cannot start without these:**

1. **D1** — commerce engine. My recommendation: Medusa v2 self-hosted with Razorpay hosted fields. Reasoning in §1.
2. **C1** — proof non-response: auto-approve (§14.5) or cancel-and-refund (§43.3)? My recommendation: cancel and refund.
3. **D2–D6** — modular monolith, embroidery artefact model, order-state ownership, admin scope, auth topology.
4. **Team shape** — the sprint plan assumes the composition in §5. Correct me if it is different; every date moves with it.
5. **Launch date** and whether it targets a festive season (§42.1 #2) — this determines whether the D1 recommendation still holds.

**Also needed, but parallel — they do not block Sprint 0, they block launch:**
- The eighteen owner decisions in §42.1, particularly #4 (personalisation pricing model), #5 (daily production capacity), #6 (final launch product list), #13 (packaging spec and cost).
- The §42.2 next steps already underway or started now — photography above all, since §41.1 names it the most common cause of a delayed launch. The four items, what each blocks and what "done" looks like: [`docs/archive/owner-track.md`](owner-track.md).
- **Five vendor and credential items that block engineering rather than the calendar**, all with lead time and none of them work: Razorpay sandbox credentials (seven of E7's thirteen items), a malware scanner (**G11**), an image processor and the HEVC licensing answer (**OQ23**), a moderation vendor (**I5**), and an authenticated, warmed sending domain (**R14**). Four of the five need an approval or a signature rather than an engineer: [`docs/archive/procurement.md`](procurement.md).

**Awaiting your approval before any implementation begins.** Nothing in §6 or §7 is started until you have ruled on the blocking list.
