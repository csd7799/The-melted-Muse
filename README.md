# The Melted Muse

Personalised gifting storefront — candles, teddy bears, printed goods.

**Current phase: Sprint 0** (roadmap Phase 0). Decisions are ruled; the foundations §43.6 requires
before Sprint 1 are being built.

---

## Read these in this order

| Document | What it is |
|---|---|
| [`docs/Website_Planning_Document_v6.pdf`](docs/) | **The source of truth.** Strategy, specification, and the technical blueprint in §26–§35 and §43 |
| [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) | Phases → epics → tasks → sprints, plus the gaps and contradictions found in the source |
| [`TECHNICAL_ARCHITECTURE.md`](TECHNICAL_ARCHITECTURE.md) | Stack, topology, data model, API structure, hosting |
| [`DECISIONS.md`](DECISIONS.md) | **Rulings.** D1–D6 and C1–C6, each with its reversal cost and the sprint after which it is locked |
| [`docs/OPEN_QUESTIONS.md`](docs/OPEN_QUESTIONS.md) | Questions found by *building*, each with the conservative default the code took |
| [`docs/erd.md`](docs/erd.md) | The data model as an ERD (E0.4) |
| [`docs/sequence-diagrams.md`](docs/sequence-diagrams.md) | Checkout, upload, proofing, production, shipment (E0.14) |
| [`docs/e0-10-sandbox-order.md`](docs/e0-10-sandbox-order.md) | The end-to-end sandbox order, its transcript, and why the §43.6 gate is still open (E0.10) |
| [`docs/secrets.md`](docs/secrets.md) | Every secret the system needs, where it lives per environment, and the 2FA position (E0.11) |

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
apps/
  backend/               Medusa v2 (D1) + our modules (D2)                      ✅ Sprint 1
  storefront/            Next.js App Router — the §12.1 PDP is live             ✅ Sprint 1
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

**607 tests**, no services, no build step.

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
| E0.8 CI enforcing gates | ◐ domain tests, no-raw-hex, strict types, environment documentation and §29.2's JavaScript budgets run today; Lighthouse, axe, Chromatic and Playwright each need an install and wait on approval |
| E0.14 Sequence diagrams | ✅ [`docs/sequence-diagrams.md`](docs/sequence-diagrams.md) |
| E0.11 RBAC roles defined (§30.1) | ◐ [`packages/rbac/`](packages/rbac/) — §8's capability matrix in code and cross-checked against the lifecycle machine; [`docs/secrets.md`](docs/secrets.md) inventories every secret and the two `.env.example` files are gated. Provisioning the secret manager and enforcing 2FA remain owner work |
| E0.2, E0.9, E0.10, E0.12, E0.13 | ⬜ Accounts, environments, secrets, WhatsApp templates — owner and infrastructure work |

**E0.12 (draft WhatsApp templates and submit for BSP approval) is the one Sprint 0 task with a
calendar dependency outside the team.** Approval takes days to weeks and the proof loop depends on
it — it should start this week regardless of where the code is (roadmap G10, risk R4).
