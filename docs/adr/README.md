# Architecture Decision Records

One file per decision that is expensive to reverse. A decision recorded here
is settled; re-opening one requires a new ADR that supersedes it, not an edit.

Format: context → decision → consequences → what would reverse it.

| ADR | Decision | Status | Ruled |
|---|---|---|---|
| [0001](0001-commerce-engine.md) | Commerce engine — Medusa v2, self-hosted | Accepted | 2026-07-28 |
| [0002](0002-proof-non-response.md) | Proof non-response — cancel and refund | Accepted | 2026-07-28 |
| [0003](0003-hosting-platform.md) | Hosting — Render + Neon, Singapore | Accepted | 2026-07-28 |
| [0004](0004-launch-window.md) | Launch window — no fixed date | Accepted | 2026-07-28 |
| [0005](0005-supabase-evaluated.md) | Supabase as backend platform — **deferred, with a measurement trigger** | Accepted | 2026-08-08 |

## Relationship to `DECISIONS.md`

[`DECISIONS.md`](../architecture/DECISIONS.md) at the repository root is the **register** — the
one-page index of everything ruled, with reversal cost and a *locked after* sprint
for each. The ADRs here carry the **detail** for decisions that needed more than a
table row: full context, consequences, and what would reverse them.

The register wins on *what* was ruled. An ADR wins on *why*, and on the
consequences that follow from it.

**Already ruled in the register, no separate ADR needed** — D2 (modular monolith),
D3 (typed production artefacts), D4 (single operational state machine), D5
(engine-native admin extended in place), D6 (auth topology), D7 (first approved
install), and C1–C6. See [`DECISIONS.md`](../architecture/DECISIONS.md) §1–§2.

## Still open

| Ref | Recommendation being assumed | Cost if overturned later |
|---|---|---|
| — | MikroORM throughout, not §26.4's "Prisma or equivalent" | Two migration histories over one database |
| §42.1 | The eighteen owner *commercial* decisions | See [`DECISIONS.md`](../architecture/DECISIONS.md) §5 — #4, #5, #6 and #13 bind first |
| OQ1–n | Operational inputs still needed | See [`docs/archive/OPEN_QUESTIONS.md`](../archive/OPEN_QUESTIONS.md) |
