# Runbook — database restore

**§31.4 targets: RPO < 1 hour, RTO < 4 hours.** Both are commitments to design for, and neither is
a measured fact until the drill in §32.1 item 7 has been run and timed.

---

## 1. Am I in the right runbook?

Use this when data is **wrong or gone**, not when the site is merely unreachable:

- Rows deleted or overwritten by a bad migration, a bad script, or a mistaken admin action.
- `stock_ledger` or `audit_log` inconsistent with the tables they describe.
- Corruption reported by the database itself.

If the site is down but the data is intact, you want [site-down.md](site-down.md). If a release
caused it and the data has not yet diverged, [bad-deployment.md](bad-deployment.md) is faster and
reversible — **try that first.** A restore is the most destructive option in this directory and it
is not the first response to anything.

---

## 2. What is happening to customers right now?

Decide this before touching anything, because it changes the order of the next two hours.

| Situation | Do this first |
|---|---|
| Orders are still being placed against the damaged data | **Stop the bleeding.** Every minute of new writes is a minute you must reconcile by hand afterwards. Put the store into maintenance and accept the lost sales. |
| Damage is contained to past data; new orders are unaffected | Do not take the site down. Restore to a scratch environment and repair forward. |
| Payments succeeded but orders are missing | Customers have paid for nothing. This is the worst case on this page — communicate before you repair. |

**The third row is why the outbox and `audit_log` exist.** Money moved through Razorpay, whose
records are unaffected by anything happening in our database, so the payment side is recoverable
evidence even in the worst case.

---

## 3. Procedure

### 3.1 Establish the target time — before anything else

You need one number: **the last instant the data was known good.** Everything after it will be lost.

Get it from `audit_log`, not from memory. It is append-only and enforced by database trigger, so it
is the one table that cannot have been quietly rewritten by whatever caused this. Find the first
harmful entry and take the second before it.

Write the timestamp down, with its timezone, somewhere outside the database.

### 3.2 Restore to a scratch environment — never over the top

⚠️ **Do not restore onto production.** Restore into a new Neon branch or a scratch project. Two
reasons, and the second is the one people learn the hard way:

1. If the target time is wrong, you get another attempt.
2. Restoring over the top destroys the evidence of what actually happened, and the post-incident
   question is always "what did we lose".

Neon point-in-time recovery ([ADR 0003](../adr/0003-hosting-platform.md)) branches from the
timestamp. Note the wall-clock time when the branch becomes queryable — **this is the number the
drill is measuring**, and it is the dominant term in RTO.

### 3.3 Verify the restore before you trust it

In the restored copy, in this order:

1. **Row counts** on `order`, `payment`, `design`, `stock_ledger` against what you expect at the
   target time.
2. **The invariants that are enforced as `CHECK` constraints** on `stock_ledger` — if the restore is
   internally inconsistent, this is where it shows.
3. **Ledger reconciliation** — §31.3 lists divergence as an alerting condition; here it is a
   go/no-go.

   ```sh
   DATABASE_URL=<the restored branch> npm run reconcile:stock --workspace @tmm/backend
   ```

   Read-only, and exits non-zero on divergence.
   [`reconcile-stock.ts`](../../apps/backend/src/scripts/reconcile-stock.ts) asserts the identity:

   ```
   SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
   ```

   ⚠️ **Not against `stocked_quantity` alone**, which is what an earlier wording of this step
   implied. OQ18 ledgers a reservation immediately as `sale`, so the ledger tracks **available**,
   not physical — and comparing it to the physical count fails on a healthy database the moment one
   cart is mid-checkout. The distinction is worth the two lines: a false fail wastes a restore
   attempt, and a false pass cuts over to a corrupt database.
4. **The most recent orders present.** Open three by hand. A restore that is technically valid and
   an hour earlier than intended looks perfect until someone reads an order date.

**If any of the four fail, do not proceed.** Choose a different target time and restore again. You
still have production, damaged but intact.

### 3.4 Cut over

⚠️ Destructive from here.

1. Store into maintenance, if it is not already.
2. Stop the workers. An outbox dispatcher running against a database that is about to be replaced
   will re-send messages for orders that are about to change (§27.2's dedupe helps and is not a
   guarantee across a restore).
3. Repoint the application at the restored database.
4. Bring workers back up **before** taking the store out of maintenance, so the outbox drains under
   no new load.
5. Store out of maintenance.

### 3.5 Reconcile what the restore could not know

Everything between the target time and now is gone from the database and **not** gone from the
world. Work through, in this order:

- **Payments.** Razorpay's records are authoritative and unaffected. Any payment there without a
  matching `payment` row is a customer who paid for an order the system has forgotten. §26's daily
  reconciliation job is the automated version of this; run it manually now.
- **Shipments.** AWBs issued by Shiprocket in the gap exist on parcels that are physically moving.
- **Proofs.** A customer who approved a proof in the gap will not see their approval and will be
  asked again. Reach them before the automated chase does — see
  [ADR 0002](../adr/0002-proof-non-response.md).
- **Stock.** Ledger entries in the gap are lost; physical stock is not. Recount.

---

## 4. How do I know it is over?

All of:

- Ledger reconciliation clean.
- Every Razorpay payment in the gap has a matching order, or a named person is contacting that
  customer.
- Dead-letter queue depth zero (§31.3).
- Checkout health back to trailing average — §31.3's 50%-drop alert is the one that catches a site
  that is technically up and commercially broken.
- The measured RTO and RPO written into the incident record, **whether or not they met target.**

---

## 5. The drill, for §32.1 item 7

Quarterly, and before launch. §31.4: *"a restore to a scratch environment is performed and timed at
least quarterly. An untested backup is an assumption, not a backup."*

1. Pick a target time roughly 24 hours old.
2. Run 3.1 → 3.3 exactly as written, against a scratch environment. **Do not run 3.4.**
3. Record: time to first queryable, time to verified, total elapsed, and measured data loss between
   the target time and the newest row present. **Write them into
   [`docs/evidence/restore-drill.md`](../evidence/restore-drill.md)** — the log exists so this is
   not somebody's notebook, and it takes an operator and a separate verifier.
4. Compare against RPO < 1h / RTO < 4h. A miss is a finding, not a failure of the drill — the drill
   worked, **and the miss gets recorded**. A log with only green rows is a log somebody has been
   curating.

**What this drill does not prove:** that a restore works under the conditions of a real incident —
at 2am, by whoever is available rather than whoever wrote this, with customers waiting and the
maintenance-page decision already made. It proves the mechanism and the timings. Everything else on
the list above is still judgement, which is why §32.1 requires the drill *and* a named response
plan.
