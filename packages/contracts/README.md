# `@tmm/contracts`

The API contract. Roadmap task **E0.5**.

> §43.4: *"The OpenAPI file is the source, not a description written afterwards. Types generated for
> both sides; CI fails on divergence."*

`openapi.yaml` is therefore **not documentation**. It is the artefact the storefront's client types,
the backend's route validators and the admin's fetchers are all generated from. If the implementation
and this file disagree, this file is right and the implementation is a bug.

## Scope of the Sprint 0 skeleton

§43.6 requires the checkout and personalisation paths to exist as a merged contract before Sprint 1.
Present now:

| Path | Why it is in the skeleton |
|---|---|
| `GET /store/delivery-estimate` | E6's output — **a date, not a duration** (§12.2) |
| `POST /store/uploads/sign` | §14.4 step 1; carries the 15 MB cap ruled in C2 |
| `POST /store/personalisation/validate` | Constraint validation, same schema both sides (I3) |
| `POST /store/personalisation/designs` | Design persistence, guest-allowed (§14.2) |
| `POST /store/carts/{id}/line-items` | **The cart↔design contract** (G2), the endpoint risk R7 is about |
| `POST /store/checkout` | §43.3's first row; `Idempotency-Key` mandatory |
| `GET`/`POST /store/proofs/{token}` | No-login approval by signed token (§43.4, D6) |
| `POST /admin/orders/{id}/transition` | The **only** writer of `lifecycle_state` (D4) |

The rest of the surface is listed in `TECHNICAL_ARCHITECTURE.md` §6.2–§6.4 and arrives with the
sprint that builds it. Adding a path here before the sprint that implements it produces a contract
nobody is testing against, which is worse than no contract.

## The rule that shapes every request body

§27.2 calls a client-supplied price *"the single most commonly exploited weakness in custom
e-commerce builds"*, and risk R7 is exactly this attack. So **no request body in this contract has a
price, discount or surcharge field** — not ignored, absent. A body that cannot express a price cannot
be used to send one.

`src/contract-parity.test.ts` asserts it across every `requestBody` in the file, so the property
survives the next person adding an endpoint in a hurry.

## What the parity test guards

```bash
node --test --experimental-strip-types packages/contracts/src/*.test.ts
```

1. `OrderLifecycleState` in the contract == the states `@tmm/order-lifecycle` implements
2. `OrderEvent` in the contract == the events the machine accepts (less `checkout_submitted`, which
   is `POST /store/checkout`, not a transition)
3. The admin transition endpoint takes an **event**, never a state — §43.3's "no administrative
   override that skips a state", enforced at the contract layer
4. No request body exposes a client-settable price

## Generated types (D11)

```bash
npm run contracts:generate    # rewrite src/generated.ts from openapi.yaml
npm run contracts:check       # the §43.4 gate — fails if the committed copy is stale
```

`src/generated.ts` is written by `openapi-typescript` and **committed**. Do not edit it; edit
`openapi.yaml` and regenerate. `src/index.ts` is the curated surface consumers import — it aliases
the schemas worth naming so no call site has to spell out `components['schemas']['Money']`, which is
the generator's internal shape rather than a name anybody chose.

```ts
import type { Money, OrderLifecycleState, TransitionRequest } from '@tmm/contracts'
```

Every export is a `type`, so an importing file erases the import entirely. That is why this package
has no `dist/` and no build step, unlike `@tmm/order-lifecycle` and `@tmm/catalogue`.

### Two directions, two checks

§43.4 asks for types on both sides and CI failing on divergence. Divergence has two directions and
each has its own gate:

| Direction | Gate | What it catches |
|---|---|---|
| spec → types | `contracts:check` (CI job `contract-types`) | `generated.ts` committed stale after the spec changed |
| types → implementation | `contract-parity.test.ts` (CI job `domain-tests`) | the spec and `@tmm/order-lifecycle` disagreeing about states or events |

Neither is sufficient alone. A generated type is only as true as the file it came from, and a spec
is only as true as the code that honours it.

### What generating for the first time found

**`openapi.yaml` was not valid YAML.** A `description:` contained `` `valid: false` `` unquoted, and
a colon-space inside a plain scalar ends the parse. It had survived because every reader to that
point was the parity test, which reads the file as *text*. A contract no parser can load is not a
contract; it is a document. That is the argument for a real generator in one sentence.

## Still not wired

The shared **Zod** schemas of improvement **I3** — one validator definition consumed by the browser
and the server, so the two cannot drift on what a valid design is. It arrives with E4.2, alongside
the constraint engine that needs it.
