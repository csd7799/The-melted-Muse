# E0.10 — the end-to-end sandbox order

**Status: PARTIAL.** The operational spine passes end to end against a real running
environment. The §43.6 gate condition is **not** closed, and this document says exactly which
half is missing and what it is waiting on.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E0.10 — *"One end-to-end sandbox order pushed
through staging (§43.6)."*
**Artefact:** [`apps/backend/src/scripts/e0-10-sandbox-order.ts`](../../apps/backend/src/scripts/e0-10-sandbox-order.ts)
**Last run:** 2026-07-29, against `http://localhost:9000` — **PASS**, 0 deviations.

---

## 1. Why this is a script and not a test

§43.6 asks for eight conditions to be *demonstrably* true. A unit test demonstrates that a
function behaves; it does not demonstrate that an environment exists. So E0.10 is a script that
talks to a **running server over HTTP** with a **real admin session** against a **real
database**, and prints a transcript somebody can read.

```bash
npm run dev --workspace @tmm/backend           # in one terminal
npx medusa exec ./src/scripts/e0-10-sandbox-order.ts

# and against staging, the day staging exists:
TMM_BASE_URL=https://staging.example npx medusa exec ./src/scripts/e0-10-sandbox-order.ts
```

It exits non-zero on the first deviation, so it can become a CI gate without modification.

---

## 2. What the run proves

Every state write in the transcript below went through `POST /admin/orders/:id/transition` —
**DECISIONS.md D4's only legal writer**. Nothing in the script writes `lifecycle_state`, not even
to set up a scenario, because a rehearsal that bypasses the single-writer rule is not a rehearsal
of this system.

| # | Property | Section |
|---|---|---|
| 1 | A real order row exists, created through the engine's own workflow | §28.1 |
| 2 | An authenticated admin session drives the walk — not an in-process call | §30.1 |
| 3 | The state the machine returned is the state that was stored | §43.3 |
| 4 | A body carrying a **target state** is rejected, not obeyed | §43.3 |
| 5 | An admin **cannot confirm a payment by hand** | §43.4 / §30.1 |
| 6 | A terminal order accepts nothing further | §43.3 |
| 7 | Every outcome is audited — refusals included, with their codes | §43.3 / §27.2 |
| 8 | The audit log resists being updated | §27.2 |
| 9 | Named effects are durably owed in the outbox, not merely reported | I4 / OQ11 |

### The transcript

```
── 0. Preflight ────────────────────────────────────────────────────────
   ✓ server reachable at http://localhost:9000

── 1. Sandbox admin ────────────────────────────────────────────────────
   reusing e0-10-sandbox@tmm.test
   ✓ role claim `owner` set on the auth identity (D6 / OQ12 stand-in)
   ✓ authenticated over HTTP — the walk below is a real admin session

── 2. The order ────────────────────────────────────────────────────────
   ✓ order order_01KYPC9EVZXDKTM3367JYJA9FY created (EUR)

── 3. Checkout — the E7 stand-in ───────────────────────────────────────
   §43.3's first row has no source state, so it is `openOrder()`, not a transition.
   ✓ lifecycle row at `pending_payment`, effects queued: reserve_stock_with_ttl

── 4. The walk — every write through the only legal writer (D4) ────────
   POST { event: payment_confirmed }       →  refused 403 · not_authorised
   ✓ §43.4 / §30.1 — an admin cannot confirm a payment by hand, whatever their role
   POST { state: shipped }                 →  400
   ✓ §43.3 — a body carrying a target state is rejected, not obeyed
   POST { event: cancellation_requested }  →  pending_payment → cancelled
   ✓ cancellation from `pending_payment` applies
   ✓ the reservation release is queued to the outbox, not merely reported (I4)
   POST { event: packed }                  →  refused 409 · terminal_state
   ✓ a cancelled order accepts nothing further

── 5. Evidence — audit_log and outbox ──────────────────────────────────
   ✓ the stored state matches what the machine returned
   4 audit rows for this order:
        order_opened             customer  {"event":"checkout_submitted","lifecycle_state":"pending_payment"}
        order_transition_refused owner     {"event":"payment_confirmed","refused":true,"refusal_code":"not_authorised",…}
        order_transitioned       owner     {"event":"cancellation_requested","effects":["release_stock_reservation"],…}
        order_transition_refused owner     {"event":"packed","refused":true,"refusal_code":"terminal_state",…}
   ✓ every outcome is audited — the refusals included (§43.3)
   ✓ a refused transition leaves a row of its own
   ✓ the compliance service refuses to update an audit row
   2 outbox rows for this order:
        reserve_stock_with_ttl     pending
        release_stock_reservation  pending
   ✓ the effects the machine named are durably owed, not dropped (I4 / OQ11)

── Verdict ─────────────────────────────────────────────────────────────
   PASS — the operational spine works end to end against a real environment.
```

---

## 3. What the first run found

**The refusal on `payment_confirmed` is `not_authorised` (403), not
`payment_signature_not_verified` (409).** The script asserted the second and was wrong; the
system's answer is the stronger one.

`payment_confirmed` is a `system` transition, and the endpoint checks authorisation **before**
guards (§30.1, least privilege). So a person is turned away for being a person, before the
signature is considered at all. The signature guard sits behind the role check and only ever
answers to the webhook — which is where §43.4 wants it. A future run that *did* see
`payment_signature_not_verified` here would mean a human had got past the role check, and that is
now what this line watches for.

---

## 4. What the run does not prove

The walk terminates at `cancelled`, not `delivered`. That is the shape of the system today, and
naming it is most of what E0.10 is for.

| Missing | Blocked on |
|---|---|
| `payment_confirmed` | The Razorpay webhook handler — **E7, Sprint 4**. It is the *only* door out of `pending_payment` that leads anywhere; §43.3's other two exits are `payment_failed` (also the webhook) and cancellation. |
| The whole proofing loop | Unreachable — it is downstream of `paid`. |
| Production, QC, remake | Same. |
| Shipping and delivery | A Shiprocket sandbox account — **E0.13**. |

Everything in that table **is** exhaustively covered by the pure machine's unit tests
(`packages/order-lifecycle`, 37 tests over every state × event pair). That is a real guarantee but
a weaker and different one: it says the rules are right, not that the environment exists.

### Two things noticed on the way

- **The order was created in EUR.** The database still carries Medusa's starter region and its
  t-shirt/sweatpants catalogue. Nothing in the business is priced in euros. The seed needs to
  become an INR region with real products before any run of this script means anything
  commercially — it is currently a rehearsal of the plumbing, not of the store.
- **No admin can start production over HTTP today** without the role claim this script sets by
  hand. `actorRoleOf` defaults an unclaimed user to `staff`, and §43.3 gives production actions to
  `owner`/`manager`/`production` only. D6 puts the claim on the identity provider and E8 wires it;
  until then the claim is set directly on the auth identity. Tracked as **OQ12**.

---

## 5. To close E0.10

In order, and none of it is inside this task:

1. **E0.13** — provision the Razorpay and Shiprocket **sandbox** accounts. Nothing below moves
   without them.
2. **E0.9** — stand up staging with those sandbox credentials. Until then `TMM_BASE_URL` can only
   ever point at a laptop, and "pushed through staging" is not satisfied by definition.
3. **E7** — the Razorpay webhook handler, with signature verification and idempotency (§43.4).
   This is what unlocks the other eleven states.
4. Re-run this script against staging and replace §2's transcript with that run.

**Until step 4, the §43.6 gate stays open.** The condition is one order pushed through staging;
what exists is one order pushed through a developer's machine, as far as the missing webhook
allows. Recording it as anything else would make the gate a formality, which is the failure §43.6
was written to prevent.

---

## Change log

| Date | Change |
|---|---|
| 2026-07-29 | Created. First green run against localhost. Assertion on `payment_confirmed` corrected to `not_authorised` after the first run disagreed with it. |
