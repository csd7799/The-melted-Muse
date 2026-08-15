# The Melted Muse — Technical Architecture

**Derived from:** `Website_Planning_Document_v6.pdf` §26–§35, §43 (the technical blueprint), and `IMPLEMENTATION_ROADMAP.md`.
**Status:** Draft for approval. No code written.
**Scope:** Phase 1 (launch) architecture, with Phase 2–4 extension points named where they change a decision made now.

---

## 0. Assumptions this architecture is built on

You have not yet ruled on the blocking decisions from the roadmap. Rather than stop, I have built the architecture on my stated recommendations and marked each one. **If you rule differently, the affected sections change — the cost of each reversal is stated so you can see what a different answer buys or costs.**

| Ref | Assumption | Cost if you rule otherwise |
|---|---|---|
| **A1** | Commerce engine is **Medusa v2**, self-hosted (D1) | Shopify → §3, §5, §6, §7, §8 substantially rewritten; ~2 weeks of the plan returned, ~3 mechanisms in §18.2/§21.4 downgraded |
| **A2** | **Modular monolith** — one backend runtime, one Postgres (D2) | Two services → +1 sprint, distributed transactions on cart↔design, two pipelines |
| **A3** | Production artefacts are **typed**: raster / vector / embroidery-stitch, embroidery digitised manually (D3) | Reverting means the teddy line has no production path at all |
| **A4** | `order.lifecycle_state` is the single operational state machine; the engine owns money and shipment status (D4) | Two state machines drift; §34 operational metrics become unreliable |
| **A5** | **Engine-native admin extended in place**, not a separate admin app (D5) | Separate app → +2–3 sprints |
| **A6** | Proof non-response → **cancel and refund** per §43.3, not auto-approve per §14.5 (C1) | Auto-approve → one transition guard and one policy page change; decide before S4 |
| **A7** | ~~Hosting region **AWS ap-south-1 (Mumbai)**~~ → **RULED: Render + Neon, Singapore** ([ADR 0003](docs/adr/0003-hosting-platform.md)) | Team is one operator. Trade-off — ~40–60ms latency, Singapore residency — accepted in the ADR |

---

## 1. Architectural principles

Six rules. Everything below is downstream of them, and any design argument gets settled by pointing at one.

1. **The server owns every number that becomes money.** Price, discount, personalisation surcharge, tax, shipping. A price in a request body is ignored and recomputed (§27.2, §43.4). This is stated first because §27.2 calls it "the single most commonly exploited weakness in custom e-commerce builds."
2. **The domain is pure; the infrastructure is replaceable.** Personalisation constraint logic, pricing, delivery-date computation and the order state machine are pure TypeScript packages with no I/O, no framework and no vendor import. They are unit-testable in milliseconds and survive a change of engine, ORM or host.
3. **One source of truth per fact.** Stock lives in one place. Order state lives in one column. A price is computed by one function. Where two systems could own a fact, one is named owner and the other reads.
4. **Long work is asynchronous and idempotent.** Rendering, print-file generation, messaging, indexing, reporting — queued jobs with retry, dead-letter, and replay safety (§27.2).
5. **Every state change is auditable.** Actor, timestamp, before, after — append-only, including changes made by the system (§27.2, §43.3).
6. **Third parties fail without taking the store down.** Search down → database query. Reviews down → hide the section. Recommendations down → bestsellers. Nothing third-party sits between a customer and checkout (§27.2).

**SOLID, made concrete** — because the instruction to "follow SOLID" is meaningless unless it names structures:

| | Rule in this codebase |
|---|---|
| **S**ingle responsibility | One module = one bounded context = one folder = one owner. The personalisation module never touches shipping. The delivery-promise module never writes. |
| **O**pen/closed | New product categories, personalisation area types, payment methods and courier partners arrive as new implementations of an existing port, not as `if` branches in existing code. A new personalisation area type must not require editing the studio's renderer. |
| **L**iskov | Every implementation of a port (`PaymentProvider`, `CourierProvider`, `StorageProvider`, `NotificationChannel`, `ArtefactGenerator`) is substitutable in tests with an in-memory fake. If a fake cannot satisfy the contract, the contract is wrong. |
| **I**nterface segregation | The storefront depends on a read-only catalogue port, not on the full commerce module. The proofing queue depends on a proof port, not on the order aggregate. |
| **D**ependency inversion | Domain packages define the interfaces; infrastructure implements them. `packages/personalisation-core` has zero dependencies — that constraint is enforced by a lint rule, not by good intentions. |

---

## 2. System context and component architecture

### 2.1 Context

```
                          ┌──────────────────────────┐
   Customer (mobile-first)│  Storefront — Next.js    │
   ──────────────────────►│  SSG/ISR + RSC + islands │
                          └────────────┬─────────────┘
                                       │ HTTPS (Store API)
                          ┌────────────▼─────────────┐
   Owner / staff ────────►│  Backend — Medusa v2     │◄──── Admin UI (extended in place)
   (2FA, RBAC)            │  commerce + custom mods  │
                          └──┬──────┬──────┬─────┬───┘
                             │      │      │     │
              ┌──────────────┘      │      │     └────────────────┐
              ▼                     ▼      ▼                      ▼
      ┌───────────────┐   ┌──────────────┐  ┌──────────────┐  ┌──────────┐
      │ PostgreSQL    │   │ Redis        │  │ Object store │  │ Workers  │
      │ (single DB,   │   │ queue+cache  │  │ R2 + CDN     │  │ render / │
      │  schemas by   │   │ + locks      │  │ (private)    │  │ jobs     │
      │  module)      │   └──────────────┘  └──────────────┘  └──────────┘
              │
   ───────────┴──────────────── external ─────────────────────────────────
   Razorpay · Shiprocket · Meilisearch · Sanity CMS · Cloudinary ·
   Resend (email) · WhatsApp Cloud API · Sentry · GA4 · Clarity · GrowthBook
```

### 2.2 Components and responsibilities

Maps §27.1's nine components onto this topology, with the two additions the roadmap identified (Delivery Promise, Production Artefacts).

| Component | Responsibility | Runtime | Owns data? |
|---|---|---|---|
| **Storefront** | Rendering, routing, SEO, studio UI. Holds no secrets, makes no privileged unauthenticated calls (§27.1) | Vercel (edge + Node) | No |
| **Commerce core** (Medusa) | Products, variants, inventory, pricing, cart, promotions, orders, customers, tax, regions | Render web service | Yes |
| **Personalisation module** | Templates, areas, constraints, designs, assets, preview orchestration, surcharge pricing | Same runtime, own schema | Yes |
| **Proofing module** | Proof lifecycle, snapshots, approval tokens, change rounds, staff review | Same runtime, own schema | Yes |
| **Production module** | Typed artefacts, digitising tasks, capacity, QC records | Same runtime, own schema | Yes |
| **Delivery Promise module** | Pincode × stock × lead time × capacity × cut-offs → **a date** | Same runtime, mostly pure | Read-only + cache |
| **Compliance module** | GST invoice sequence, consent records, retention jobs, audit log, DSAR export | Same runtime, own schema | Yes |
| **Workers** | Rendering, print artefact, messaging, index sync, reports, retention purge, outbox dispatch | Separate Render background worker | No |
| **Media pipeline** | Signed upload, scan, EXIF strip, derivatives, CDN delivery | R2 + scan worker + Cloudinary | Yes (blobs) |
| **Search** | Product/collection/content index, query serving, analytics | Meilisearch Cloud | Derived only |
| **CMS** | Editorial, landing pages, policies, banners, brand story | Sanity | Yes (content) |
| **Notification layer** | Templated email + WhatsApp, delivery tracking, retries, frequency cap | Same runtime + workers | Yes (log) |

**Why workers are a separate deployable while personalisation is not** (A2): rendering is CPU-bound and bursty; it must be scaled and restarted independently of the web tier, and a rendering crash must never take checkout with it. Personalisation *logic* is neither — it is a transaction that shares the cart's database session.

---

## 3. Tech stack

Every row: the choice, the reason grounded in the document, and the escape hatch — because §26.4 says "prefer services with an export path so no single vendor becomes impossible to leave."

### 3.1 Frontend

| Layer | Choice | Why | Escape hatch |
|---|---|---|---|
| Framework | **Next.js 15, App Router, React 19, TypeScript strict** | §25.1 mandates server-rendered HTML with product data in the initial payload; ISR per §27.4; RSC keeps client JS inside §29.2's budgets | Standard React; storefront is replaceable without touching the backend |
| Styling | **Tailwind CSS v4**, theme generated from `@tmm/design-tokens` | §5.1's rule — no raw hex anywhere — becomes a lint failure, not a code review comment | Tokens are a JSON source; any consumer can read them |
| Components | **Radix UI primitives** + house components in `@tmm/ui` | §33's WCAG 2.2 AA on focus management, dialogs, and the cart drawer is where hand-rolled components fail | Primitives are unstyled and swappable |
| Motion | **CSS transforms/opacity first**; `motion` (~5KB gz) only where CSS cannot | §5.3a's non-negotiable 15KB budget, no LCP animation, `prefers-reduced-motion` honoured by removal | Delete the library; CSS path remains |
| Forms | **react-hook-form** + Zod resolvers from `@tmm/contracts` | The same schema validates in browser and on server (§27.2) | — |
| Client data | **TanStack Query** in client islands only (cart, studio, admin) | RSC covers the rest; no global store | — |
| Studio state | **XState** finite machine | The studio *is* a state machine with async edges; it also makes §33.2's live text summary derivable from state rather than hand-maintained | Machine definition is declarative JSON-like |
| Testing | Vitest, Testing Library, **Playwright** (E2E), **axe-core**, Storybook + Chromatic | §32's eight layers, including visual regression | — |

### 3.2 Backend

| Layer | Choice | Why | Escape hatch |
|---|---|---|---|
| Commerce engine | **Medusa v2** (Node/TypeScript) | §26.2's Path B: proven engine for catalogue/cart/orders/tax; module + workflow architecture accepts our custom domains as first-class modules rather than plugins-around-the-edges; full control of checkout, which §18.2 and §21.4 require | Open source, own the DB, no revenue share |
| Language | TypeScript strict, one language across storefront, backend, workers | §41.2's one-maintainer assumption; shared contract and domain packages | — |
| ORM | **MikroORM** (Medusa-native) for all modules — commerce *and* custom | Deliberate deviation from §26.4's "Prisma or equivalent": **two ORMs over one database means two migration systems and two connection pools.** One migration history is worth more than a preferred query builder | Migrations are versioned SQL; portable |
| Jobs/queue | **BullMQ on Redis** | §27.2's async rule; retries, backoff, dead-letter, scheduled and repeatable jobs | Queue contract is an internal port |
| Render/print | **sharp** (raster, ICC/CMYK via littleCMS), **resvg** (vector→raster), **pdf-lib** (print PDF with bleed) | Deterministic, no browser in the render path, low memory; a headless-Chromium renderer costs ~10× the memory per job and introduces font-rendering variance between preview and print — unacceptable when §32 calls print-output the most important test | `ArtefactGenerator` port; per-type implementations |
| Validation | **Zod** schemas in `@tmm/contracts`, shared browser↔server | Makes §27.2's "re-validate on the server" structural | — |
| API docs | **OpenAPI 3.1**, generated types, CI divergence check | §43.4: "a contract that is not enforced by the pipeline is documentation, and documentation drifts" | — |

### 3.3 Data and infrastructure

| Layer | Choice | Why | Escape hatch |
|---|---|---|---|
| Database | **PostgreSQL 16 — Neon** (PITR + branching) | §31.4's RPO < 1 hour requires point-in-time recovery; Neon's branching also solves §31.1's per-PR backend preview, which was an open problem under the AWS plan (G12, R9) | Standard Postgres; `pg_dump` portable |
| Cache/queue/locks | **Redis — Render Key Value** (Upstash as the alternative) | Session-adjacent cache, BullMQ, distributed locks for stock and invoice sequence | — |
| Object storage | **Cloudflare R2** — separate private buckets, region-pinned | §30.1: uploads served from a separate storage domain, never the application origin. No egress fees, which matters because the media pipeline serves derivatives continuously | S3-compatible API; a de-facto standard |
| Media delivery | **Cloudinary** for derivatives and on-the-fly transforms | §5.6's fixed aspect ratios "enforced by the CDN"; §7.3's "web derivatives generated from the master, never hand-exported" | Masters live in R2, not Cloudinary — re-derivable anywhere |
| Search | **Meilisearch Cloud** | §13.1's typo tolerance, synonyms, facets, analytics, at a fraction of Algolia's cost at this catalogue size | Index is derived; rebuildable from Postgres in minutes |
| CMS | **Sanity** | §27.1's editorial content, structured, with a real content API and preview | Content export as NDJSON |
| Hosting — storefront | **Vercel** | ISR, edge, per-PR preview deployments (§31.1), first-class Next.js | Any Node host; ISR degrades to SSR |
| Hosting — backend/workers | **Render, Singapore** ([ADR 0003](docs/adr/0003-hosting-platform.md)) | The team is one operator; §17.2's own test says take the lighter path and say so. Costs ~40–60ms latency to Indian customers and moves residency out of India — both accepted explicitly in the ADR | Containers; portable |
| IaC | **`render.yaml` blueprint**, plus Terraform for Neon and Cloudflare | §41.1: "infrastructure defined as code rather than configured by hand" | — |
| Edge/WAF | **Cloudflare** in front of everything | §30.1's rate limiting and bot protection, plus DDoS and cache rules | DNS-level change |

### 3.4 Third-party services

| Role | Choice | Note |
|---|---|---|
| Payments | **Razorpay** — UPI intent + QR, cards, net banking, wallets, EMI | §26.4. Hosted fields keep PCI at SAQ-A (§30.2). PayU as the Phase 2 fallback provider behind the same port |
| Shipping | **Shiprocket** | §26.4. Rates, labels, pickup, tracking webhooks. `CourierProvider` port allows Delhivery direct later |
| Email | **Resend** + React Email templates | Transactional only at launch, and — since **D15** — the **only** automated channel. SPF/DKIM/DMARC and domain warm-up are launch-critical, not hygiene (risk R14). SES ap-south-1 is the scale path if volume or cost demands |
| ~~WhatsApp~~ | ~~**Meta WhatsApp Cloud API** direct, thin adapter~~ | **Deferred out of Phase 1 (D15, 2026-08-07).** Not integrated, not provisioned, no launch flow depends on it. The `NotificationChannel` port below stays as designed so it returns as an adapter; the nine templates stay drafted. **Click-to-chat (`wa.me`) is unaffected** — it needs no BSP |
| Malware scan | **ClamAV** in a Render background worker on the upload queue, plus content-type verification | §14.4 step 3, "non-negotiable" |
| Image moderation | **AWS Rekognition** moderation labels, pre-queue | Roadmap I5 — reduces staff exposure to illegal content given §30.3's note that uploads frequently show children. Human review still decides (§30.4) |
| Errors/tracing | **Sentry** | §31.3, with release tagging and source maps |
| Uptime/synthetics/logs | **Better Stack** | §31.3's multi-region synthetic checks on home, product, checkout |
| Product analytics | **GA4** + server-side purchase events | §34.2: purchases are server-side truth |
| Session replay | **Microsoft Clarity** | §35.2's method for launch traffic. Free and light — matters because §29.3 caps third-party scripts at three |
| Feature flags | **GrowthBook** | §31.2's dark-ship requirement now; §35's experimentation platform later, without a second vendor |

**Third-party browser script budget at launch = 3** (GA4, Clarity, Razorpay), exactly §29.3's cap. Sentry ships as part of the app bundle; GrowthBook flags are evaluated server-side. Any fourth script needs a named owner and a measured justification.

---

## 4. Repository and folder structure

**Turborepo monorepo.** One repository, because §41.2 assumes one maintainer and because the contract, tokens and domain packages must be *imported*, not copied.

```
themeltedmuse/
├─ apps/
│  ├─ storefront/                    # Next.js 15 — customer-facing
│  ├─ backend/                       # Medusa v2 — commerce + custom modules + admin ext
│  └─ workers/                       # Job processors (render, print, messaging, sync)
│
├─ packages/
│  ├─ design-tokens/                 # §5 — source of truth, no raw hex anywhere else
│  ├─ ui/                            # §5.4 component library + Storybook
│  ├─ contracts/                     # Zod schemas + OpenAPI + generated types
│  ├─ personalisation-core/          # PURE domain — zero dependencies
│  ├─ delivery-promise/              # PURE domain — zero dependencies
│  ├─ order-state/                   # PURE domain — §43.3 machine + guards
│  ├─ pricing/                       # PURE domain — surcharges, bundles, thresholds
│  ├─ config/                        # eslint, tsconfig, tailwind preset, vitest
│  └─ testing/                       # fakes for every port, fixtures, factories
│
├─ infra/                            # render.yaml + Terraform — Neon, R2, Cloudflare
├─ docs/
│  ├─ adr/                           # Architecture Decision Records (D1–D6 live here)
│  ├─ erd/                           # §43.2 — Mermaid, rendered on commit
│  ├─ sequence/                      # checkout, payment, proofing, production, shipment
│  ├─ runbooks/                      # §31.4 — outage, reconciliation, courier, peak
│  └─ tracking-plan.md               # §34.1 — version-controlled
└─ .github/workflows/
```

### 4.1 Storefront

Route groups mirror §9.3's URL contract exactly, so a URL change is a folder move and nothing else.

The scaffold did not take Next's optional `src/` directory, so every path below
sits one level shallower than this section originally showed.

```
apps/storefront/
├─ app/
│  ├─ (marketing)/                   # home, about, journal, contact, policies
│  ├─ (catalogue)/
│  │  ├─ [category]/                 # /candles              §9.3
│  │  ├─ [category]/[subcategory]/   # /candles/soy-candles
│  │  ├─ collections/[slug]/
│  │  ├─ gifts/[occasion]/
│  │  ├─ gifts/for/[recipient]/
│  │  └─ products/[slug]/            # PDP — §12.1 zone order
│  ├─ (studio)/personalise/[productSlug]/    # code-split, §29.2
│  ├─ (commerce)/cart/ · checkout/ · order/[id]/
│  ├─ (account)/account/orders · proofs · addresses · designs
│  ├─ proof/[token]/                 # signed, no-login approval — §14.5
│  ├─ api/                           # BFF only: revalidation, OG images, CSP report
│  ├─ sitemap.ts · robots.ts · opengraph-image.tsx
│  └─ layout.tsx
│
├─ features/                         # vertical slices — the unit of ownership
│  ├─ product/ · catalogue/ · cart/ · checkout/ · account/
│  ├─ studio/                        # machine/ components/ hooks/ a11y/
│  ├─ gift-finder/ · search/ · reviews/ · delivery-promise/
├─ components/                       # only cross-feature, presentational
├─ lib/                              # sdk client, seo, analytics, flags, fetchers
└─ styles/
```

**The rule that keeps this clean:** `features/*` may import from `components`, `lib` and packages. `features/a` may **never** import from `features/b` — shared code moves up. Enforced by an ESLint boundary rule, not by review.

### 4.2 Backend

```
apps/backend/src/
├─ modules/
│  ├─ personalisation/     # models, service, workflows, ports
│  ├─ proofing/
│  ├─ production/          # artefacts, digitising tasks, capacity, QC
│  ├─ delivery-promise/
│  ├─ compliance/          # invoicing, consent, retention, audit, DSAR
│  └─ notification/
│      each module: models/ · services/ · repositories/ · workflows/
│                   subscribers/ · ports/ · index.ts (public surface only)
├─ api/
│  ├─ store/               # public — rate-limited
│  ├─ admin/               # staff — authenticated + RBAC on every route
│  └─ hooks/               # provider webhooks — signature-verified, idempotent
├─ admin/                  # §21.5 UI extensions: proofing queue, dashboard, capacity
├─ jobs/                   # scheduled: retention purge, reconciliation, index sync
├─ subscribers/            # domain event handlers
└─ migrations/
```

**`index.ts` is the module's only public surface.** Cross-module imports reach a service through its port; nothing imports another module's repository or model. That is what makes A2's monolith extractable into A2-alternative's services later without touching a caller.

---

## 5. Database design

**One PostgreSQL database, one migration history, schema-per-module for boundary clarity.**

### 5.1 What the engine already owns — do not rebuild

§28 specifies entities the commerce engine provides. Rebuilding them is the most common way a headless build wastes a month.

| §28 entity | Provided by Medusa as | Our extension |
|---|---|---|
| `product`, `variant`, `product_option`, `option_value` | `product`, `product_variant`, `product_option`, `product_option_value` | `lead_time_days`, `hsn_code`, `personalisable` as metadata columns |
| `category`, `collection` | `product_category` (tree), `product_collection` | Automatic-collection rules in a custom table |
| `tag` | `product_tag` | Constrained to §21.2's four dimensions via a `dimension` column |
| `media` | `image` / file module | `alt_text` **required**, `shot_type`, `aspect_ratio` — §7.1's publish gate |
| `customer`, `address` | `customer`, `customer_address` | Consent fields move to `compliance.consent_record` (§30.3 needs an audit trail, not a boolean) |
| `cart`, `cart_item` | `cart`, `line_item` | `design_id` + `personalisation_price` on line-item metadata, resolved server-side |
| `order`, `order_item` | `order`, `order_line_item` | `lifecycle_state`, `hide_invoice`, `requested_delivery_date`, `gift_note` |
| `payment`, `shipment` | `payment`, `payment_collection`, `fulfillment` | — |
| `inventory_item` | `inventory_item`, `inventory_level`, `reservation_item` | — |
| `discount` | `promotion` | — |
| `bundle`, `bundle_component` | — | **Custom** (below) |
| `stock_ledger`, `audit_log` | — | **Custom, append-only** (below) |

### 5.2 Custom schema — personalisation

| Table | Key fields | Constraints and invariants |
|---|---|---|
| `personalisation_template` | product_id, base_image_id, print_width_mm, print_height_mm, required_dpi, colour_profile, bleed_mm, safe_margin_mm, artefact_type, status, **preview_{left,top,width,height}_pct, preview_rotation_deg** | `status ∈ draft \| sample_pending \| published \| retired`. **Cannot reach `published` without a row in `template_sample_verification`** (roadmap I6, §32). `artefact_type ∈ print_raster \| print_vector \| embroidery_stitch` (A3). The `preview_*` columns are **where the print sits on the base photograph** — §19's composite needs it and no arithmetic derives it from the millimetres, which describe a physical object rather than a picture of one. Percentages, so they survive the shot being re-exported (§7.3). All four or none, by `CHECK`: a partial placement puts the customer's name confidently in the wrong place |
| `personalisation_area` | template_id, name, type, x, y, width, height, rotation, max_characters, allowed_charset, allowed_fonts[], allowed_colours[], min_resolution_px, price_delta_minor | `type ∈ text \| image`. `price_delta_minor` is an **integer in paise** (§43.4). Emoji excluded at the charset level (§14.6) |
| `template_sample_verification` | template_id, verified_by, verified_at, photo_url, notes | The system representation of §32's "test that matters most" |
| `design` | customer_id (nullable), template_id, values (jsonb), preview_url, status, expires_at | `status ∈ draft \| attached \| ordered \| expired`. `expires_at` drives the 30-day purge (§30.3). Guest designs allowed — `customer_id` nullable by §14.2 |
| `design_asset` | design_id, original_key, **clean_key**, processed_key, print_master_key, width_px, height_px, dpi_at_print_size, scan_status, moderation_status, exif_stripped, **received_at, declared_mime_type, measured_at, retain_until, halt_\*, pipeline_\*** | `scan_status ∈ pending \| clean \| infected`; an asset may not attach to a cart until `clean`. Original is **never** overwritten (§43.5: "a remake never depends on a derived asset"). The added columns are §14.4's eight steps made resumable — one fact per step, because the pipeline resumes from the row across processes and deploys, and once that is true "in order" stops being guaranteed by the code's shape. `halt_*` (terminal, customer-facing, with a `CHECK` that a halt cannot exist without a remedy — §33.2) is deliberately separate from `pipeline_*` (transient, operator-facing): sharing one column is how a scanner outage tells a customer their photograph is dangerous |
| `font_asset` | family, weight, file_key, licence_type, licence_expires_at, permits_embedding, permits_embroidery | Roadmap G4 — commercial print/embroidery rights are a purchase, tracked as data |

### 5.3 Custom schema — proofing and production

| Table | Key fields | Constraints and invariants |
|---|---|---|
| `proof` | order_line_item_id, **design_snapshot (jsonb)**, render_key, status, round, generated_at, sent_at, responded_at, responded_by, staff_notes, change_request_text | `design_snapshot` is a **frozen copy, never a reference** — §28.2's stated reason: editing a template must never rewrite history. `round ≤ 3`, then escalation (§43.3) |
| `proof_token` | proof_id, token_hash, purpose, expires_at, consumed_at | Hash stored, never the token. Single-purpose, expiring (§43.4) |
| `production_artefact` | order_line_item_id, type, storage_key, format, dpi, colour_profile, generated_by, generated_at, version | A3's typed abstraction. `embroidery_stitch` rows are **uploaded by staff after digitising**, not generated |
| `digitising_task` | order_line_item_id, assigned_to, status, source_proof_id, output_artefact_id, due_at | The manual step §14.3 assumed away |
| `artefact_download` | artefact_id, actor_id, downloaded_at, ip | §27.3 requires print-file download to be audit-logged |
| `production_capacity` | date, capability, slots_total, slots_used | `capability ∈ pour \| embroidery \| print`. Unique on (date, capability). Read by delivery promise, decremented on transition to `in_production` (§21.4) |
| `qc_record` | order_line_item_id, checklist_version, passed, failed_checks[], actor_id | §36.3's checklist as data, so §34's remake rate has a cause attached |

### 5.4 Custom schema — commerce extensions

| Table | Purpose |
|---|---|
| `bundle` / `bundle_component` | §21.3 — bundle draws stock from component variants; availability is derived, never stored, so it is automatically correct during a festive rush |
| `stock_ledger` | §21.4 — **append-only**. `UPDATE`/`DELETE` revoked at role level, not merely avoided by convention |
| `collection_rule` | Automatic collections (§11.2): price bands, bestsellers, new arrivals, personalisable, bundles |
| `pincode_serviceability` | Courier coverage, transit days, COD availability — the delivery promise's first input |
| `cod_risk_rule` | §20.1 — value ceiling, pincode rules, blocklist. Cold-start is a value ceiling plus a manual list |
| `delivery_cutoff` | Daily dispatch cut-off and festive cut-off calendar (§36.1, §38.2) |
| `redirect` | §9.3 — slug immutability; 301s stored and admin-managed. Loop detection runs at **write** time: a loop that exists in this table has already broken a URL, and its author has left the screen |
| `waitlist_entry` | §28.4 — back-in-stock |
| `search_query_log` | §28.4 — "the cheapest merchandising insight available". Carries a **salted session hash and no `customer_id`**: on a personalisation store the search box receives people's names, frequently children's (§30.3). The hash exists only to tell one visitor searching forty times from forty visitors |
| `gift_finder_shortlist` | §13.2 — which briefs return a thin shortlist and which relaxations fire, so a catalogue gap has a name. **Not** what a shared link resolves against: the code is derived from the answers, so `/gift-finder/s/{code}` renders with no row and survives a purge |
| `content_document` | §3.4 — editorial content (journal, occasion pages, banners, the brand story) with a `published_version` that `consent_record.policy_version` cites. §9.2's five legal policies deliberately stay in the repository instead: the set is fixed, a test asserts which five, and those URLs are quoted in disputes |
| `review` / `review_invite` | §15.2 — the words, the rating, and the consumed single-use invite that makes "verified purchase" a fact rather than a badge. The invite's token is **hashed at rest** like `proof_token` (D6). §30.3 makes the photograph a second, separate permission from the text |
| `shipment` / `shipment_tracking_event` | §26.4, §36.1 — what Medusa's `fulfillment` has no concept of: the AWB, quoted versus billed freight, the billable weight we computed, and whether the booking **compromised the promised date** (§12.2). The whole courier feed is kept because it arrives out of order and repeats itself (§27.2), including the updates the monotonic rule declined |

### 5.5 Custom schema — compliance, integrity, messaging

| Table | Purpose and invariant |
|---|---|
| `audit_log` | §27.2 — actor, role, action, entity, before, after, ip. **Append-only at the database role level.** Written by system actors too |
| `idempotency_key` | Roadmap G6 — unique on (scope, key); stores the original response. Checkout, refunds, stock adjustments, provider webhooks |
| `outbox` | Roadmap I4 — a domain write and its outbound message commit in one transaction; a dispatcher drains it. This is how §27.2's "webhooks are idempotent and safe to replay" becomes true in both directions |
| `invoice_sequence` | Roadmap G7 — **gapless, per financial year**, allocated under a row lock. `count(*)+1` breaks under concurrency and a gap is a statutory problem |
| `invoice` | number, order_id, fy, hsn lines, place_of_supply, cgst/sgst/igst, pdf_key, credit_note_of | Place of supply derived from ship-to state |
| `consent_record` | §30.3 — **three independent consents** (transactional, marketing email, WhatsApp marketing), each with timestamp, source and policy version. **Append-only at the database level, and there is no `withdrawn_at`**: a withdrawal is a *new row*, which is the stronger reading of "consent is data, not a boolean" — a nullable column answers "are they opted in now" and cannot answer "were they opted in on the day we mailed them", which is the question that actually arrives. The subject is a **salted hash**, never an address; `notification_log` uses the same salt, so the two join without either holding one. All three consents are kept while **D15** has WhatsApp switched off — the column is free today and a migration later is not |
| `notification_log` | Channel, template, recipient hash, status, provider id, retries — plus the central frequency cap (§23.2). **A suppression is a row, not an absent one**: with email the sole automated channel (D15), a message policy refused is roadmap **R14**'s silent failure, and "why did the customer not get the proof reminder" has an answer only if the refusal was written down. This table is read on **every send** — the cap is a query over these rows rather than a counter kept elsewhere |
| `retention_job_run` | §30.3 — "enforced by an automated job, not by intention", with a dry-run mode so the first purge is observed before it deletes |

### 5.6 Cross-cutting data rules

- **Money is an integer in minor units (paise) with an explicit currency, everywhere** — including analytics payloads (§43.4). No floating point at any layer.
- **Soft delete** wherever an order may reference the row (§28); hard delete only through the retention job.
- **Every table** carries `created_at`, `updated_at`, and a UUID primary key.
- **Indexes that exist for a stated reason**: `order(lifecycle_state, placed_at)` for the proofing queue and dispatch views; `proof(status, sent_at)` for the ageing alert (§31.3); `design(status, expires_at)` for the purge; `stock_ledger(variant_id, created_at)` for reconciliation; partial index on `outbox(status='pending')`.
- **Migrations are forward-only, versioned, reviewed, and applied by the pipeline — never by hand, in any environment** (§31.2).

---

## 6. API structure

Conventions are §43.4, adopted without modification because they are correct and because changing them later means changing every client at once.

### 6.1 Conventions

| Rule | Detail |
|---|---|
| Versioning | All routes under `/api/v1/`. Additive fields are not breaking; shape changes are a new version |
| Error shape | One envelope everywhere: stable machine `code`, developer `message`, optional `field`, `request_id`. Codes are contract and never change meaning; messages are never rendered raw to a customer |
| Idempotency | **Mandatory** on anything that moves money or stock — checkout, payment webhooks, refunds, stock adjustments. Replay returns the original result |
| Pagination | Cursor-based. Offset breaks under concurrent writes |
| Rate limits | Returned in response headers so clients back off rather than retry blindly |
| Price | Any price, discount or surcharge in a request body is **ignored and recomputed** |
| Source of truth | The OpenAPI file is the source, not a description written afterwards. Types generated for both sides; CI fails on divergence |

### 6.2 Store API (public)

Extends §27.3's indicative list into a surface, with access class and cache policy.

| Endpoint | Purpose | Access | Cache |
|---|---|---|---|
| `GET /store/products/:slug` | PDP payload incl. variants, stock state, template summary | Public | ISR + revalidate on publish |
| `GET /store/collections/:slug` · `/categories/:slug` | Listing pages | Public | ISR |
| `GET /store/delivery-estimate` | **A date**, from pincode × stock × lead time × capacity × cut-off | Public | Redis, keyed pincode + lead-time class, short TTL (§27.4) |
| `POST /store/uploads/sign` | Short-lived signed upload URL | Public, rate-limited | Never |
| `POST /store/uploads/:id/complete` | The browser reports the PUT finished — **a hint, not evidence**; step 1 confirms with storage | Public, rate-limited | Never |
| `GET /store/uploads/:id/status` | Progress through §14.4's eight steps. Returns no storage key, no scanner signature and **no moderation status** — `flagged` is a note for staff (§30.4), not an accusation to show a customer | Public, rate-limited | `no-store` |
| `GET /store/personalisation/studio/:handle` | Everything the studio needs in one request: product, published template, photograph, placement, areas. **The template object the server re-validates against** (I3) | Public, rate-limited | Never — a stale constraint is one the customer designs against and the server then refuses |
| `POST /store/personalisation/validate` | Design vs template constraints | Public | Never |
| `POST /store/personalisation/preview` | Enqueue/refresh preview render | Public, rate-limited | Result cached by design hash |
| `POST /store/personalisation/designs` | Persist design; returns id for the cart | Public/customer | Never |
| `POST /store/carts/:id/line-items` | Add item incl. `design_id`; **server recomputes price** | Public | Never |
| `POST /store/checkout` | Create order, reserve stock, initiate payment | Public, **idempotency key required** | Never |
| `GET /store/search` | Proxied search with DB fallback (§27.2). Returns `served_by`, because a degraded answer has no facet counts and a page that cannot tell renders an empty rail as though the catalogue had none | Public | **Never** — a cached result set can show an untrue price or stock state (§27.4) |
| `GET /store/gift-finder` | §13.2's four questions. Served rather than hard-coded in the client: the options are §21.2 tag values, and a client copy drifts into a question that can only return nothing | Public | Long — they change only with a deploy |
| `POST /store/gift-finder` | Rule-based shortlist, or the next question if the brief is incomplete. The shareable code is **derived from the answers**, so `/gift-finder/s/{code}` needs no row and carries no identifier (§13.2) | Public | Never |
| `GET /store/content/:slug` | Published editorial content with **resolved** SEO metadata and the layer that won (gap G9). A draft is a `404`, not a `403` | Public | ISR |
| `GET /store/reviews` · `POST /store/reviews` | §15.2. The POST answers **`202`** — nothing auto-publishes, and a `201` with the review in the body invites a client to render it | Public, bot-protected | Never |
| `POST /store/consent` | §30.3's three consents, appended. A transactional withdrawal is refused: it would opt a customer out of the proof approval their order cannot complete without | Public | Never |
| `GET /store/proofs/:token` · `POST /store/proofs/:token/respond` | No-login approval or change request | Signed token | Never |
| `POST /store/waitlist` · `POST /store/newsletter` | Capture with explicit consent record | Public, bot-protected | Never |

### 6.3 Admin API (staff)

Authenticated, RBAC-checked **on every call — never by hiding a URL** (§27.3).

| Endpoint group | Purpose | Minimum role |
|---|---|---|
| `/admin/proofs` (list, filter, **batch**) | The proofing queue; batch review is Phase 1, because §38.3 says one-at-a-time does not survive Diwali | staff |
| `/admin/proofs/:id/approve` · `/correct` · `/reject` | Staff review with mandatory audit note | staff |
| `/admin/orders/:id/artefacts/:artefactId` | Download production file — **audit-logged** | production |
| `/admin/digitising-tasks` | Embroidery digitising queue (A3) | production |
| `/admin/orders/:id/transition` | The **only** writer of `lifecycle_state`; body carries event + reason code | role per transition |
| `/admin/capacity` | Daily slots per capability (§21.4) | manager |
| `/admin/templates/:id/verify-sample` | Records the physical sample; unlocks publish | manager |
| `/admin/inventory/adjust` | Ledger entry with reason; idempotency key required | manager |
| `/admin/invoices/:id/credit-note` | Refund-side compliance | owner |
| `/admin/reports/*` · `/admin/dashboard` | §34.3–§34.4 | manager |

### 6.4 Webhooks (inbound)

Signature-verified, deduplicated by provider event id, safe to replay (§27.2).

`POST /hooks/razorpay` · `POST /hooks/shiprocket` · `POST /hooks/whatsapp` · `POST /hooks/cms` (content revalidation) · `POST /hooks/moderation`

**Every inbound webhook writes to `idempotency_key` before it acts.** §27.2's own reasoning: payment providers retry, and a duplicate order confirmation is worse than a delayed one.

---

## 7. Authentication

Four distinct identities. Conflating any two of them is a security defect.

| Identity | Mechanism | Session | Notes |
|---|---|---|---|
| **Customer** | Email + password (Argon2id) or email OTP; guest checkout requires **no identity at all** (§18.2) | HttpOnly, Secure, SameSite=Lax cookie; short-lived access + rotating refresh | Breach-list check on set/reset; lockout with backoff; **password managers supported, paste never blocked** (§33.1) |
| **Staff / admin** | Email + password **plus mandatory TOTP 2FA** (§30.1), optional WebAuthn | Short-lived token, rotating refresh, immediate revocation on password change or role removal | Second gate: Cloudflare Access in front of `/admin` — network-layer defence so a credential leak alone is insufficient |
| **Customer, proof link** | **Signed, single-purpose, expiring token** — no login (§14.5) | Stateless; hash stored in `proof_token`, consumed on use | Never a guessable order id in a URL (§30.1). This is deliberate: requiring a login here would collapse proof approval rates and lengthen lead time |
| **Service / worker** | Short-lived credentials from the secret manager; no shared static keys | — | Workers hold no customer session |

**Rules that apply to all four:** no credential of any kind is readable by browser JavaScript (§43.4). Secrets live in Render environment groups, rotated on staff departure, never in the repository or client code (§27.2). Sessions are revoked immediately on role removal.

---

## 8. RBAC

§21.5 and §30.1 name four roles with least privilege. Permissions are **capability-based**, checked server-side on every request; the UI hides what a role cannot do as a courtesy, never as the control.

| Capability | Owner | Manager | Staff | Production |
|---|---|---|---|---|
| View orders | ✅ | ✅ | ✅ | ✅ (production-relevant only) |
| Transition order state | ✅ | ✅ | ✅ (pack/ship) | ✅ (production/QC only) |
| Review / approve / correct proofs | ✅ | ✅ | ✅ | ❌ |
| Download production artefact | ✅ | ✅ | ❌ | ✅ (audit-logged) |
| Upload digitised embroidery file | ✅ | ✅ | ❌ | ✅ |
| Edit product / variant | ✅ | ✅ | ❌ | ❌ |
| **Change price** | ✅ | ✅ | ❌ | ❌ |
| Adjust stock | ✅ | ✅ | ❌ | ✅ (production consumption only) |
| Publish template (sample-gated) | ✅ | ✅ | ❌ | ❌ |
| Create discount / coupon | ✅ | ✅ | ❌ | ❌ |
| **Issue refund** | ✅ | ⚠️ capped | ❌ | ❌ |
| Manage users and roles | ✅ | ❌ | ❌ | ❌ |
| Export customer data (DSAR) | ✅ | ❌ | ❌ | ❌ |
| View audit log | ✅ | ✅ (read) | ❌ | ❌ |

§21.5's worked example — "staff can pack orders but not change prices" — is the row above, made enforceable. Refunds are capped by amount for managers and fully audit-logged (§30.2). **Every capability check writes a denial to the audit log**, because repeated denials are a signal.

---

## 9. State management

Five kinds of state, deliberately separated. Most performance and correctness bugs in commerce front-ends come from storing one kind in the mechanism meant for another.

| Kind | Where it lives | Why |
|---|---|---|
| **Catalogue / content** | Server — RSC + ISR, revalidated by webhook | §25.1 requires product data in the initial HTML; §27.4 requires stock and price never baked into a long-lived page |
| **Cart** | **Server-authoritative** in the commerce engine; cart id in an HttpOnly cookie | §18.1's cross-device persistence; §27.2's server-owns-price. The client renders an optimistic view via `useOptimistic` and reconciles |
| **Filters, sort, pagination, gift-finder answers** | **URL search params** | Shareable, back-button correct, indexable per §9.3's canonical rules, and it costs zero JavaScript |
| **Studio configuration** | **XState machine** in the client + autosaved server draft | It is genuinely a machine: `idle → configuring → validating → uploading → scanning → previewing → priced → ready`, with async and failure edges. Deriving §33.2's live text summary from machine state means the screen-reader announcement cannot fall out of sync with the canvas |
| **Ephemeral UI** (drawer open, toast) | Tiny client store, no persistence | — |

**Deliberately absent: a global client state store.** No Redux, no app-wide Zustand. §29.2 budgets the product page at 190KB and the studio at 300KB of JavaScript; a global store plus its serialisation is the most common way those budgets are lost, and server-authoritative cart state makes it unnecessary.

**Server-side state:** `order.lifecycle_state` implements §43.3 exactly — stored, never derived; the only path into `in_production` for a personalised line is through `proof_approved`; enforced in the transition guard, not in policy or memory (§43.3 calls this "the single most valuable line of code in the system"). No administrative override skips a state; exceptions are transitions with reason codes so they appear in the data.

---

## 10. File storage

Four buckets with different security postures, because a customer's uploaded photograph of their child and a public product image are not the same class of object (§30.3).

| Bucket | Contents | Access | Lifecycle |
|---|---|---|---|
| `uploads-quarantine` | Raw customer uploads, pre-scan | Write via signed URL only; **no read by anyone** until clean | Deleted on promotion or 24h |
| `uploads-clean` | Scanned, EXIF-stripped originals | Private; signed short-lived reads for staff | Purged on the §30.3 schedule |
| `artefacts` | Print masters, PDFs, embroidery stitch files, proof renders | Private; **every read audit-logged** | Retained for the dispute/reorder window |
| `public-media` | Product photography, OG images | Public via CDN, content-hashed names | Long cache (§27.4) |

**The pipeline is §14.4's eight steps, in order, none skippable:** signed direct-to-storage upload (files never pass through the application server) → content-type verification by inspection, not extension → **ClamAV scan** → **EXIF strip, including GPS** → resolution check against required print DPI at physical size → **automated moderation pre-screen** (roadmap I5) → derivative generation (WebP/AVIF preview + colour-converted print master) → retention scheduling.

Photographic masters (§7.3) are archived **separately from the site** — a different account and bucket with deletion protection and versioning, because §7.3 is right that reshooting a discontinued product is impossible.

---

## 11. Payment integration

**Razorpay, hosted fields.** Card data never touches our origin, which keeps PCI DSS at SAQ-A and removes an entire category of risk (§30.2).

### 11.1 Prepaid flow
1. Client requests checkout with an **idempotency key**. Server recomputes every price, revalidates every personalisation constraint (§27.2), reserves stock atomically with a TTL, creates the order in `pending_payment`.
2. Razorpay order created server-side; the browser opens hosted checkout.
3. **Fulfilment is triggered by the verified server-side webhook or a server-to-server status check — never by a browser redirect** (§30.2). The redirect only navigates the user.
4. Webhook: signature verified, deduplicated by event id, written to `idempotency_key` before acting → `paid`. Confirmation email + WhatsApp dispatched via the outbox.
5. Branch per §43.3: any personalised line → `awaiting_proof`; otherwise → `ready_to_pack`.
6. Failure or timeout → `payment_failed`, reservation released, recovery link by email and WhatsApp — **and the cart and personalisation are never lost** (§18.2).

### 11.2 COD
COD is not a payment method here; it is an order property with rules (§18.2, §20.1) — value ceiling, pincode risk, **disabled for personalised items by default** (§6.6's microcopy already says so: "This one is made to order, so we ask for payment upfront"), optional partial advance. RTO outcomes feed `cod_risk_rule` so the list learns.

### 11.3 Refunds and reconciliation
Refunds are role-restricted, amount-capped, idempotent and fully audit-logged (§30.2). A **daily reconciliation job** compares provider settlements against `payment` and `invoice` records and raises a discrepancy alert. §31.3's payment-failure alert fires above 15% for any method over an hour.

**Money rule, restated because it is violated constantly:** integer minor units, explicit currency, never a float — including in analytics payloads (§43.4).

---

## 12. Email service

**Resend, with React Email templates version-controlled in the repository** — because an email template edited in a vendor UI is untested, unreviewed and unrevertable.

| Class | Examples | Consent |
|---|---|---|
| **Transactional** | Order confirmed, proof ready, proof reminder, shipped, delivered, invoice, refund, payment recovery | Not marketing. **Must never carry promotions** (§23.2) |
| **Operational** | Low stock, proof queue ageing, failed payment spike, reconciliation discrepancy | Internal |
| **Marketing** (Phase 2) | Welcome series, abandoned cart, abandoned personalisation, back-in-stock, festive | Explicit recorded opt-in, independently withdrawable (§30.3) |

**Deliverability from day one:** SPF, DKIM, DMARC, a dedicated sending subdomain, and warm-up before launch. **Every email must render usefully with images blocked** (§23.2) — an all-image email is invisible to a large share of recipients, and the proof-approval email is the one that must never fail to render.

---

## 13. Notification service

One module, several channels, one policy layer. Channels implement a common `NotificationChannel` port so a BSP change is a configuration change.

**This port is now load-bearing, not speculative.** D15 ships Phase 1 with a single automated channel, and the standing temptation in that situation is to inline the email send at each call site — which works perfectly until the second channel arrives and every flow has to be reopened. The rule the port exists to enforce: **channel is a row on the outbox, never a branch in a flow.** One channel is exactly when that is cheapest to hold and easiest to lose.

| Channel | Use | Constraint |
|---|---|---|
| **Email** | **Everything, and at launch the only automated channel (D15).** Proof approval, order and shipping updates, both §36.2 chases, payment recovery | Authenticated sending domain is a precondition, not a nicety — a spam-foldered proof ends in a C1 cancel-and-refund the customer never saw coming (risk R14) |
| ~~**WhatsApp** (Cloud API)~~ | ~~Proof approval, order/shipping updates, a small number of genuinely useful reminders~~ — **deferred, D15** | Kept in this table because the port is built for it: pre-approved templates only, 24-hour session-window rules apply, and §23.2's "a promotional WhatsApp broadcast is how a brand gets blocked" is why it was never going to carry marketing anyway |
| **In-app / account** | Proofs awaiting approval (§18.3) | The account is the primary approval surface |
| **Owner alerts** | §31.3's operational signals, to a phone somebody actually carries | Alerting, not display — §34.4: "nobody watches a dashboard at 11pm" |

**Three policies enforced centrally, not per flow:**
- **Frequency cap** across all flows — three triggers in a week send one message, not three (§23.2).
- **Consent check** at dispatch time against `consent_record`, per channel and per class.
- **Delivery tracking and retry** through the outbox, with `notification_log` as evidence; proof-send failure is an operational alert because it stalls an order.

---

## 14. Search

**Meilisearch**, with the database as the fallback (§27.2).

| Index | Contents | Facets |
|---|---|---|
| `products` | Name, description, scent notes, fragrance **family** (§6.4a's SEO correction — invented names have no search volume), tags across §21.2's four dimensions, price, availability, `personalisable`, ratings | Category, scent family, occasion, recipient, price band, colour, size, personalisable, in-stock |
| `collections` | Name, editorial copy | Type |
| `content` | Journal, occasion pages, FAQ | Type |

**Sync** (roadmap G8): domain events → outbox → indexer worker. Product publish, price change, stock transition to/from zero, and tag edits all enqueue. A nightly full reconcile catches drift. The index is **derived data** — rebuildable from Postgres in minutes, and therefore never backed up.

**Behaviour required by §13.1:** typo tolerance, a curated synonym dictionary ("soft toy" → teddy, "smell" → scent), zero-result recovery that shows closest matches plus bestsellers plus the gift finder, and popular searches in the empty state. Every query logs to `search_query_log` — §13.1 is right that zero-result queries are a product roadmap.

**Degradation:** if Meilisearch is unavailable, the search box falls back to a Postgres trigram query. Reduced quality, never an error page.

---

## 15. Caching

§27.4's strategy, with the implementing layer named for each row.

| Content | Layer | Policy | Invalidation |
|---|---|---|---|
| Product / category / collection pages | Next.js ISR + Vercel edge | Static with revalidation | Webhook on publish (§27.4) |
| Stock and price | Client fetch / RSC, uncached | Fresh or short revalidate | **Never baked into a long-lived static page** (§27.4) |
| Editorial and journal | ISR | Static | CMS webhook |
| Images and media | Cloudinary + CDN | Long TTL, content-hashed names | Immutable by name |
| Search results | Search service | Not edge-cached (§27.4) | — |
| **Cart, checkout, account** | — | **Never cached** | — |
| Delivery estimates | Redis | Keyed pincode + lead-time class, short TTL | On capacity or cut-off change |
| Session / rate-limit counters | Redis | TTL | — |
| Preview renders | R2 + CDN, keyed by design hash | Immutable | New hash = new object |

**The rule that prevents the classic failure:** anything that can make a customer see a price or a stock state that is not true is uncacheable at the edge. Everything else should be.

---

## 16. Security

§30.1's control table is adopted in full. What follows is how each is implemented, plus the additions.

| Control | Implementation |
|---|---|
| Transport | HTTPS everywhere, HSTS with preload; Secure, HttpOnly, SameSite cookies |
| Headers | **CSP enforced, not report-only, before launch** (§30.1) — nonce-based, no `unsafe-inline`; X-Content-Type-Options, Referrer-Policy, Permissions-Policy. The three-script budget (§29.3) is what makes a strict CSP practical |
| Injection | ORM/parameterised queries exclusively — **including in admin reports** (§30.1 names this because report code is where raw SQL sneaks in) |
| XSS | Output encoding by default; reviews, gift notes and personalisation text **never rendered as raw HTML** |
| CSRF | Anti-forgery tokens on state-changing posts; SameSite as the second layer |
| Rate limiting | Cloudflare at the edge + application limits on login, signup, reset, **coupon validation** (brute-forcing coupons is common and cheap to prevent), upload signing, preview generation, search |
| Bot protection | Turnstile on signup, contact, review submission and repeated failed payments — **never on the checkout path itself** (§30.1) |
| AuthN / AuthZ | §7 and §8 above. Server-side checks on every request; never a hidden link |
| File uploads | §10's pipeline; served from a separate storage domain, never the application origin; no execution |
| Signed links | Single-purpose, expiring, hashed at rest |
| Dependencies | Renovate + Trivy/Snyk in CI with a defined patch window; lockfiles committed; **no unmaintained package in the payment or upload path** |
| Secrets | Render environment groups; rotated on staff departure; CI secret-scanning blocks commits |
| Logging | Auth events, admin actions, price and stock changes, refunds, **print-file downloads**. Logs never contain card data, passwords or full addresses (§30.1) |
| Privacy | Three separate consents; customer photographs access-controlled and never used in marketing without separate explicit permission; automated retention purge; documented DSAR export/delete (§30.3) |
| Assurance | **Third-party penetration test before launch and annually**, focused on payment, upload and admin surfaces (§32) |
| Incident readiness | A written response plan naming who is called and who notifies customers, in what timeframe — **written before it is needed** (§30.3) |

---

## 17. Deployment

### 17.1 Environments (§31.1)

| Env | Purpose | Data | Credentials |
|---|---|---|---|
| Local | Development | Seeded synthetic. **Never a copy of production customer data** | Sandbox |
| Preview | One ephemeral deployment per PR, for owner review before merge (§31.2) | Synthetic | Sandbox |
| Staging | Full-fidelity rehearsal | Anonymised or synthetic | Sandbox |
| Production | Live | Real. Restricted, audit-logged, 2FA enforced | Live |

**Preview environments** (roadmap G12): per-PR previews are trivial for the Next.js storefront and were non-trivial for a container backend plus a database — the reason risk R9 flagged them as possibly unaffordable. [ADR 0003](docs/adr/0003-hosting-platform.md) removes that risk: **Neon database branching is exactly the mechanism §31.1 asked for**, a branch per PR being cheap and instant, paired with a Render preview service. The fallback downgrade to a shared preview backend is no longer needed, and **R9 can be closed**.

### 17.2 Topology

Storefront on Vercel (edge + Node functions). Backend and workers as separate **Render services in Singapore**. **Neon** PostgreSQL with PITR and per-PR branching. Render Key Value for Redis. **Cloudflare R2** buckets per §10, region-pinned. Cloudflare in front of everything. Declared in `render.yaml`, with Terraform for Neon and Cloudflare.

**The trade-off on A7, now ruled** ([ADR 0003](docs/adr/0003-hosting-platform.md)): the team is one operator, and §17.2's own test was explicit — *an architecture nobody can operate is not an architecture*. AWS Mumbai would have given the lowest latency and the cleanest DPDP residency story; Render/Neon gives roughly a week less setup, materially less to operate, and — unexpectedly — **solves the preview-environment problem that AWS left open** (§17.1, G12).

**What was given up, stated plainly so it is not rediscovered later:**
- **~40–60ms additional latency** to Indian customers, landing on server-rendered responses. Mitigated by the ISR and edge-cache strategy §15 already requires. **Measure p75 TTFB from India in RUM from week one** — if it eats §29.1's LCP budget, that is the signal to revisit.
- **Residency moves to Singapore.** DPDP permits transfer to non-restricted countries, but the "it never leaves India" story is gone and the privacy policy must state where data is processed. **Customer-uploaded photographs — frequently of children (§30.3) — are the sensitive class**, which is why R2 buckets are region-pinned deliberately rather than left to default placement.
- Less infrastructure-layer control than ECS. Accepted.

RPO < 1 hour still holds via Neon PITR, and §20.3's quarterly timed restore drill is unchanged — an untested backup is an assumption, on any platform.

### 17.3 Release process
- Trunk-based development, short-lived branches, **every change reviewed by a second person** (§31.2).
- Merge to `main` → automatic staging deployment. Production is a **deliberate one-click promotion of that exact build** — never a rebuild (§31.2).
- **Instant rollback to the previous build, tested at least once before launch** so it is known to work (§31.2).
- **Feature flags** (GrowthBook) so incomplete work ships dark and risky features switch off without a deployment — this is also how §10.1a's two homepage orders both ship (roadmap I9).
- **Migrations run by the pipeline, forward-only.** Expand-migrate-contract for anything destructive, so a rollback never meets a schema it cannot read.
- **Deployment freeze before each festive peak**, with a 3× load test beforehand (§31.4, §38.2).

---

## 18. Monitoring

§31.3's table, mapped to tools. Two of these signals are the ones that catch failures error rates miss, and they are the reason this section is not just "install Sentry".

| Signal | Tool | Alert |
|---|---|---|
| Uptime | Better Stack synthetics — home, PDP, checkout, multi-region | Two consecutive failures |
| Errors | Sentry, release-tagged, source-mapped | Any new error class in **checkout or the studio**; rate above baseline |
| **Checkout health** | Business-metric alert on orders/hour vs trailing average | **50% drop over two hours — this catches silent breakage that error rates miss** (§31.3) |
| Payment failures | Rate by method | Above 15% for any method over an hour |
| **Proof queue depth** | Custom metric | More than 20 waiting, or any proof older than 24 hours — the bottleneck unique to this business |
| Artefact generation | Job failure rate, queue latency | **Any failure** — a failed print file blocks an order |
| Core Web Vitals | Vercel Speed Insights (RUM), segmented by device class and connection | p75 LCP > 2.5s for 24h |
| Stock accuracy | Nightly ledger reconciliation | Any variant where the ledger sum diverges from on-hand |
| Webhook failures | Dead-letter queue depth | **Any message in the DLQ** |
| Search health | Zero-result rate, index freshness | Zero-result rate > 15% |
| Certificate / domain expiry | Automated | 30 days out |

**Alerts go to a phone somebody actually carries** (§31.3). Non-urgent signals go to a daily digest — an alert channel nobody trusts is worse than none.

---

## 19. Logging

**Structured JSON (pino) → CloudWatch → Better Stack.** Never unstructured strings; a log you cannot query during an outage is a diary.

| Aspect | Standard |
|---|---|
| Correlation | Every request carries `request_id`, propagated to jobs and outbound calls and returned in the error envelope (§43.4), so a customer's screenshot of an error maps to a trace |
| Levels | `error` (needs a human), `warn` (degraded but handled), `info` (state changes), `debug` (non-production) |
| **Business events** | Order state transitions, proof events, stock movements, price changes, refunds, artefact downloads — logged **and** written to `audit_log`. Logs are for diagnosis; the audit log is evidence |
| **Redaction** | Card data, passwords, tokens, **full addresses, phone numbers, email addresses, gift-note contents and personalisation text** are redacted at the serialiser, not at the call site (§30.1). Gift notes and personalisation text are on this list because they are the most personal free text on the site |
| Retention | Application logs 30 days hot / 12 months cold; audit log retained per policy and never purged by the log pipeline |
| **Analytics separation** | No email, phone, gift note or uploaded image is ever sent to a third-party analytics tool (§34.2) |

---

## 20. CI/CD

**GitHub Actions + Turborepo remote cache.** §43.6 is explicit that budgets and accessibility checks are enforced "from the first commit, because both are retrofits that cost multiples of what they cost to prevent."

### 20.1 Pull request pipeline — all required, all blocking

| Stage | Gate |
|---|---|
| Lint + format | ESLint incl. **module-boundary rules** and the no-raw-hex rule (§5.1) |
| Type check | TypeScript strict across all workspaces |
| **Contract check** | Implementation vs OpenAPI — **fails on divergence** (§43.4) |
| Unit tests | **High coverage required on money and stock logic** (§32) — pricing, discounts, tax, personalisation validation, delivery-date calculation, stock reservation |
| Integration tests | Every state-changing endpoint, DB transactions, webhook handling, queue jobs |
| Migration check | Applies cleanly forward on a scratch database; destructive changes flagged for review |
| **Accessibility** | axe on the purchase path (§33.3) |
| **Performance** | **Lighthouse CI against §29.2's budgets on home, category, product, studio, checkout. Regressions block the merge** (§29.4) |
| **Bundle size** | Per-route budgets; the diff is reported in the PR (§29.4) |
| Security | Dependency vulnerability scan, secret scan |
| Visual regression | Storybook + Chromatic on the component library (§32) |
| Preview deploy | Shareable link **so the owner reviews the actual page rather than a description of it** (§31.2) |

### 20.2 Main and release
Merge to `main` → build once → deploy to staging → E2E suite on staging (browse → personalise → cart → checkout → sandbox payment → confirmation → **proof approval**) → **manual one-click promotion of that same artefact** to production → smoke tests → automatic rollback on smoke failure.

### 20.3 Scheduled
Nightly: full E2E on production with a test account, ledger reconciliation, index reconcile, backup verification. Weekly: dependency updates via Renovate, Lighthouse trend report. **Quarterly: a timed restore to a scratch environment** — §31.4 is right that an untested backup is an assumption, not a backup.

### 20.4 Definition of done (§43.5, adopted verbatim)
Merged behind review · unit and integration tests written · accessibility checks passing · performance budgets unbroken · analytics events emitted per §34.1 · admin-facing behaviour documented · **and for anything touching personalisation, a physical sample produced from the template** (§32).

---

## 21. How the non-functional requirements are enforced

Because a budget that is not enforced by a pipeline is an aspiration (§29's own framing).

| Requirement | Enforcement | Fails where |
|---|---|---|
| LCP < 2.5s, INP < 200ms, CLS < 0.1 (§29.1) | Lighthouse CI per PR + RUM in production | PR merge / alert |
| Page-weight budgets (§29.2) | `size-limit` per route | Build |
| Motion ≤ 15KB, none on LCP (§5.3a) | Bundle budget on the motion chunk + a manual design QA item | Build |
| WCAG 2.2 AA on the purchase path (§33) | axe in CI; manual keyboard walkthrough **every release**; NVDA/VoiceOver before launch and quarterly | PR merge / release checklist |
| No raw hex (§5.1) | ESLint rule | Lint |
| Server owns price (§27.2) | Architecture + a dedicated adversarial test suite that submits forged prices | Test |
| Proof gate before production (§43.3) | Transition guard + tests, written in **Sprint 0, before any screen that changes order status** | Test |
| Print correctness (§32) | `template.status` cannot reach `published` without a recorded physical sample | Data constraint |
| RPO < 1h, RTO < 4h (§31.4) | Neon PITR + quarterly timed restore drill | Drill |

---

## 22. Approval status

Decisions are recorded in [`docs/adr/`](docs/adr/). An ADR is settled; re-opening one
requires a superseding ADR, not an edit to this document.

**Ruled — 2026-07-28**

| Ref | Decision | ADR |
|---|---|---|
| **A1** | Medusa v2, self-hosted, Razorpay hosted fields | [0001](docs/adr/0001-commerce-engine.md) |
| **A6** | Proof non-response → cancel and refund (§43.3) | [0002](docs/adr/0002-proof-non-response.md) |
| **A7** | Render + Neon, Singapore — one operator | [0003](docs/adr/0003-hosting-platform.md) |
| — | No fixed launch date; A1 is therefore safe | [0004](docs/adr/0004-launch-window.md) |

**Still open — work proceeds on the stated recommendation, and each becomes an ADR when confirmed:**

1. **A2, A3, A4, A5** — modular monolith; typed production artefacts with manual embroidery digitising; single operational state machine; admin extended in place.
2. **ORM deviation** — MikroORM throughout rather than §26.4's "Prisma or equivalent", to keep one migration history over one database.
3. **C2–C6** — the contradictions inside the planning document, listed in [`docs/adr/README.md`](docs/adr/README.md).

**A3 is the one with a deadline.** The embroidery artefact model is rated *high
likelihood* on the risk register (R2), and discovering it late forces a schema
change plus a proofing-queue redesign after the admin screens are built. It must
be settled before Sprint 4.

**Two consequences of the rulings that change this document's own plans:**
- [ADR 0002](docs/adr/0002-proof-non-response.md) pulls the compliance module's **credit-note mechanism into Phase 1** — cancel-and-refund needs a refund path on that edge, so §12's Phase 2 placement no longer holds.
- [ADR 0003](docs/adr/0003-hosting-platform.md) **closes risk R9** (§17.1).

Sprint 0 is in progress. The ERD, the OpenAPI skeleton and the order state
machine with its transition guards are built, and the design tokens now live in
`packages/design-tokens` (OQ6 closed). Next: the app scaffolds under `apps/`,
and the E1 component library that consumes `@tmm/design-tokens`.
