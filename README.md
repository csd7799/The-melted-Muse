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
  contracts/             openapi.yaml + the §43.4 divergence checks             ✅ built
  design-tokens/         §5 in code, with the §5.5 contrast fixes               ✅ built
apps/                storefront · backend · workers                             ⬜ Sprint 1
docs/                planning document, ERD, sequence diagrams, open questions
.github/workflows/   CI — domain tests and the §5.1 no-raw-hex gate run today
```

## Running what exists

Node 22.6+ strips TypeScript natively, so the domain packages need **no install and no build**:

```bash
node --test --experimental-strip-types packages/*/src/*.test.ts
```

136 tests, no install, no build step.

The domain packages still have **zero runtime dependencies**, and that property is not negotiable.
Two dev-only packages are installed — `typescript` and `@types/node` — because Node strips types but
never checks them, so `tsconfig.base.json`'s strictness was unenforced until the first install. See
**D7** in [`DECISIONS.md`](DECISIONS.md); every dependency remains an explicit, approved decision.

```bash
npm run typecheck    # tsc --build across every package
```

## Sprint 0 progress (roadmap §6, E0)

| Task | Status |
|---|---|
| E0.1 Sign off D1–D6, C1–C6 in writing | ✅ [`DECISIONS.md`](DECISIONS.md) |
| E0.3 Monorepo scaffold | ◐ workspaces, tsconfig, gitignore, CI — app scaffolds pending |
| E0.4 ERD incl. `audit_log`, `stock_ledger`, `idempotency_key`, `outbox` | ✅ [`docs/erd.md`](docs/erd.md) |
| E0.5 OpenAPI 3.1 skeleton — checkout + personalisation | ✅ [`packages/contracts/openapi.yaml`](packages/contracts/openapi.yaml) |
| E0.6 Order state machine + guards + tests | ✅ [`packages/order-lifecycle/`](packages/order-lifecycle/) |
| E0.7 Design tokens in code | ✅ [`packages/design-tokens/`](packages/design-tokens/) — moved from `lib/tokens/`, closing OQ6 |
| E0.8 CI enforcing gates | ◐ domain tests, no-raw-hex and strict types run today; Lighthouse, axe and bundle gates arrive with the storefront |
| E0.14 Sequence diagrams | ✅ [`docs/sequence-diagrams.md`](docs/sequence-diagrams.md) |
| E0.2, E0.9–E0.13 | ⬜ Accounts, environments, secrets, WhatsApp templates — owner and infrastructure work |

**E0.12 (draft WhatsApp templates and submit for BSP approval) is the one Sprint 0 task with a
calendar dependency outside the team.** Approval takes days to weeks and the proof loop depends on
it — it should start this week regardless of where the code is (roadmap G10, risk R4).
