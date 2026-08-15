# Runbook — a bad deployment

**Roll back first, diagnose second.** This is the only runbook here with a fixed rule at the top,
because it is the one where the temptation to debug is strongest and most expensive. Every minute
spent understanding a broken release is a minute customers spend on it.

---

## 1. Am I in the right runbook?

A release went out and something broke. The signal is usually one of:

- Sentry showing a **new error class** in checkout or the studio (§31.3 alerts on exactly this).
- §31.3's checkout-health alert: orders/hour down 50% against the trailing average.
- Someone reporting a page that worked this morning.

**The tell is correlation with a deploy time.** If nothing shipped, this is the wrong runbook — try
[site-down.md](site-down.md).

---

## 2. What is happening to customers right now?

| Symptom | Severity |
|---|---|
| Checkout or payment broken | **Highest.** Roll back now. Do not read further first. |
| Studio or personalisation broken | High — this is the differentiated path, and a customer who cannot personalise usually leaves rather than buying the plain version. |
| Catalogue or content broken | Roll back, but you have minutes rather than seconds. |
| Admin broken, storefront fine | Lower. Customers unaffected; the owner is blocked. Fix forward is acceptable. |

---

## 3. Procedure

### 3.1 Roll back

1. Identify the last known-good release. Sentry tags releases; the deploy history has the same list.
2. Redeploy it. On Render this is a promote of the previous image, not a rebuild — a rebuild is
   minutes you do not have and risks producing a different artefact from the one that was good.
3. Confirm the storefront is serving the old version before doing anything else.

### 3.2 The question that decides everything next: did it touch the schema?

**If the bad release included a migration, stop and think before rolling back.**

Application code rolls back cleanly. A migration does not. Rolling application code onto a migrated
schema gives you old code against new columns, which fails in ways that are worse and less obvious
than the original bug — including writing data the old code misinterprets.

- **Additive migration** (new nullable column, new table, new index): the old code ignores it.
  Roll back the application, leave the schema. This is why additive-only is the rule.
- **Destructive migration** (dropped or renamed column, changed type, backfill that overwrote):
  do **not** roll back the application. Fix forward, or go to
  [database-restore.md](database-restore.md).

### 3.3 Contain what already happened

The rollback stops new damage. It does not undo:

- **Outbox messages already dispatched.** Emails and WhatsApp messages sent by the bad release are
  in customers' hands. Check `notification_log`.
- **Orders placed during the window.** Check them individually — a bad release that mispriced or
  mis-stated a delivery date has produced orders that are wrong but paid for.
- **Ledger entries written by bad logic.** `stock_ledger` is append-only by trigger, so the fix is a
  compensating entry, never an edit.

### 3.4 Then diagnose

With customers safe. Revert the merge on `master` rather than leaving it deployed-but-not-merged —
a fix on top of a broken commit that is still on the branch is how the same bug ships twice.

---

## 4. How do I know it is over?

- Storefront serving the known-good release.
- Sentry's new error class no longer occurring.
- Checkout health back to trailing average — recovery of the *business* metric, not just the error
  rate. §31.3 pairs them for this reason.
- Every order placed during the window individually reviewed.
- The revert merged, and a test that would have caught it written **before** the fix is re-attempted.

---

## 5. The drill, for §32.1 item 7

"Rollback tested" is a checklist item, and testing it means doing it: deploy a deliberately broken
build to staging and roll it back, timing the whole thing.

Record: time from alert to rollback initiated, time to serving good, and whether the runbook's
step 3.2 was answerable from the deploy record alone.

**What this drill does not prove:** the destructive-migration branch, which is the expensive one.
Exercising it means deploying a migration that drops a column and recovering from it — worth doing
once on staging, precisely because it is the path nobody will have practised when it happens.
