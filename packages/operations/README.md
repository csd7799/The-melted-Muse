# `@tmm/operations`

The rules behind the admin screens — roadmap **E8**.

Pure, zero-dependency, no clock, no I/O. Five modules:

| Module | What it decides | Spec |
|---|---|---|
| `exceptions.ts` | Which orders are stuck, why, and how loudly to say it | §36.1 |
| `proof-queue.ts` | What a reviewer works first, and how late it already is | §37.1, §38.3 |
| `reports.ts` | Bestsellers, revenue by category, repeat rate, abandoned carts, personalisation attach rate | §34.3 |
| `dashboard.ts` | The morning briefing, and which tiles also alert | §34.4 |
| `packing-slip.ts` | What goes in the box, and what must not | §8.1, §12.2, §36.4 |

## Why these rules are not in the route handlers

Each of them fails **silently**. A queue that stops surfacing overdue proofs
still renders; a repeat rate computed over the guest-checkout minority still
shows a number; a packing slip that lost its hide-invoice check still prints. The
failure appears as a customer complaint weeks later, in the festive week §38.3
says is the one that breaks things — which is exactly the week nobody is reading
code.

A pure function that says *"this order is 31 hours past its proof SLA"* can be
tested against that week in milliseconds. That is the whole argument.

## Three rules the package holds itself to

**Time is an input, never read.** No `Date.now()`, no argument-less `new Date()`.
`Date` appears only as a parser for ISO instants. The same rule
[`@tmm/delivery-promise`](../delivery-promise/) states, and for the same reason.

**A rate that cannot be computed is `null`, never `0`.** Zero and unknown look
identical on a tile and mean opposite things — "repeat rate: 0%" is an emergency
and "no identified customers this period" is a Tuesday. Every proportion is a
`Ratio` whose `basisPoints` is `null` when the denominator is zero, so the caller
has to decide what to render.

**Money is integer minor units (paise), and a decimal is refused.** §43.4's
convention, enforced at the boundary rather than assumed — S1 shipped a defect
where Medusa's decimal *major* units were labelled `price_minor` and every price
rendered as a hundredth of itself. A plausible-looking number, not a crash.

## Lifecycle states

This package names §43.3 states and **does not depend on
[`@tmm/order-lifecycle`](../order-lifecycle/)** — an admin screen should not have
to load the order state machine to count a queue.

The safety that would otherwise come from importing the union comes from
[`src/lifecycle-parity.test.ts`](src/lifecycle-parity.test.ts), which imports the
machine from source by relative path and asserts that every state named here
exists there, that every stall allowance is keyed on a real state, that the set
of states with *no* rule is exactly `{ cancelled }`, and that §37.3's three proof
rounds and §43.3's two chases are not restated with different numbers.

## What it deliberately does not do

- **It does not write anything.** Not a state, not an audit row, not a flag. §43.3
  is explicit that an exception is "a transition with a reason code, so it appears
  in the data" — this file surfaces the order, and the button on the screen calls
  `POST /admin/orders/:id/transition` like every other action.
- **It does not decide whether a proof is good.** That is `@tmm/proofing`'s
  auto-flagging and a human's judgement. This decides only what is seen first.
- **It does not query.** The route handler owns the query; this owns the answer.

## The numbers that are ours rather than the planning document's

`DEFAULT_EXCEPTION_THRESHOLDS`, `DEFAULT_PROOF_QUEUE_CONFIG`,
`DEFAULT_CART_IDLE_HOURS` and `PENDING_EFFECTS_URGENT_AT` are **defaults with a
stated reason**, not tuned constants — §36.1 does not name them. Each carries its
reasoning at its definition and all of them are tracked as **OQ26** in
[`docs/archive/OPEN_QUESTIONS.md`](../../docs/archive/OPEN_QUESTIONS.md): they are to be replaced
by the owner's actual working rhythm once the shop has one.

Two numbers in that object are **not** ours — `maxProofRounds` is §37.3's three
and `requiredChaseAttempts` is §43.3's two. The parity test asserts they match the
machine.

## Running the tests

```bash
node --test --experimental-strip-types packages/operations/src/*.test.ts
# or
npm run test:operations
```
