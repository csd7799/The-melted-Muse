# Open questions raised by implementation

Questions the source document does not answer, discovered by building rather than by reading.
Each one is **already handled in code** by a conservative default so that nothing is blocked — this
file records what that default is, what it costs to change, and when the answer is needed.

This is deliberately separate from [`DECISIONS.md`](../DECISIONS.md), which records questions that are
**settled**. An item moves from here to there when the owner rules on it.

| Status key | |
|---|---|
| 🟡 **Defaulted** | Code proceeds on a stated assumption; changing it later is cheap |
| 🟠 **Defaulted, costly to change** | Proceeding, but the reversal touches schema or a live policy |
| 🔴 **Blocked** | Nothing sensible can be defaulted; work stops until answered |

---

## OQ1 — How does an order leave `remake`? 🟡

**Where it bit:** `packages/order-lifecycle/src/transitions.ts`

§43.3 routes a QC failure to `remake` ("Never returns to the customer. Cost and cause recorded — this
is the remake rate in §0.5") and then never says how the order leaves that state. Taken literally,
`remake` is a dead end: a QC failure would make the order unshippable forever.

**Default in code:** one added edge, `remake --remake_production_started--> in_production`, marked
`beyondSpec` in the table and covered by a test.

**The alternative worth considering:** a distinct `remake_in_production` state instead of returning to
`in_production`. It costs one state and one edge, and it buys a cleaner §0.5 remake-rate metric —
with the current model, "how many units did we produce twice?" has to be answered from the audit log
rather than from the state. If §0.5's remake rate is a number the owner wants on the founder
dashboard (§34.4), take the extra state.

**Needed by:** Sprint 4 (E5, production module). **Cost to change then:** one state, one edge, one
migration — small.

---

## OQ2 — Can a **non-personalised** order be cancelled once it is in production? 🟠

**Where it bit:** `packages/order-lifecycle/src/transitions.ts` (`REFUSAL_RULES`)

§43.3 gives two cancellation rows:

- *Any state before `in_production`* → `cancelled`, full refund
- *`in_production` or later, **on a personalised item*** → refused, because personalised goods cannot
  be resold (§30.4)

It is silent on a **non-personalised** order at or after `in_production` — which is a real case: a
plain candle that has been poured but not yet packed.

**Default in code:** refused, with its own code (`cancellation_window_closed`) so it is
distinguishable in the data from the §30.4 refusal, and so the count of customers who wanted this is
measurable before the policy is written.

**Why refusing is the conservative default:** it never gives money away that the policy might not
intend. The opposite default — allowing it — is the one that cannot be quietly reversed once
customers have experienced it.

**This is a policy decision, not a technical one.** The realistic options: (a) refuse, as now;
(b) allow cancellation up to `packed` with restocking; (c) allow up to `shipped` and treat it as a
return. Each is one row in the table.

**Needed by:** launch — it must be stated in the published cancellation policy (§9.2), not decided by
whatever the code happens to do. **Cost to change then:** one table row plus a policy-page edit.

---

## OQ3 — What exactly is "the chase cut-off"? 🟡

**Where it bit:** `packages/order-lifecycle/src/context.ts` (`REQUIRED_CHASE_ATTEMPTS`)

§43.3 says: *"No response by the chase cut-off … Chased at 24 and 72 hours, then refunded."* It names
two chase times but never names the hour at which the cut-off itself falls. §14.5 separately used 72h
for its (now overruled — see `DECISIONS.md` C1) auto-approve.

**Default in code:** the machine refuses to cancel until **both** chases are recorded. The cut-off
hour lives in scheduler configuration, not in the domain, with a proposed default of **96h from
`proof_sent`** — 24 hours after the second chase, so the last message has a day to be read.

**Why it is not hard-coded here:** it is a business timing that will change with the festive calendar
(§38.3 — a 96h wait in Diwali week can miss the delivery date entirely). Configuration, not domain
logic.

**Needed by:** Sprint 5 (E5.8) and the published policy. **Cost to change:** a config value.

---

## OQ4 — Does a proof round reset the response clock? 🟡

**Where it bit:** the same guard as OQ3.

When a customer requests a change and a second proof is sent, the SLA clock plainly restarts. What
§43.3 does not say is whether the **chase counter** restarts with it. If it does not, a customer who
engaged twice and then went quiet gets fewer chases than one who was silent from the start — which
is backwards.

**Default in code:** `chaseAttemptsMade` is per-proof and is expected to be reset by the caller when
a new proof is sent. The machine reads it; it does not own it. This is written down here because it
is exactly the kind of assumption that is true in Sprint 5 and quietly false in Sprint 9.

**Needed by:** Sprint 5 (E5.8). **Cost to change:** one line in the proofing module.

---

## OQ5 — Which roles may record an approval *on the customer's behalf*? 🟡

**Where it bit:** `packages/order-lifecycle/src/transitions.ts` (`allowedActors`)

Approvals arrive by WhatsApp and by phone, not only through the signed link. Someone has to be able
to record "she approved it on the call" — and §43.3 makes that record *"the evidence in any later
dispute"*, so who may create it matters.

**Default in code:** `customer`, `owner` and `manager` may record a proof approval; `staff` may not.
Every such transition carries an actor and an optional reason code into `audit_log`, so a
staff-recorded approval is always distinguishable from a customer-clicked one.

**Recommendation if this is reopened:** keep it narrow, and consider a separate
`proof_approved_offline` event so the two kinds of evidence are distinguishable in the data rather
than only in the actor column.

**Needed by:** Sprint 5. **Cost to change:** one array.

---

## OQ6 — `lib/tokens/` moved into `packages/design-tokens/` ✅ RESOLVED 2026-07-28

**Where it bit:** repository layout.

The design tokens (roadmap E0.7) already existed and were good — including the §5.5 contrast
corrections. Roadmap improvement **I2** puts them in a workspace package `@tmm/design-tokens` so the
Tailwind theme, the storefront, the admin and the email templates all consume one copy.

**Resolved** on owner instruction. Nine source files and the `tsconfig.json` moved to
`packages/design-tokens/`, which now carries a `package.json` exporting `@tmm/design-tokens`. The
root `tsconfig.json` reference and the `README` were updated; `npm run typecheck` and all 136 tests
pass.

**One thing the estimate missed:** it was not purely a `git mv`. `globals.css` is a committed build
artefact whose banner records the path it was generated from, so the move made it stale and had to be
regenerated — otherwise `globals.css.test.ts`'s drift check fails. Four display-only path strings
were updated too. Every *functional* path already resolved through `import.meta.url` and needed no
change, which is why nothing broke.

**Left behind deliberately:** `lib/tokens/tsconfig.tsbuildinfo`, a gitignored build artefact, and the
now-empty `lib/` directory. Neither is tracked; removing them is a housekeeping call, not a code one.

---

## OQ7 — Do couriers deliver on our non-working days? 🟡

**Where it bit:** `packages/delivery-promise/src/promise.ts`

The delivery promise counts **production and dispatch in working days** (our calendar: Sundays off,
plus studio holidays) and **transit in calendar days**. §36.1 gives a dispatch cut-off and §38.2 a
festive calendar, but neither says whether the *courier's* transit estimate already accounts for its
own non-working days.

**Default in code:** transit is calendar days. Couriers in India commonly deliver on Saturdays, and
our holidays are not theirs — treating transit as working days would systematically over-promise the
lead time and lose sales to a date that is later than the truth.

**How to settle it properly:** this is a question for Shiprocket's rate API, not for us. If its
`transit_days` is already a calendar-day estimate, the current default is right and should be
written down. If it is a business-day estimate, the promise is currently **optimistic by roughly a
day per week of transit** — which is the wrong direction to be wrong in.

**Needed by:** Sprint 3 (E6 integrates with the real rate card). **Cost to change:** one line, plus
a re-run of the test fixtures.

---

## OQ8 — Is the dispatch cut-off minute inclusive? 🟡

**Where it bit:** the same file.

§36.1 gives a daily dispatch cut-off but does not say whether an order placed *at* 14:00:00 makes
that day's dispatch.

**Default in code:** it does not — `placedAtMinutes >= dispatchCutoffMinutes` starts tomorrow. The
conservative reading is the one that never promises a dispatch the workshop may already have closed
for.

**Needed by:** launch, and it should match whatever the packing SOP actually says. **Cost to
change:** one comparison operator.

---

## Change log

| Date | Change |
|---|---|
| 2026-07-28 | Created. OQ1–OQ6 raised during Sprint 0 implementation of E0.6. |
| 2026-07-28 | OQ7–OQ8 raised while building the Delivery Promise engine (E6). |
