# E12 — the evidence layer, and the reconciliation nobody could run

**Status: ◐ CODE LANDED, GOAL NOT DEMONSTRATED.** The ledger reconciliation that three separate
procedures named as a pass condition now exists as a command with 24 tests behind it, and the four
§32.1 items that only a person can perform now have somewhere to be recorded. **No drill has been
run, no load test has been executed, nobody has tabbed through a page, and every evidence cell is
still empty.** That is the correct state and it is the point of the file: this work removed the
reasons the evidence could not be gathered, and gathered none of it.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E12 — *"Backups + **tested restore**; rollback tested;
runbooks written (§31.4)"*, *"Load test at 3× expected peak (§31.4)"*, *"WCAG 2.2 AA on the purchase
path: automated axe, manual keyboard walkthrough, NVDA/VoiceOver pass (§33.3)"*, and *"**§32.1
pre-launch checklist in full**"*.
**Sprint:** S6, and enforced from E0.8.
**Related:** OQ18 — the ruling that makes the identity in §2 what it is.

---

## 1. What was actually missing

Not a procedure. Four of them were written, and they are good: [the restore
runbook](../runbooks/database-restore.md), [the k6 scenario](../../load-tests/README.md), [the manual
accessibility passes](accessibility-pass.md), and [the eight-row checklist](launch-checklist.md).

What was missing was **the one artefact all of them delegated to, and none of them contained.**

Three procedures name a "ledger reconciliation" as a pass condition:

| Where | What it is there |
|---|---|
| [`database-restore.md`](../runbooks/database-restore.md) §3.3 item 3 | A **go/no-go on a destructive restore.** If it fails, §3.4's cut-over must not proceed |
| The same runbook, §4 | *"Ledger reconciliation clean"* — the exit condition for declaring an incident over |
| [`load-tests/README.md`](../../load-tests/README.md) | *"the most important line in this table"* — a run that corrupts stock has failed whatever the latency was |

The third pointed at the first. **The first pointed at a paragraph of English.** So the chain
terminated in prose, and not one of the three could be executed by the person holding the stopwatch.

The second thing missing was smaller and equally load-bearing: **every procedure ended by telling
somebody to write a result down, and none of them said where.** `accessibility-pass.md`: *"Record
the date, the build, and who did it. An undated pass is not evidence."* `database-restore.md` §5:
*"Record: time to first queryable, time to verified, total elapsed, and measured data loss."* The
answer was somebody's notebook, which is the same as nowhere.

---

## 2. The prose was also wrong, and this is the finding that matters

`database-restore.md` §3.3 asked:

> *"**Ledger reconciliation**: does the sum of `stock_ledger` per variant match on-hand?"*

Read literally — ledger sum against `stocked_quantity` — **that is incorrect**, and it fails on a
perfectly healthy database the moment one customer has something in a cart.

**OQ18 is why.** Ruled 2026-07-29: a reservation is ledgered *immediately*, as `sale`, with
`reservation_release` as its compensating positive, because stock genuinely leaves the sellable pool
the moment it is reserved (§27.2). Confirmed in
[`workflows/reserve-stock.ts`](../../apps/backend/src/workflows/reserve-stock.ts), which writes that row
rather than merely intending to. So the ledger tracks **available**, not physical:

```
SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
```

Walked once, because getting it backwards is the whole risk:

| Event | ledger sum | stocked | reserved | available |
|---|---:|---:|---:|---:|
| `opening_balance` | 10 | 10 | 0 | 10 |
| reserve 1 | 9 | 10 | 1 | 9 |
| release it | 10 | 10 | 0 | 10 |
| reserve, then ship | 9 | 9 | 0 | 9 |

The ledger column tracks the last column at every step and the third at none of them.

**Both error directions are expensive, in opposite ways.** A false fail wastes a restore attempt and
teaches people to re-run the check until it passes — which is how a real divergence later gets waved
through. A false pass cuts over to a corrupt database, or certifies a load run that silently
corrupted stock. A person executing the old wording by hand would have compared the wrong two
numbers under time pressure, in an incident, having never done it before.

---

## 3. Where it lives now

**The decisions are separate from the plumbing**, and that split is the reason any of this is
testable before Postgres exists.

| File | § | Holds |
|---|---|---|
| [`lib/stock-reconciliation.ts`](../../apps/backend/src/lib/stock-reconciliation.ts) | §21.4, §27.2, §31.3 | The four checks. Pure — no container, no I/O, no clock |
| [`scripts/reconcile-stock.ts`](../../apps/backend/src/scripts/reconcile-stock.ts) | §32.1 item 7 | Resolves the container, flattens Medusa's query shape, formats, exits non-zero |
| [`lib/__tests__/stock-reconciliation.unit.spec.ts`](../../apps/backend/src/lib/__tests__/stock-reconciliation.unit.spec.ts) | — | 24 tests |

A gate whose logic can only be exercised by provisioning a database is a gate that gets tested for
the first time on the day it is trusted. This is the same split as `@tmm/operations` holding §36.1's
classification while the admin routes hold the requests.

### The four checks, and why two of them only warn

| Check | Severity | Why |
|---|---|---|
| `ledger-identity` | **fail** | §3.3 item 3. The reason the module exists |
| `oversold` | **fail** | `held > stocked` means units have been promised that do not physically exist — the exact failure §21.4 reserves stock to prevent. Asserted inside the reservation transaction; re-checked here from outside it |
| `claim-agreement` | warn | `stock_reservation` and the engine's `reserved_quantity` are two records of one fact, and §31.3 alerts on divergence — but a reservation created microseconds ago can legitimately be in one and not the other. **A drill that fails on a race is a drill people learn to re-run until it passes**, and that habit is worse than the gap it hides |
| `orphaned-ledger` | warn | `models/stock-ledger.ts` requires a ledger row to survive its variant being soft-deleted, *"or the history of a discontinued product disappears with it"*. Expected on a mature catalogue — and surfaced anyway, because immediately after a restore it is also what a restore from the wrong point in time looks like |

### Three decisions worth knowing

**It does not write.** Not a correction, not a compensating row, not a log entry. `stock_ledger` is
append-only by trigger (I10), and a reconciliation that repairs what it finds destroys the evidence
of the divergence it was built to surface. It reports; a human decides what to append.

**It does not reach across a module boundary in SQL.** §4.2 forbids reading another module's tables
directly, and Medusa v2's variant↔inventory link table is a *generated* name this codebase has no
business hard-coding — it would break silently on an engine upgrade. Inventory is read through the
query graph, the way `api/admin/dashboard/route.ts` already reads it.

**It reads the ledger whole rather than paged.** This will need a windowed sum eventually. A paged
reconciliation reading a moving table in chunks can straddle a concurrent write and report a
divergence that does not exist, and §31.3's rule is that a report nobody trusts is a report nobody
reads. That false positive is worse than the memory, and "eventually" is a festive season away.

---

## 4. The evidence layer

[`docs/evidence/`](../evidence/README.md) — append-only logs, each with an **operator** and a separate
**verifier**, per the checklist's own rule that nothing is signed off by whoever did the work.

| File | Feeds | Cadence |
|---|---|---|
| [`restore-drill.md`](../evidence/restore-drill.md) | §32.1 item 7 · RPO/RTO · rollback · alert proofs | Quarterly, and before launch |
| [`load-run.md`](../evidence/load-run.md) | E12's load gate · §31.4 | Before each major season |
| [`wcag-pass-log.md`](../evidence/wcag-pass-log.md) | §33.3's two manual thirds · motion | Keyboard per release; readers before launch |

**A failed drill is still evidence and still gets recorded.** `database-restore.md` §5 already says
it — *"a miss is a finding, not a failure of the drill"* — and the log states it, because a log with
only green rows in it is a log somebody has been curating.

**Every table in all three is empty.** That is the honest state of §32.1 as of 2026-08-15.

---

## 5. Two stale blockers, corrected rather than rewritten

Both were true when written and had stopped being true. Recorded as corrections because *"this was
blocked and now is not"* is the useful statement and a silently edited document is not.

**The load scenario listed two blockers; it has one.** *"Cart and checkout — E7, Sprints 3–4"*
landed on 2026-08-08. It moved from *"blocked because two things do not exist"* to *"blocked because
one thing is not provisioned"* — and only the second is fixed by the environment work.

**The keyboard pass is no longer wholly unrunnable.** `accessibility-pass.md` recorded it as *"Not
yet run — no release"*. `next build` passes (repaired 2026-08-08, 37 routes) and the homepage and PDP
render without a database, the PDP via `TMM_PDP_FIXTURE=1`.

**That partial scope contains 2.4.11 — the criterion the document itself names as the single most
likely 2.2 failure on this site**, because *focus not obscured* requires a sticky header and a sticky
add-to-cart bar present, and the PDP has both today.
[`add-to-cart.tsx`](../../apps/storefront/features/product/zones/add-to-cart.tsx) already mitigates it:
the bar is `aria-hidden` with its button out of the tab order. **A mitigation is a claim until
somebody tabs through it**, and that is exactly what axe cannot see. No database, no vendor, no
environment — a laptop and twenty minutes.

The log records **scope** per row for this reason. A partial pass recorded as a pass silently marks
the studio green, and §33.2 calls the studio the hardest surface on the site (**R10**).

---

## 6. What is deliberately not done

**The evidence itself.** Three of §32.1's four engineering-side items are a human timing a restore,
running k6, and operating a page by keyboard. No code fills those cells, which is why the checklist
is a document with empty cells rather than a task that can be closed.

**No CI job runs `reconcile:stock`.** It needs a seeded database with real positions; wiring it to a
runner that has neither would produce a permanently green check that proves nothing — the failure
mode §31.3 warns about.

**The three broken citations and the typecheck error in §8 were not fixed.** They belong to
concurrent in-flight work and editing those files would collide.

---

## 7. What must be executed before this is ✅

1. **Run `reconcile:stock` against a real database**, the same afternoon the 23 migrations are
   applied. It has never been executed — see §8. One minute, and it is the gate two other items
   depend on.
2. **Confirm `--json` survives `medusa exec`.** The flag is read from `process.argv`; the argument
   forwarding through `npm run … -- --json` is assumed and unverified.
3. **Run the partial keyboard pass** on home and PDP, and record it with its scope named. Runnable
   today.
4. **Run the motion check** — 30 seconds, OS setting on, reload. Runnable today.
5. **Provision a Neon project and a scratch environment**, then run the restore drill and record
   time-to-queryable, time-to-verified, total elapsed and measured data loss.
6. **Run the `MULTIPLIER=1` local k6 smoke** the day a database exists. Record it as a *partial* run:
   it answers the connection-pool question and nothing about stock or idempotency.
7. **Provision staging**, then the full 3× run with `before.json` / `after.json` either side.
8. **Book the penetration test.** Vendor lead time plus a remediation window; unchanged by this work
   and still the longest external chain on the engineering side.

---

## 8. What was verified — and what is red for other reasons

```bash
npm run test:unit --workspace @tmm/backend     # 155 pass, 7 suites  (was 131, 6)
npm run check:env                              # pass
```

Both of the above are green now. Two more were green **when this work finished** and are red at the
time of writing for reasons belonging to concurrent work — stated as measured rather than as a
current claim, and itemised immediately below:

```bash
npx tsc --noEmit -p apps/backend/tsconfig.json                          # was 0 errors; now 1
node --experimental-strip-types --test scripts/check-references.test.ts # was 13/13; now 3 broken
```

The suite went from 131 to 155: **24 new tests**, weighted toward cases where a wrong implementation
still looks right — an open cart, a soft-deleted variant, a stocked variant with no ledger history.
The `an open reservation` case is the one that pins §2's identity.

**One test failed on its first run and the test was wrong, not the code** — a fixture asserting a
`claim-agreement` warning where `reserved` and `held` in fact agreed. Recorded because a suite whose
first run is green is a suite that has not yet been believed.

### Unrelated failures, named

At the time of writing, two repository-level gates are **red, and neither is from this work**. Both
were green earlier in the same session.

| Gate | State | Whose |
|---|---|---|
| `check-references` | 3 broken citations — `docs/archive/e3-storefront-pages.md:74`, `:340`, `docs/archive/e9-e11-discovery-content-messaging.md:92` | Concurrent work. Migrations were re-sequenced (`Migration20260808120000` → `120100`, plus `110000`, `120200`, `130100`) and `modules/content/models/redirect.ts` was deleted; the records still cite the pre-rename paths |
| `tsc -p apps/backend` | 1 error, `api/store/listing/route.ts:302` — a `RemoteQueryFilters<"product">` mismatch on `categories` | Same. This file was not opened by this work |

Both look like deliberate migration re-sequencing whose documentation has not caught up yet, rather
than breakage. **Every citation added by this work resolves, and every file it authored typechecks.**
Named here rather than omitted, because an unexplained red gate sitting beside a claim of success is
how a team stops believing the suite.

---

## 9. Open questions this work did not close

- **OQ18 is settled and this work depends on it.** If the owner ever reverses it — a distinct
  `reservation_created` reason — §2's identity changes and both the module and its suite change with
  it. The cost of reopening rises with every order.
- **No new numbered question was raised**, which is worth stating rather than assuming.
- **The identity is unproven against a live database.** It follows from the schema, the model
  comments and `reserve-stock.ts`, and it has never met real rows. Item 1 of §7 is what closes that,
  and it may find something.

---

## 10. Files

```
NEW
apps/backend/src/lib/stock-reconciliation.ts
apps/backend/src/lib/__tests__/stock-reconciliation.unit.spec.ts
apps/backend/src/scripts/reconcile-stock.ts
docs/evidence/README.md
docs/evidence/restore-drill.md
docs/evidence/load-run.md
docs/evidence/wcag-pass-log.md
docs/archive/e12-evidence-layer.md

CHANGED
apps/backend/package.json                 reconcile:stock, with its `//` note
docs/runbooks/database-restore.md         §3.3 item 3 is a command; the identity corrected; §5 records to the log
docs/archive/accessibility-pass.md                status table; partial scope; results go to the log
docs/archive/launch-checklist.md                  item 7 and two engineering-gate rows point at their records
load-tests/README.md                      the pass condition is a command; blocker 1 struck through
```
