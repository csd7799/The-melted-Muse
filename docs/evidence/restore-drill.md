# Restore drill record

**Feeds §32.1 item 7.** Procedure: [`runbooks/database-restore.md`](../runbooks/database-restore.md)
§5. Targets: **RPO < 1 hour, RTO < 4 hours** (§31.4).

> *"An untested backup is an assumption, not a backup."* — §31.4

[ADR 0003](../adr/0003-hosting-platform.md) commits to Neon point-in-time recovery for RPO < 1h.
Until a row appears below, **that commitment is an unverified property of a vendor's marketing
page.** The drill is what converts it into a measured number, and the number is allowed to be
disappointing — that is why it is measured before launch rather than during an incident.

---

## The log

*(Append a row per drill. Never edit a past one.)*

| Date | Operator | Verifier | Target time chosen | Time to first queryable | Time to verified | **Total (RTO)** | **Data loss (RPO)** | Recon | Met target? | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — | — | **No drill has been run.** Blocked on a provisioned Neon project and a scratch environment. |

**Recon** is the [`reconcile:stock`](../../apps/backend/src/scripts/reconcile-stock.ts) result against
the *restored copy* — `clean`, or the divergence count. This is `database-restore.md` §3.3 item 3,
and it is a **go/no-go**: a failure there means §3.4's destructive cut-over must not proceed.

---

## Running it — the short form

Full procedure is §5 of the runbook. This is the checklist version, so nothing is done from memory.

```sh
# 1. Establish the target time from audit_log, NOT from memory. §3.1.
#    audit_log is append-only by trigger, so it is the one table that cannot
#    have been quietly rewritten by whatever caused the incident.
#    Write the timestamp down WITH ITS TIMEZONE, outside the database.

# 2. Branch to a scratch environment. Never over the top. §3.2.
#    Start the clock. Note wall-clock when the branch becomes queryable —
#    this is the dominant term in RTO.

# 3. Verify before trusting. §3.3, in order. All four must pass.
#    3a. Row counts on order, payment, design, stock_ledger
#    3b. The stock_ledger CHECK constraints
#    3c. Ledger reconciliation  ← this one is now a command:
DATABASE_URL=<the restored branch> \
  npm run reconcile:stock --workspace @tmm/backend -- --json > drill-$(date +%F).json
#    3d. Open three recent orders by hand and read their dates

# 4. STOP. Do not run §3.4. This is a drill.
```

⚠️ **Point `DATABASE_URL` at the restored branch, and check it twice.** The reconciliation script is
read-only, so a misdirected run cannot damage production — but it can produce a *clean* result from
the wrong database, which is a false pass on a go/no-go, and that is the expensive direction.

### On the reconciliation identity

`database-restore.md` §3.3 asks *"does the sum of `stock_ledger` per variant match on-hand?"* — and
read literally, comparing the ledger sum against `stocked_quantity`, that is **wrong**. It would fail
on a healthy database with a single cart mid-checkout.

OQ18 ledgers a reservation immediately as `sale`, so the ledger tracks **available**, not physical:

```
SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
```

The script asserts that identity. It is recorded here as well as in the script because a person
running the drill by hand from the runbook's prose would compare the wrong two numbers, and both
error directions are expensive: a false fail wastes a restore attempt, a false pass cuts over to a
corrupt database.

---

## What the drill does not prove

Quoted from the runbook, because it is the honest limit of this record:

> *"That a restore works under the conditions of a real incident — at 2am, by whoever is available
> rather than whoever wrote this, with customers waiting and the maintenance-page decision already
> made. It proves the mechanism and the timings."*

The rest is judgement, which is why §32.1 requires the drill **and** a named response plan.

---

## Rollback — §32.1 item 7's other half

The same row also requires rollback tested and alerts proven. They are logged here because they
share a row on the checklist, not because they share a procedure.

| Date | Operator | Verifier | What was deployed | Detected by | Time to revert | Notes |
|---|---|---|---|---|---|---|
| — | — | — | — | — | — | **Not run.** Procedure: [`bad-deployment.md`](../runbooks/bad-deployment.md). |

**Alerts** (§31.3) must be proven by triggering each one and confirming it **reaches a phone** — not
a dashboard, not an inbox nobody reads. §31.4's wording is "a phone somebody actually carries" and
it is the strictest phrase in the checklist.

| Alert | Date proven | Received on | By whom | Screenshot |
|---|---|---|---|---|
| Checkout health −50% | — | — | — | — |
| Dead-letter queue depth > 0 | — | — | — | — |
| Ledger divergence | — | — | — | — |
| Site down | — | — | — | — |
