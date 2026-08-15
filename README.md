# The Melted Muse

Personalised gifting storefront — candles, teddy bears, printed goods.

**Current phase: S2–S5 code landed; none of it demonstrated.** Sprints 0 and 1 are complete and were
verified against a running stack. Everything since — the studio, cart, checkout, payments, proofing,
production, delivery promise, admin, search, gift finder, SEO, reviews, messaging and shipping — is
**written, typechecked and unit-tested, and has never been run.**

That distinction is this repository's governing rule, not a hedge:

> *An epic is "done" when the goal it serves demonstrably holds, not when its tasks are ticked.*
> — [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) §7.1

**What that means concretely.** 19 workspace packages and 23 migrations exist. **No migration has
been applied to Postgres. No HTTP request has reached any of the new routes. No payment, proof,
email, render or webhook has ever executed.** Each epic record ends with a numbered list of what
somebody must run; those lists are the real remaining work, and most of their items need a
provisioned environment rather than more code.

**1,736 pure-domain tests pass.** They prove the decisions are right. They cannot prove the system
runs, and Sprint 1 is the evidence for why that gap matters — running it found three defects that no
review had caught, including every price rendering at one hundredth of its value.

| | |
|---|---|
| **Nearest thing to a launch date** | None. [ADR 0004](docs/adr/0004-launch-window.md) — sprints are sized by work, not compressed to a date |
| **What blocks launch that code cannot fix** | Photography (gates E2's publish rule), brand copy, and the eight §32.1 items in [`docs/launch-checklist.md`](docs/launch-checklist.md) — every one is *evidence*, not implementation |
| **What blocks the demonstrations** | A provisioned environment: Postgres, Redis, object store, Resend, Razorpay keys. See [`docs/secrets.md`](docs/secrets.md) |

---

## Read these in this order

| Document | What it is |
|---|---|
| [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) | **Start here if you want the state of play.** All twelve epics with one line each, what is genuinely finished, and the five things everything else waits on |
| [`docs/Website_Planning_Document_v6.pdf`](docs/) | **The source of truth.** Strategy, specification, and the technical blueprint in §26–§35 and §43 |
| [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) | Phases → epics → tasks → sprints, plus the gaps and contradictions found in the source |
| [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) | **Where the build has got to**, in one page: what is finished, what every ◐ is waiting on, and the failures that belong to no single epic |
| [`TECHNICAL_ARCHITECTURE.md`](TECHNICAL_ARCHITECTURE.md) | Stack, topology, data model, API structure, hosting |
| [`DECISIONS.md`](DECISIONS.md) | **Rulings.** D1–D6 and C1–C6, each with its reversal cost and the sprint after which it is locked |
| [`docs/OPEN_QUESTIONS.md`](docs/OPEN_QUESTIONS.md) | Questions found by *building*, each with the conservative default the code took |
| [`docs/erd.md`](docs/erd.md) | The data model as an ERD (E0.4) |
| [`docs/sequence-diagrams.md`](docs/sequence-diagrams.md) | Checkout, upload, proofing, production, shipment (E0.14) |
| [`docs/e0-10-sandbox-order.md`](docs/e0-10-sandbox-order.md) | The end-to-end sandbox order, its transcript, and why the §43.6 gate is still open (E0.10) |
| [`docs/secrets.md`](docs/secrets.md) | Every secret the system needs, where it lives per environment, and the 2FA position (E0.11) |
| [`docs/adr/`](docs/adr/README.md) | The five decisions expensive enough to reverse that they needed more than a register row |
| [`docs/launch-checklist.md`](docs/launch-checklist.md) | **§32.1's eight items with empty evidence cells.** The honest answer to "are we ready to launch" |

**The epic records — what was built, and what has never been run.** Each ends with a numbered list of
things somebody must execute before its goal holds. Those lists are the remaining work.

| Record | Epic | Status |
|---|---|---|
| [`e3-storefront-pages.md`](docs/e3-storefront-pages.md) | E3 storefront pages | ◐ code landed |
| [`e4-personalisation-studio.md`](docs/e4-personalisation-studio.md) | E4 studio | ◐ code landed — all four pipeline edges are unbound ports |
| [`e5-proofing-production.md`](docs/e5-proofing-production.md) | E5 proofing and production | ◐ code landed |
| [`e6-delivery-promise.md`](docs/e6-delivery-promise.md) | E6 delivery promise | ◐ code landed |
| [`e7-cart-checkout-payments.md`](docs/e7-cart-checkout-payments.md) | E7 cart, checkout, payments | ◐ code landed |
| [`e8-order-management-admin.md`](docs/e8-order-management-admin.md) | E8 order management, admin | ◐ code landed |
| [`e9-e11-discovery-content-messaging.md`](docs/e9-e11-discovery-content-messaging.md) | E9–E11 discovery, content, messaging | ◐ code landed |
| [`accessibility-pass.md`](docs/accessibility-pass.md) | E12 manual a11y | ⬜ procedure written, never run |
| [`d15-whatsapp-deferred.md`](docs/d15-whatsapp-deferred.md) | D15 + ADR 0005 | ✅ ruling complete; its consequences unstarted |
| [`runbooks/`](docs/runbooks/README.md) | E12 §31.4 | ✅ all five written |

**Precedence:** planning document → `DECISIONS.md` → `TECHNICAL_ARCHITECTURE.md` →
`IMPLEMENTATION_ROADMAP.md`.

---

## The decisions everything else rests on

| | Ruling |
|---|---|
| **D1** Commerce engine | **Medusa v2, self-hosted**, Razorpay hosted fields. Four non-negotiables live *inside* checkout; a hosted checkout makes each one a workaround |
| **D2** Topology | **Modular monolith** — one backend, one Postgres, schema per module. Workers deploy separately |
| **D3** Production artefacts | **Typed**: `print_raster` / `print_vector` / `embroidery_stitch`. Embroidery is digitised manually — no renderer can produce a stitch file |
| **D4** Order state | `order.lifecycle_state` is the **single operational machine**; the engine owns money and shipment status |
| **D5** Admin | Extend the engine's admin **in place**; no separate admin application |
| **D6** Auth | Engine identity for both surfaces, 2FA on admin. **Proof links carry no session** — signed, expiring, single-purpose |
| **C1** Proof non-response | **Cancel and refund**, never auto-approve. "Never guess and produce" |

---

## Repository layout

```
packages/
  order-lifecycle/       §43.3's state machine — pure, zero-dependency          ✅ built
  personalisation-core/  constraints (E4.2) + server-side pricing (E4.6, R7)    ✅ built
  delivery-promise/      pincode × capacity × cut-offs → a date (E6, G3)        ✅ built
  catalogue/             §7.1 publish gate, §11.2 collections, §21.3 bundles    ✅ built
  rbac/                  §8's capability matrix, checked against the machine    ✅ built
  contracts/             openapi.yaml + the §43.4 divergence checks             ✅ built
  design-tokens/         §5 in code, with the §5.5 contrast fixes               ✅ built
  ui/                    §5.4's thirteen components, token-only                 ✅ built
  search/                §13.1 synonyms, facets, recovery, §28.4 log (E9, G8)   ✅ built
  gift-finder/           §13.2's rule engine + shareable code (E9)              ✅ built
  seo/                   G9 precedence, sitemaps, redirects, OG (E10)           ✅ built
  reviews/               §15.2 invites, moderation, aggregation (E10)           ✅ built
  messaging/             §23.2 cap, §30.3's three consents (E11, D15)           ✅ built
  shipping/              rates vs the promised date, tracking (E11)             ✅ built
  checkout/              cart rules, recovery plan, reservation TTL (E7)        ✅ built
  payments/              Razorpay decisions, COD rules, webhook guards (E7)     ✅ built
  tax-invoice/           GST, HSN, place of supply, gapless series (E7, G7)     ✅ built
  proofing/              proof rounds, approval tokens, C1's cut-off (E5)       ✅ built
  operations/            capacity, exception queue, founder dashboard (E8)      ✅ built
apps/
  backend/               Medusa v2 (D1) + our modules (D2) — 23 migrations      ◐ never migrated
  storefront/            Next.js App Router — every §9.2 Phase 1 page           ◐ never built or served
  workers/               job policies, retry ladder, durable queue (E0.9)       ✅ built
docs/                planning document, ERD, sequence diagrams, open questions
.github/workflows/   CI — domain tests, backend unit tests, the §5.1 gate
```

Four packages are consumed by the CommonJS backend and therefore ship **dual-format** ESM + CJS
builds; `dist/` is gitignored, so a clean checkout must run `npm run build:packages` before
typechecking or starting the backend.

## Running what exists

Node 22.6+ strips TypeScript natively, so the domain packages need **no install and no build**:

```bash
npm test          # every pure package, plus the worker tier and the storefront's rules
```

**1,736 tests**, no services, no build step.

The domain packages still have **zero runtime dependencies**, and that property is not negotiable.
Two dev-only packages are installed — `typescript` and `@types/node` — because Node strips types but
never checks them, so `tsconfig.base.json`'s strictness was unenforced until the first install. See
**D7** in [`DECISIONS.md`](DECISIONS.md); every dependency remains an explicit, approved decision.

```bash
npm run typecheck    # tsc --build across every package
```

## Running the whole stack

```bash
npm install
npm run infra:up                              # Postgres, Redis, MinIO, Mailpit
npm run build:packages                        # dual-format builds — dist/ is gitignored
npm run seed --workspace @tmm/backend         # idempotent; safe to re-run
npm run dev  --workspace @tmm/backend         # Medusa on :9000
npm run dev  --workspace @tmm/storefront      # Next on :3000
```

The storefront needs `MEDUSA_PUBLISHABLE_KEY` from the admin dashboard
(Settings → Publishable API Keys); everything else has a working default. See
[`apps/storefront/.env.example`](apps/storefront/.env.example).

**Design work without a backend.** `TMM_PDP_FIXTURE=1` serves the product page from an in-memory
fixture, so the storefront runs with no Postgres, Redis or Medusa at all:

```bash
TMM_PDP_FIXTURE=1 npm run dev --workspace @tmm/storefront
```

It is opt-in and deliberately **not** a fallback for a failed fetch — a backend that is down would
otherwise render a plausible product with an invented price and invented stock, with nothing on the
page saying so.


## E5 — proofing and production (roadmap §6, Sprints 3–5, parallel workstream)

**◐ Code landed, goal not demonstrated** — [`docs/e5-proofing-production.md`](docs/e5-proofing-production.md).
One pure package holds the rules; two migrations hold nine tables; five routes and one scheduled job are
written. **Neither migration has been applied, no proof has been rendered and no request has reached the
token endpoint.** §8 of the record lists what must be executed.

E5 is what stands between *the customer paid* and *we made the thing*. §43.3 puts one rule over all of
it and calls the guard that enforces it "the single most valuable line of code in the system" — *for an
order containing a personalised line, the only path into `in_production` is through `proof_approved`*.
That guard is `@tmm/order-lifecycle`'s and was written in Sprint 0. **E5 is everything along the edge it
guards.**

| Task | Status |
|---|---|
| E5.1 the frozen `design_snapshot` (§28.2) | ✅ a copy, never a reference — editing a template must never rewrite history. `takeSnapshot` **refuses rather than repairs**, and a trigger refuses to rewrite the copy while leaving the row's other columns mutable |
| E5.2 §14.5 auto-flagging | ◐ the rules and the retry policy exist; the renderer does not (**OQ44**). The line against `validateDesign` is the point: that one asks *is this legal*, this asks *is this legal and still going to disappoint* |
| E5.3 typed artefacts + manual digitising (D3, G5) | ✅ `planArtefact` returns a render job **or a task for a human** — no code path asks a renderer for a stitch file, and a `CHECK` says so at the database. The generator is a stub (**OQ44**) |
| E5.4 ICC, CMYK, bleed, safe margins, font licences (G4) | ✅ the colour profile is *data* on the template, copied into the snapshot, stated on the artefact — three copies deliberately: the specification, what was approved, what was made |
| E5.5 **batch/grid** review (§38.3 — one-at-a-time does not survive Diwali) | ✅ `planBatch` **partitions, never filters**. A filter returns a shorter list and the two proofs that quietly vanished are noticed a week later by a customer |
| E5.6 signed expiring token, email only (D15), **no login** | ✅ a login wall here *is a refund* — C1 cancels an unanswered proof, and §14.2 lets a guest buy without an account. The digest is checked **first**, so all a wrong token learns is `token_invalid` |
| E5.7 three rounds, then escalation (§37.3) | ✅ and the escalation is a **row with a deadline**. A refusal is a log line; implemented as a refusal alone the bound produces the stall C1 then refunds |
| E5.8 non-response per **C1** | ✅ a due chase **always beats** a due cut-off, so a chase that failed to send stays due forever and cancellation is unreachable until the message goes out. That ordering is how the guarantee is structural rather than arithmetic |
| E5.9 print-file download, access-logged (§27.3, §30.1) | ◐ the record is written **before** the route answers, and `artefact_download` is append-only by trigger. Storage key rather than a signed URL, and one guard unwired (**OQ46**) |
| E5.10 `production_capacity` (§21.4) | ✅ the table is E6's — the promise engine is what it is *for*; E5 added the write half. A candle books `pour` **and** `print`, all-or-nothing |
| E5.11 physical-sample gate (I6, G13) | ✅ enforced by a trigger, and satisfiable through the one audited route that writes the row. `spec_fingerprint` is the half that bites: requiring *a* sample is trivially satisfiable |

**Two open questions are worth reading before this epic is trusted.** **OQ43** — the I6 gate is enforced
by a TypeScript function *and* a Postgres function that must produce byte-identical fingerprints, and
nothing compares them; it is the only gate here with two enforcement points and no test between them.
**OQ44** — E5.2 and E5.3 join the outbox (OQ15) and the asset pipeline (OQ34) as work that cannot run in
the tier that owns it, which makes "does `apps/workers` get a data layer" a decision worth taking once
rather than a fourth time.


## E9–E11 — discovery, content and messaging (roadmap §6, Sprint 5, Track A)

**◐ Code landed, goal not demonstrated** — [`docs/e9-e11-discovery-content-messaging.md`](docs/e9-e11-discovery-content-messaging.md).
Six pure packages hold the decisions; four migrations hold the schema; seven store routes and two
scheduled jobs are written. **No migration has been applied, no request served, no email sent and no
webhook received.** §5 of the record lists eleven things somebody must execute.

| Task | Status |
|---|---|
| §13.1 search — synonyms, facets, typo tolerance, zero-result recovery | ✅ [`packages/search/`](packages/search/); `GET /store/search` degrades to a Postgres trigram query and reports `served_by` so the page knows its facet counts are **absent, not zero** |
| G8 index sync | ✅ `search-index-sync` (5 min, overlapping window, no watermark row) and `search-index-reconcile` (nightly, **the only pass that deletes**). In the backend beside the outbox dispatcher, for OQ15's reason |
| §28.4 `search_query_log` | ✅ salted session hash, **no customer id** — the search box on a personalisation store receives people's names (§30.3). The report ranks by distinct sessions, not raw count |
| §13.2 rule-based gift finder | ✅ [`packages/gift-finder/`](packages/gift-finder/) — filters on the brief, relaxes in a stated order, and prints what it gave up. The shareable code is derived, so a link needs no row and carries no identifier |
| G9 SEO field precedence | ✅ CMS override → entity field → derived → template default, with the **winning layer reported** — G9's cost was never that the wrong layer wins, it is that nobody could tell which one did |
| §25.1 segmented sitemaps, robots, redirects | ✅ `sitemap_index.xml` + per segment, `lastmod` omitted rather than invented, redirects validated at **write** time |
| §15.2 review engine | ✅ [`packages/reviews/`](packages/reviews/) — invites per capability, a screening pass that **flags rather than judges**, photo consent separate from the words, and no star average below five reviews |
| §25.3 dynamic OG images | ✅ [`/og`](apps/storefront/app/og/route.tsx) — media key never a URL, and a bad request renders the brand card rather than a 500 |
| §23.2 the three policies, centrally | ✅ [`packages/messaging/`](packages/messaging/) — one `decideDispatch`, because a cap implemented in one sender and forgotten in another is not a cap |
| §30.3 consent as data | ✅ `consent_record`, append-only **by database trigger**, all three consents, salted subject hash. A transactional withdrawal is refused with its reason |
| §26.4 Shiprocket tracking | ✅ [`packages/shipping/`](packages/shipping/) + `POST /hooks/shiprocket` — verifies, claims `idempotency_key` before acting, and enqueues the owed transition through the outbox. Writes no `lifecycle_state` (D4) |
| Shiprocket **outbound** — rates, labels, pickup | ❌ the decisions are tested; the HTTP client lands with E8's order screens |
| React Email bodies; low-stock and proof-queue schedulers | ❌ the catalogue, the cap exemptions and the send path exist; the bodies and the timing do not |
| Admin screens for redirects and review moderation | ❌ both APIs' decisions exist; the screens are E8 (D5 extends the engine's admin in place) |

**§9.2's five legal policies stay in-repo.** A CMS-backed `/policies/{slug}` route was built during
this work and **removed** rather than kept: [`lib/content/policies.ts`](apps/storefront/lib/content/policies.ts)
argues the in-repo case better — the set is fixed, a test asserts which five, and those URLs are
quoted in disputes and in Razorpay's onboarding. `content_document` serves editorial content, and its
first storefront consumer is the journal in Phase 2.

## E12 — non-functional hardening (roadmap §6, Sprint 6 *but enforced from E0.8*)

**The gates are built. None of the evidence exists.** That split is the whole status of this epic,
and it is not a technicality: half of E12 is machinery that fails a build, and half is proof that a
human did something — a timed restore, a booked penetration test, a parcel that arrived.

| Task | Status |
|---|---|
| CSP enforced, not report-only (§30.1) | ✅ [`lib/security/csp.ts`](apps/storefront/lib/security/csp.ts) — nonce-based, `strict-dynamic`, no `unsafe-inline` in `script-src`. Enforced from the commit that introduced it, not soaked in report-only first |
| §29.3's three-script budget | ✅ a registry that **fails the test suite at four**, not a number in a document. All three vendors sit at `enabled: false` because none is in the built site |
| §16 security headers | ✅ [`lib/security/headers.ts`](apps/storefront/lib/security/headers.ts), applied to every response including static assets |
| CSP violation sink | ✅ [`/api/csp-report`](apps/storefront/app/api/csp-report/route.ts) — hostile-input surface; never echoes, never logs `script-sample` |
| §29.2 budgets, single source | ✅ [`scripts/page-budgets.mjs`](scripts/page-budgets.mjs) — one copy of §29's numbers, read by the bundle gate and generating [`lighthouserc.json`](lighthouserc.json), with a drift check in CI |
| Lighthouse CI (§29.4) | ◐ job written; **2 of §29.2's 5 page types gated**. studio and checkout have no route; category has one and needs a seeded backend |
| Automated axe (§33.3) | ◐ job written, tagged through `wcag22aa` — omitting that tag would skip focus-not-obscured and target-size, the two this site is likeliest to fail |
| Manual keyboard + screen-reader passes | ⬜ [`docs/accessibility-pass.md`](docs/accessibility-pass.md) — written procedure, never run. It states which WCAG 2.2 criteria axe **cannot** see; four of the eight are the 2.2 additions |
| §31.4 runbooks | ✅ all five, in [`docs/runbooks/`](docs/runbooks/README.md) — payment outage, courier outage, site down, database restore, bad deployment |
| Load test at 3× peak | ◐ [`load-tests/`](load-tests/README.md) — k6, no npm dependency. The peak is **derived from §39.2 and shown**, not a round number. The scenario **aborts** rather than silently skipping the surfaces that do not exist |
| §32.1 pre-launch checklist | ◐ [`docs/launch-checklist.md`](docs/launch-checklist.md) — all eight items with owner, verifier and an empty evidence cell |
| Tested restore; rollback tested | ⛔ procedures written and timed; **drills not run**. Needs a provisioned Neon project. RPO < 1h and RTO < 4h remain commitments, not measurements |
| Third-party penetration test | ⛔ **not scheduled.** A vendor engagement with weeks of lead time — book it before the surfaces it tests are finished |
| A real personalised order shipped | ⛔ blocked on everything, and on a physical workshop |

**Why the ⛔ rows cannot be closed by writing code.** §32.1 asks for evidence, not implementation:
real money moved and refunded, a message read on a phone, a restore timed with a stopwatch, a parcel
delivered. `docs/launch-checklist.md` exists so those stay visible as empty cells rather than being
discovered in launch week, and so each has a named owner and a **different** named verifier.

## Sprint 1 progress (roadmap §6, E1–E3)

**Sprint goal: *"A product exists, renders on a real PDP, and every stock movement is ledgered."*
Met, and verified end to end against a running stack rather than asserted.**

| Task | Status |
|---|---|
| E1 §5.4 component library | ✅ [`packages/ui/`](packages/ui/) — thirteen components, no authored colour or size, gated by test |
| E2 catalogue, tagging, bundles, publish gate | ✅ [`packages/catalogue/`](packages/catalogue/) + the backend module |
| E2 `stock_ledger` + `audit_log` (I10) | ✅ append-only by database trigger, both invariants enforced as `CHECK` constraints |
| E2 atomic reservation with TTL (§21.4, §27.2) | ✅ [`apps/backend/src/workflows/reserve-stock.ts`](apps/backend/src/workflows/reserve-stock.ts) |
| E3 PDP — the full §12.1 Phase 1 zone list, in order | ✅ all fifteen zones; order is data and gated by test |
| E3 §9.1 primary navigation and site shell | ✅ five top-level items — the cap is a test, not a comment |
| E3 §25.2 Product+Offer and BreadcrumbList | ✅ built from the same view model the page renders |
| E4.1–E4.2 template model + constraint engine | ✅ [`packages/personalisation-core/`](packages/personalisation-core/) |

**Not yet fed by real data** — built, but the catalogue models nothing behind them, so each zone
removes itself rather than rendering an empty frame: reviews, "why it costs what it costs", care and
safety, and the two §17.2 merchandising rails.

## Sprint 0 progress (roadmap §6, E0)

| Task | Status |
|---|---|
| E0.1 Sign off D1–D6, C1–C6 in writing | ✅ [`DECISIONS.md`](DECISIONS.md) |
| E0.3 Monorepo scaffold | ◐ workspaces, tsconfig, gitignore, CI — app scaffolds pending |
| E0.4 ERD incl. `audit_log`, `stock_ledger`, `idempotency_key`, `outbox` | ✅ [`docs/erd.md`](docs/erd.md) |
| E0.5 OpenAPI 3.1 skeleton — checkout + personalisation | ✅ [`packages/contracts/openapi.yaml`](packages/contracts/openapi.yaml) |
| E0.6 Order state machine + guards + tests | ✅ [`packages/order-lifecycle/`](packages/order-lifecycle/) |
| E0.7 Design tokens in code | ✅ [`packages/design-tokens/`](packages/design-tokens/) — moved from `lib/tokens/`, closing OQ6 |
| E0.8 CI enforcing gates | ◐ domain tests, no-raw-hex, strict types, environment documentation, §29.2's JavaScript budgets and the §29 budget-drift check run today. **Lighthouse and axe jobs are now written** — fetched with `npx` at the point of use, so neither adds a repository dependency — and activate with the first approved install. Chromatic and Playwright still wait on one. See [E12 status](IMPLEMENTATION_ROADMAP.md) |
| E0.14 Sequence diagrams | ✅ [`docs/sequence-diagrams.md`](docs/sequence-diagrams.md) |
| E0.11 RBAC roles defined (§30.1) | ◐ [`packages/rbac/`](packages/rbac/) — §8's capability matrix in code and cross-checked against the lifecycle machine; [`docs/secrets.md`](docs/secrets.md) inventories every secret and the two `.env.example` files are gated. Provisioning the secret manager and enforcing 2FA remain owner work |
| E0.12 WhatsApp templates | ⏸️ **Deferred out of Phase 1** — drafted, not submitted. See **D15** |
| E0.2, E0.9, E0.10, E0.13 | ◐ Brand clearance, environments, secrets, accounts — owner and infrastructure work. **Razorpay account exists** (2026-08-07); the rest are unprovisioned |

**WhatsApp is deferred (D15, 2026-08-07).** Email is the sole automated channel at launch — every
§23.1 message, including the proof loop. This removes the one launch dependency with an external
calendar and no substitute, and the architecture already permitted it: §23.1 names email the
*guaranteed* channel and WhatsApp *additive*, and the proof link carries no session either way (D6),
so the channel was always a delivery detail. The nine drafts in
[`docs/whatsapp-templates.md`](docs/whatsapp-templates.md) are kept, finished and unsubmitted, so
reinstating it is owner review plus BSP lead time rather than a rewrite. **Click-to-chat is
unaffected** — a `wa.me` link needs no BSP.

Two consequences worth holding onto: **email deliverability is now launch-critical** (SPF, DKIM,
DMARC, warmed domain — roadmap E11, risk **R14**), and the notification layer must stay
channel-pluggable so WhatsApp returns as an adapter.

**The remaining external chains are both owner work: photography and brand copy** (risk R12).
Photography gates E2's publish rule — five mandatory shots per product — and therefore gates launch.
