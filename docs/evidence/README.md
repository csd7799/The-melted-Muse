# Evidence

**Every procedure in this repository ends by telling you to write something down. This is where it
goes.**

[`launch-checklist.md`](../archive/launch-checklist.md) has eight rows with an empty **Evidence** cell.
[`accessibility-pass.md`](../archive/accessibility-pass.md) ends its keyboard procedure with *"Record the
date, the build, and who did it. An undated pass is not evidence."*
[`runbooks/database-restore.md`](../runbooks/database-restore.md) §5 says *"Record: time to first
queryable, time to verified, total elapsed, and measured data loss."*
[`load-tests/README.md`](../../load-tests/README.md) has a pass condition it calls the most important
line in its table.

None of them said where. So the answer was "somebody's notebook", which is the same as nowhere —
and §32.1's whole failure mode is a launch where everything was checked by whoever was most
confident it already worked.

---

## The rule, restated from the launch checklist

An item moves to ✅ when the evidence **names something a second person could go and look at** — a
PR number, an order number, a dated file, a screenshot in the shared drive.

> **"Tested" is not evidence. "Order TMM-1043, refunded 2026-11-04, Razorpay ref pay_xxxx" is.**

And: **nothing here is signed off by the person who did the work alone.** Every record carries an
**operator** who performed it and a **verifier** who confirmed it, and they are different people.

---

## What is in here

| File | Feeds | Cadence |
|---|---|---|
| [`restore-drill.md`](restore-drill.md) | §32.1 item 7 · RPO/RTO in §31.4 | Quarterly, and before launch |
| [`load-run.md`](load-run.md) | E12's load-test gate · §31.4 | Before each major season |
| [`wcag-pass-log.md`](wcag-pass-log.md) | §33.3's two manual thirds · E12's a11y gate | Keyboard every release; screen reader before launch, then quarterly |

Each is an **append-only log**: a new run is a new row, never an edit to the last one. Same reason
`stock_ledger` is append-only — a drill that was corrected after the fact cannot be distinguished
from one that went well, and the point of the record is the history.

**A failed drill is still evidence and still gets recorded.** `database-restore.md` §5 says it
plainly: *"A miss is a finding, not a failure of the drill — the drill worked."* A log with only
green rows in it is a log somebody has been curating.

---

## What has been recorded so far

**Nothing.** Every table below this line in every file is empty, and that is the honest state of
§32.1 as of 2026-08-15.

Three of the four items cannot be run yet, and they are blocked on different things — worth
separating, because only one of them is waiting on the environment work:

| | Blocked on |
|---|---|
| Restore drill | A provisioned Neon project and a scratch environment. Neither exists. |
| Load run | A staging environment with a database and a payment sandbox. Its two other blockers **cleared on 2026-08-08** when E7 landed — see [`load-run.md`](load-run.md). |
| Screen-reader pass | The purchase path rendering against real data — the studio and checkout need a backend. |
| **Keyboard pass** | **Nothing, partially.** `next build` passes and the homepage and PDP render without a database. See [`wcag-pass-log.md`](wcag-pass-log.md) — a partial pass is worth running now, and the log records scope so a partial one cannot be mistaken for a full one. |

---

*Referenced by [`launch-checklist.md`](../archive/launch-checklist.md). Update a record in the same PR as
the run, never afterwards.*
