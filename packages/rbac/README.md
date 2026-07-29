# `@tmm/rbac`

TECHNICAL_ARCHITECTURE.md §8's capability matrix, as data. Roadmap task **E0.11** — *"RBAC roles
defined (§30.1)"*.

> §8: *"Permissions are **capability-based**, checked server-side on every request; the UI hides what
> a role cannot do as a courtesy, never as the control."*

Four staff roles × fourteen capabilities = fifty-six explicit answers, each citing the clause of §8
it implements. Zero dependencies, like `@tmm/order-lifecycle` and for the same reason: the same
answer has to be available in a Medusa route handler, in a worker, in the admin UI's disabled states
and in a test that finishes in milliseconds.

```ts
import { CAPABILITIES, can, denialAuditRow } from '@tmm/rbac'

const decision = can(actor.role, CAPABILITIES.CHANGE_PRICE)
if (decision.kind === 'deny') {
  await compliance.createAuditLogs(denialAuditRow(decision, { actorId: actor.id, occurredAt }))
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, decision.message)
}
```

## Three things this package does not do

**It does not return a boolean.** Four cells of §8's grid are qualified — *production-relevant only*,
*pack/ship*, *production consumption only*, *capped*. A boolean has nowhere to put a qualifier, so it
drops it, and the qualifier is the control. `can()` returns `allow`, `deny`, or `allow_within` with a
scope and a note the caller has to act on.

**It does not write the audit row.** §8: *"Every capability check writes a denial to the audit log,
because repeated denials are a signal."* `denialAuditRow()` builds the row; the caller writes it,
inside the same transaction as whatever it refused. Same discipline as the lifecycle machine's
effects — named, never performed.

**It does not decide which lifecycle events a role may fire.** That is already decided, row by row,
by `allowedActors` in `@tmm/order-lifecycle`. The matrix returns
`allow_within(LIFECYCLE_MACHINE_DECIDES)` and defers. `src/lifecycle-parity.test.ts` fails if the two
ever disagree, in either direction:

| Drift | Symptom without the test |
|---|---|
| Matrix permits a role the machine gives no rows to | An admin button that always returns `not_authorised` |
| Machine gives a role rows the matrix denies | §30.1 least privilege widened by a transition-table edit nobody reviewed as a permissions change |

## The asymmetry between `adminRoleFromClaim` and `canClaim`

An unrecognised role claim is **downgraded** to `staff` when deciding *who someone is*, and
**denied** when deciding *what they may do*. That is deliberate, not an inconsistency.

Downgrading is right for identity (OQ12: a fulfilment account with a broken claim should still be
able to look at an order while someone fixes the claim) and wrong for authorisation, where it would
hand a malformed claim every capability `staff` happens to hold. Both admin routes written so far
already implement the downgrade by hand; `LEAST_PRIVILEGED_ROLE` is what stops the third one choosing
differently.

## `system` and `customer` are not staff roles

`ActorRole` in `@tmm/order-lifecycle` has six members because the machine has to name everyone who
can *cause* a transition. Only four of them are staff. `can('system', …)` therefore denies with a
distinct code, `not_an_admin_role`, and a message pointing at `allowedActors`.

The trap that code exists for: the outbox dispatcher legitimately transitions orders, and someone
wiring it through this matrix would break the payment path. A denial signal that also fires every
time a worker asks the wrong object a question is not a signal.

## Open: the manager refund cap (OQ20)

§8 caps a manager's refund *by amount* and names no figure; neither does the planning document. This
package holds no number. `can(manager, ISSUE_REFUND)` returns `allow_within(CAPPED_BY_AMOUNT)` whose
note says: **refuse the refund if no cap is configured; do not treat an unset cap as unlimited.**
Inventing a default here would turn an open question into a permission nobody agreed to.

## Not yet wired

Nothing calls `can()` yet. The consumers are E8's admin screens and the backend route handlers, and
two of those handlers already exist —
[`admin/orders/[id]/transition`](../../apps/backend/src/api/admin/orders/%5Bid%5D/transition/route.ts)
and [`admin/products/[id]/publish`](../../apps/backend/src/api/admin/products/%5Bid%5D/publish/route.ts).
Both currently *record* the actor's role in the audit log without *checking* a capability against it.
Wiring them is the next step and belongs with the sprint that owns those files.

```bash
node --test --experimental-strip-types packages/rbac/src/*.test.ts
```
