/**
 * `@tmm/contracts` — the API contract, as types.
 *
 * §43.4: *"The OpenAPI file is the source, not a description written afterwards.
 * Types generated for both sides; CI fails on divergence."*
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SHAPE OF THIS PACKAGE
 *
 *   openapi.yaml      the source of truth — hand-written, reviewed, merged
 *   src/generated.ts  written by `openapi-typescript`, committed, never edited
 *   src/index.ts      this file — the curated surface consumers import
 *
 * `generated.ts` is committed rather than built on install for two reasons: a
 * consumer must be able to read the types it is compiling against without
 * running a generator first, and a **committed** artefact is one a diff can
 * catch. `npm run contracts:check` regenerates and fails if the result differs
 * from what is committed — which is the "CI fails on divergence" half of §43.4,
 * pointed at the spec-to-types direction.
 *
 * The other direction — types-to-implementation — is `contract-parity.test.ts`,
 * which asserts that the enums published here are the ones the domain packages
 * actually implement. Both are needed. A generated type is only as true as the
 * file it came from.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **Why the aliases below exist rather than everyone writing
 * `components['schemas']['Money']`.** That expression is the generator's
 * internal shape, not a name anyone chose, and every call site that spells it
 * out is a call site coupled to how the generator happens to nest things today.
 * One alias here means one edit if that ever changes.
 *
 * @see packages/contracts/openapi.yaml
 * @see IMPLEMENTATION_ROADMAP.md E0.5, improvement I3
 */

import type { components, operations, paths } from './generated.ts'

/* The generator's own surface, for consumers that need to address a path or an
 * operation directly — a typed fetch client, chiefly. */
export type { components, operations, paths } from './generated.ts'

/** Every schema in the contract, by name. */
export type Schemas = components['schemas']

/* ========================================================================== *
 * MONEY, ERRORS AND THE THINGS EVERY CALLER TOUCHES
 * ========================================================================== */

/**
 * Integer minor units with an explicit currency (§43.4). **No floating point,
 * anywhere, including analytics payloads.**
 *
 * Note the one place this convention does not hold: Medusa's own order API
 * takes major units. That boundary is crossed in exactly one file
 * (`apps/backend/src/scripts/e0-10-sandbox-order.ts`) and is commented there.
 */
export type Money = Schemas['Money']

/** One error envelope everywhere (§43.4). `code` is contract; `message` is not. */
export type ApiError = Schemas['Error']

export type Address = Schemas['Address']
export type Consents = Schemas['Consents']

/* ========================================================================== *
 * THE ORDER LIFECYCLE (§43.3, D4)
 *
 * These two are the pair most likely to drift, which is why they are also the
 * pair `contract-parity.test.ts` guards against `@tmm/order-lifecycle`. Adding
 * a state to the machine and forgetting the contract produces a storefront that
 * cannot name the state an order is in — silently, and only in production.
 * ========================================================================== */

export type OrderLifecycleState = Schemas['OrderLifecycleState']
export type OrderEvent = Schemas['OrderEvent']

/** The body of `POST /admin/orders/{id}/transition` — an **event**, never a state. */
export type TransitionRequest =
  operations['transitionOrder']['requestBody']['content']['application/json']

/** Its 200. `effects` is what the machine named; the outbox is what owes them. */
export type TransitionResult =
  operations['transitionOrder']['responses']['200']['content']['application/json']

/* ========================================================================== *
 * PERSONALISATION (§14, E4)
 * ========================================================================== */

export type DesignInput = Schemas['DesignInput']
export type Design = Schemas['Design']

/** A constraint violation is a **result**, not a transport error — it arrives on a 200. */
export type ConstraintViolation = Schemas['ConstraintViolation']

export type Proof = Schemas['Proof']

/* ========================================================================== *
 * COMMERCE
 * ========================================================================== */

export type Cart = Schemas['Cart']
export type CheckoutResult = Schemas['CheckoutResult']

/** §12.2 — **a date, not a duration.** The whole point of E6. */
export type DeliveryEstimate = Schemas['DeliveryEstimate']

/* ========================================================================== *
 * PATHS
 *
 * Exported as a type-level list so a client generator, a route table or a test
 * can enumerate the contract without re-reading the YAML.
 * ========================================================================== */

export type ContractPath = keyof paths
