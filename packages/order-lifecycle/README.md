# `@tmm/order-lifecycle`

The order state machine from **Website Planning Document v6.0 §43.3**, implemented as roadmap task
**E0.6** and ruled on in [`DECISIONS.md`](../../docs/architecture/DECISIONS.md) **D4**.

> §43.6: *"The order state machine in §43.3 is implemented as an enumeration with transition guards,
> and tested — **before any screen that changes an order status is built**."*

That sentence is why this package exists before anything else in the repository.

## The two rules this package enforces

1. **For an order containing a personalised line, the only path into `in_production` is through
   `proof_approved`.** §43.3 calls the guard that enforces this *"the single most valuable line of
   code in the system"*. Here it is enforced **structurally** — `proof_approved` is the only source
   state on the row that reaches `in_production` — and then asserted by exhaustion across all 14
   states × 16 events × 5 roles in `machine.test.ts`.
2. **State is stored, never derived.** Nothing here queries another table to work out where an order
   is. The caller passes the column in and writes the column back.

## What it will not do

- **It performs no side effects.** Transitions *name* their effects (`refund_payment`,
  `lock_print_file`, `reserve_stock_with_ttl`) and return them. The caller applies them, the audit
  row and the state write in one database transaction. A refund fired from inside a pure function
  cannot be replayed, retried, or made idempotent — and §43.4 requires all three.
- **It does not read the clock.** `occurredAt` is passed in. A function that calls `Date.now()`
  cannot be tested for the 24h/72h chase rules without faking time.
- **It does not import anything.** No framework, no ORM, no vendor SDK, not even a test library —
  the tests run on Node's built-in runner. This is TECHNICAL_ARCHITECTURE.md §1 principle 2, made
  literal: the domain survives a change of commerce engine.

## Usage

```ts
import { transition, ORDER_EVENTS, ACTOR_ROLES } from '@tmm/order-lifecycle'

const outcome = transition({
  state: order.lifecycle_state,
  event: ORDER_EVENTS.PRODUCTION_STARTED,
  context: { orderId: order.id, hasPersonalisedLine: order.has_personalised_line },
  actor: { role: ACTOR_ROLES.PRODUCTION, id: user.id },
  occurredAt: new Date().toISOString(),
})

if (!outcome.ok) {
  await auditLog.insert(outcome.audit)   // refusals are audited too (§43.3)
  throw new TransitionRefused(outcome.code, outcome.message)
}

await db.transaction(async (tx) => {
  await tx.orders.update(order.id, { lifecycle_state: outcome.to })
  await tx.auditLog.insert(outcome.audit)
  await tx.outbox.insertAll(outcome.effects)
})
```

**Idempotency** (§43.4) lives one layer above this package, in the `idempotency_key` table. A pure
function cannot know it has already seen a webhook id.

## Running the tests

No install required — Node 22.6+ strips the types natively.

```bash
node --test --experimental-strip-types packages/order-lifecycle/src/*.test.ts
```

## Where this deviates from §43.3

Both deviations are marked `beyondSpec` in the transition table and tracked in
[`docs/archive/OPEN_QUESTIONS.md`](../../docs/archive/OPEN_QUESTIONS.md):

| | Deviation | Why |
|---|---|---|
| **OQ1** | `remake --remake_production_started--> in_production` | §43.3 routes a QC failure to `remake` but never says how an order leaves it. Without this edge, `remake` is a dead end no order could ship from. |
| **OQ2** | Cancelling a **non-personalised** order at or after `in_production` is refused | §43.3 covers cancellation *before* production, and refusal for personalised goods *after* it. It is silent on this case. Refusing is the conservative default; allowing it is a policy decision, not a technical one. |

## Files

| File | Contents |
|---|---|
| `src/states.ts` | The 14 states, terminal set, pre-production set |
| `src/events.ts` | The 16 events, named for what happened, never for the state they cause |
| `src/context.ts` | What a guard may read; effects, refusal codes, the audit record |
| `src/transitions.ts` | §43.3 as a data table, one row per document row, each citing its source |
| `src/machine.ts` | `openOrder()`, `transition()`, `canTransition()`, `legalEventsFrom()` |
| `src/machine.test.ts` | Happy paths, guards, authorisation, and the exhaustive invariants |
