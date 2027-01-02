# Load tests — 3× expected peak

§31.4: *"before each major season, run a load test at three times expected peak, freeze
non-essential deployments, and confirm the on-call arrangement. Diwali is not the time to discover a
scaling limit."*

§32's layer table scopes it: **product pages, cart, and checkout.**

---

## The number, and why it is written down rather than assumed

"3× expected peak" is meaningless without a peak. Deriving one from what the planning document
actually commits to, rather than from a round figure someone liked:

| Input | Value | Source |
|---|---|---|
| Phase 2 trigger | ~3,000 monthly sessions | §39.2 — the threshold Phase 1 is aiming at |
| Festive concentration | 4× the average day | Indian gifting is Diwali-, Rakhi- and Valentine's-shaped, not flat |
| Within-day concentration | 25% of a day's sessions in the busiest hour | Evening browsing after work |
| **Expected festive peak** | **~100 sessions in the peak hour** | 3,000 ÷ 30 × 4 × 0.25 |
| Pages per session | 6 | Home → category → 2 products → cart → checkout |
| **Expected peak** | **~10 requests/minute sustained** | 100 × 6 ÷ 60 |
| **Test target (3×)** | **~30 requests/minute, 25–30 concurrent virtual users** | §31.4 |

**This is small, and saying so is the point.** A store doing 3,000 monthly sessions does not need to
survive thousands of requests per second, and a load test tuned to an impressive number tests the
CDN rather than the application. What this scenario is actually looking for is the failure that
appears at *any* concurrency and only under it:

- **Database connection exhaustion.** The most common cause of a total outage at modest load, and
  the one [`site-down.md`](../docs/runbooks/site-down.md) §3.3 names first.
- **Stock reservation under contention.** Three carts asking "is there one left?" against the same
  unit. The aggregation rule in [`packages/catalogue/`](../packages/catalogue/) is unit-tested; this
  is whether it holds against real concurrent transactions.
- **The Delivery Promise under load.** It composes capacity and cut-offs, so it is the most
  computation on the hot path, and a promise that is correct but takes 900ms has failed §29.1.
- **Idempotency under retry.** Load produces timeouts, timeouts produce retries, and retries are
  where duplicate orders come from.

**Revise these numbers with real traffic.** They are an estimate built on a target, and after the
first festive season they should be replaced with what actually happened. An estimate that survives
contact with data and is never updated is worse than one labelled as an estimate — which is what
this table is.

---

## Running it

k6, because it is a single binary with no npm dependency — which keeps the repository's zero-install
property intact ([DECISIONS.md](../docs/architecture/DECISIONS.md)) for a tool only ever run by hand or in a scheduled
job.

```sh
# Staging. Never production — see below.
k6 run --env BASE_URL=https://staging.themeltedmuse.in load-tests/purchase-path.js

# A quick local smoke at 1× rather than 3×
k6 run --env BASE_URL=http://localhost:3000 --env MULTIPLIER=1 load-tests/purchase-path.js
```

⚠️ **Never run this against production.** Not because of the load, which is trivial, but because the
scenario places orders. Against production that is real stock reserved, real payment attempts, and
real rows in `audit_log` that someone has to explain later.

---

## What passing means

Thresholds are in the script and are derived from §29.1, not invented:

| Threshold | Value | Why |
|---|---|---|
| `http_req_failed` | < 1% | An error rate under load is the thing being measured |
| `http_req_duration` p95, product page | < 800ms | Server time must leave room inside §29.1's 2.5s LCP for render, images and fonts |
| `http_req_duration` p95, checkout | < 1200ms | Allowed more; it does real work |
| Stock invariant | exact | Ledger sum matches on-hand after the run. **A performance test that corrupts stock has failed, whatever the latency was.** |

That last row is not a k6 threshold and cannot be — it is checked afterwards, against the database,
and it is the most important line in this table. **It is a command:**

```sh
npm run reconcile:stock --workspace @tmm/backend -- --json > before.json
k6 run --env BASE_URL=https://staging.themeltedmuse.in load-tests/purchase-path.js
npm run reconcile:stock --workspace @tmm/backend -- --json > after.json   # non-zero exit == failed
```

Take **both** snapshots. A divergence already present before the run is a pre-existing bug the load
test did not cause, and a single after-snapshot cannot tell the two apart — so it would either blame
k6 for someone else's defect or wave through a real corruption as "probably already like that".

Record both against a row in [`docs/evidence/load-run.md`](../docs/evidence/load-run.md).

---

## Status: written, never run

**⛔ This scenario cannot be executed today**, and as of 2026-08-15 it is blocked on **one** thing
rather than two. Corrected rather than rewritten, because *"this was blocked and now is not"* is the
useful statement:

1. ~~**Cart and checkout** — E7, Sprints 3–4. Two of §32's three named surfaces.~~ ✅ **Landed
   2026-08-08.** The cart, the single-page checkout, COD rules, the idempotent webhook and the GST
   invoice all exist as code. The surfaces this scenario exercises are written.
2. **A staging environment** with a database, workers and a payment sandbox. **Unchanged, and now
   the only blocker.**

The distinction matters for sequencing: this moved from *"blocked because two things do not exist"*
to *"blocked because one thing is not provisioned"*, and only the second is fixed by the environment
work — the same afternoon that unblocks the restore drill and most of the per-epic execution lists.

What it can do today is the product-page half, against a local build. That is worth running for the
connection-pool question and worth nothing for the stock and idempotency questions, which are the
ones that matter.

The script is written now, at Sprint 1, for the same reason the runbooks are: a load test authored
during festive week, against a system already under strain, is an experiment rather than a gate.
Tracked as §32.1's engineering-side gate — see [`launch-checklist.md`](../docs/archive/launch-checklist.md).
