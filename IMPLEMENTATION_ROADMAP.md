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
| G10 | **WhatsApp template approval lead time** | §23.1, §26.4, §36.2 | BSP template approval takes days to weeks and templates cannot be changed freely. Proof-approval messaging is on the critical path; template drafting must start in Sprint 0, not Sprint 4. |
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
| **I12** | **Draft WhatsApp templates in Sprint 0** (G10) | Approval is a calendar dependency outside our control, on the critical path | None — sequencing only |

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
- E0.12 **Draft WhatsApp message templates and submit for BSP approval** (I12, G10)
- E0.13 Accounts provisioned: Razorpay, Shiprocket, WhatsApp BSP, CDN, search, CMS, Sentry, GA4, Search Console (§42.2)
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

### E5 — Proofing and production pipeline *(Sprints 3–5 — parallel workstream)*
- E5.1 `proof` with `design_snapshot` — a frozen copy, never a reference (§28.2)
- E5.2 Proof generation worker: high-resolution render, auto-flagging of borderline resolution / character count / contrast (§14.5)
- E5.3 **Production artefact abstraction** with `print_raster` / `print_vector` / `embroidery_stitch` types (D3, G5), including the manual digitising task for embroidery
- E5.4 Colour-managed output: ICC profiles, CMYK conversion, bleed, safe margins, licensed embedded fonts (G4)
- E5.5 Proofing queue admin: single and **batch/grid review** — §38.3 says one-at-a-time does not survive Diwali, so batch is Phase 1, not Phase 2
- E5.6 Customer approval via signed expiring token — email + WhatsApp, no login (§14.5, §43.4)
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

### E7 — Cart, checkout, payments *(Sprints 3–4)*
- Cart with personalisation thumbnail + summary + edit-returns-to-studio (§18.1)
- Cross-device persistence; free-shipping progress; pincode estimate in cart
- Guest checkout, single scrollable page (§18.2)
- Razorpay: UPI intent + QR, cards, net banking, wallets, EMI
- **COD rules** by value, pincode, and custom-item flag; optional partial advance (§18.2, §20.1)
- Gift note, gift wrap upgrade, **hide-invoice flag** (§8.1, §12.2)
- Atomic stock reservation with TTL and release (§27.2, §43.3)
- Idempotent, signature-verified payment webhooks (§43.4, I4)
- Failure handling that never loses cart or personalisation; recovery link by email + WhatsApp
- GST invoice with HSN, place-of-supply, gapless sequence (G7)

### E8 — Order management and admin *(Sprints 4–5)*
- Custom admin: orders, proofing queue, inventory alerts, founder dashboard (D5, §34.4)
- Engine-native admin configured for products, inventory, discounts, customers, shipping, taxes
- Order lifecycle screens driven **only** by state-machine transitions (D4) — no status dropdown that writes the column
- Packing slips, invoices, exception queue (§36.1)
- Roles and least privilege, 2FA enforced (§21.5, §30.1)
- Reports: bestsellers, revenue by category, repeat rate, abandoned carts, personalisation attach rate

### E9 — Discovery: search, facets, gift finder *(Sprint 5)*
- Instant search, typo tolerance, curated synonyms, zero-result recovery, popular searches (§13.1)
- Facets per §13.1; index sync strategy (G8); fallback to DB queries when search is down (§27.2)
- `search_query_log` — zero-result queries are a product roadmap (§28.4)
- **Rule-based** gift finder: occasion → recipient → budget → optional mood; shareable shortlist URL; instrumented by step (§13.2)

### E10 — Content, SEO, trust *(Sprint 5)*
- CMS: policies, About, banners, canonical brand story (§3.4)
- Segmented sitemaps, robots.txt, canonicals, redirects from admin (§25.1)
- SEO fields with a documented precedence rule (G9)
- Launch-phase trust set: founder story, workshop photography, guarantee, published contact and WhatsApp (§15.2)
- Review engine schema + verified-purchase invite mechanism (display in Phase 1; automated request timing in Phase 2)
- Dynamic OG images; automated internal linking (§25.3)

### E11 — Integrations and messaging *(Sprints 4–5)*
- Shiprocket: rates, labels, pickup, tracking webhooks (idempotent, signature-verified)
- Transactional email + WhatsApp for order, proof, shipped, delivered (§23.1) — **not** marketing
- Consent as data: three separate consents with timestamp and source (§30.3)
- Frequency cap set centrally (§23.2)
- Low-stock and proof-queue alerts to the owner (§21.4, §31.3)

### E12 — Non-functional hardening *(Sprint 6, but enforced from E0.8)*
- Performance budgets met on all five page types (§29.2); RUM by device class and connection
- WCAG 2.2 AA on the purchase path: automated axe, manual keyboard walkthrough, NVDA/VoiceOver pass (§33.3)
- Security: CSP enforced not report-only, headers, rate limits, bot protection off the checkout path, **third-party penetration test** (§30.1, §32)
- Load test at 3× expected peak (§31.4)
- Backups + **tested restore**; rollback tested; runbooks written (§31.4)
- Analytics tracking plan version-controlled; server-side purchase events (§34.1–§34.2)
- **§32.1 pre-launch checklist in full**, including a real personalised order placed, proofed, produced and shipped before the store opens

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
| **S2** | *"A customer can type a name and see it on a real photograph, on a phone"* | ⬜ Next |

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
WhatsApp template approval (BSP, external) ──► E11 ──► proof loop
```
Three of those seven chains start **outside the development team**. That is the honest schedule risk on this project, and it is why E0.12 and §42.2 sit in Sprint 0.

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
| R4 | **WhatsApp template rejection** (G10) | Medium | High | Submit in S0; keep email as the guaranteed proof channel so the pipeline never depends on a single BSP approval | Tech lead |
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
- The §42.2 next steps already underway or started now — photography above all, since §41.1 names it the most common cause of a delayed launch.

**Awaiting your approval before any implementation begins.** Nothing in §6 or §7 is started until you have ruled on the blocking list.
