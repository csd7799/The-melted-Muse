# Load run record

**Feeds E12's load-test gate (§31.4).** Scenario and its derivation:
[`load-tests/README.md`](../../load-tests/README.md).

> *"Before each major season, run a load test at three times expected peak, freeze non-essential
> deployments, and confirm the on-call arrangement. Diwali is not the time to discover a scaling
> limit."* — §31.4

Target: **~30 requests/minute, 25–30 concurrent VUs**, derived in the scenario README from §39.2's
3,000-sessions trigger rather than from a round number somebody liked.

---

## The log

*(Append a row per run. Never edit a past one.)*

| Date | Operator | Verifier | Env | Multiplier | `http_req_failed` | p95 product | p95 checkout | **Stock invariant** | Pass? | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — | — | **Not run.** Blocked on a staging environment. |

Thresholds, from the scenario README (derived from §29.1, not invented):

| Threshold | Value |
|---|---|
| `http_req_failed` | < 1% |
| `http_req_duration` p95, product page | < 800ms |
| `http_req_duration` p95, checkout | < 1200ms |
| **Stock invariant** | **exact** |

---

## The stock invariant is the row that matters

The README calls it *"the most important line in this table"*:

> **"A performance test that corrupts stock has failed, whatever the latency was."**

It is not a k6 threshold and cannot be — it is checked afterwards, against the database. Until
2026-08-15 the README pointed at `database-restore.md` §3.3 for the query, and §3.3 described it in
prose. **It is now a command:**

```sh
# Immediately BEFORE the run — capture the opening position.
npm run reconcile:stock --workspace @tmm/backend -- --json > before.json

k6 run --env BASE_URL=https://staging.themeltedmuse.in load-tests/purchase-path.js

# Immediately AFTER. Non-zero exit == the run corrupted stock == the run failed.
npm run reconcile:stock --workspace @tmm/backend -- --json > after.json
```

Take **both** snapshots, not just the after. A divergence that was already present before the run is
a pre-existing bug the load test did not cause, and a single after-snapshot cannot tell the two
apart — which would either blame the load test for someone else's defect or, worse, wave through a
real corruption because "it was probably already like that".

Attach both JSON files to the row above. The script's `--json` output carries the full per-variant
position, so the diff is readable by a second person, which is the whole standard in
[`README.md`](README.md).

⚠️ **Never run k6 against production.** Not for the load, which is trivial, but because the scenario
places orders — real stock reserved, real payment attempts, and rows in `audit_log` somebody has to
explain later.

---

## What this scenario is actually looking for

Not a big number. A store doing 3,000 monthly sessions does not need to survive thousands of
requests per second, and a load test tuned to an impressive figure tests the CDN rather than the
application. The four failures that appear at *any* concurrency and only under it:

- **Database connection exhaustion** — the most common cause of a total outage at modest load.
- **Stock reservation under contention** — three carts asking "is there one left?" against the same
  unit. Unit-tested in [`packages/catalogue/`](../../packages/catalogue/); this is whether it holds
  against real concurrent transactions.
- **The Delivery Promise under load** — the most computation on the hot path. A promise that is
  correct and takes 900ms has failed §29.1.
- **Idempotency under retry** — load produces timeouts, timeouts produce retries, and retries are
  where duplicate orders come from.

---

## Blocker status — **changed 2026-08-15**

The scenario README's *"Status: written, never run"* listed two blockers. **One has cleared and the
README has been corrected**; recorded here rather than silently edited, because *"this was blocked
and now is not"* is the useful statement.

| Listed blocker | Now |
|---|---|
| **Cart and checkout — E7, Sprints 3–4.** Two of §32's three named surfaces | ✅ **Landed 2026-08-08.** E7 built the cart, the single-page checkout, COD rules, the idempotent webhook and the GST invoice. The surfaces the scenario exercises now exist as code |
| **A staging environment** with a database, workers and a payment sandbox | ❌ **Unchanged.** Still the blocker, and now the *only* one |

**The scenario still cannot run**, and the distinction matters: it went from *"blocked because two
things do not exist"* to *"blocked because one thing is not provisioned"*. Only the second is fixed
by the environment work — which is the same afternoon that unblocks
[`restore-drill.md`](restore-drill.md) and most of the per-epic execution lists.

**The `MULTIPLIER=1` local smoke is worth running the day a database exists**, before staging is
ready. It answers the connection-pool question and answers nothing about stock or idempotency —
which are the two that matter — so record it as a partial run with the scope stated, never as a pass.
