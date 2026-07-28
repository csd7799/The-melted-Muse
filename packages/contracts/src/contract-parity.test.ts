/**
 * The Melted Muse — Contract parity test
 *
 * §43.4: "The OpenAPI file is the source, not a description written afterwards.
 * Types generated for both sides; **CI fails on divergence**."
 *
 * This is the first of those divergence checks, and it guards the pair most
 * likely to drift: the order lifecycle states and events published in
 * `openapi.yaml` against the ones `@tmm/order-lifecycle` actually implements.
 * Adding a state to the machine and forgetting the contract produces a storefront
 * that cannot name the state an order is in — silently, and only in production.
 *
 * Deliberately no YAML library. A dependency added in Sprint 0 to read two enum
 * blocks is a dependency carried for the life of the project; this reads the
 * file as text and fails loudly if the shape it expects is not there.
 *
 * Run:
 *   node --test --experimental-strip-types packages/contracts/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import {
  ALL_ORDER_EVENTS,
  ALL_ORDER_LIFECYCLE_STATES,
  ORDER_EVENTS,
} from '../../order-lifecycle/src/index.ts'
import { MAX_UPLOAD_BYTES, VIOLATION_CODES } from '../../personalisation-core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const spec = readFileSync(join(here, '..', 'openapi.yaml'), 'utf8')

/**
 * Reads the `enum:` list that follows a named schema. Intentionally strict: if
 * the file is reformatted in a way this cannot read, the test fails rather than
 * silently comparing an empty list against an empty list and passing.
 */
function enumValuesOf(schemaName: string): string[] {
  const schemaIndex = spec.indexOf(`\n    ${schemaName}:\n`)
  assert.notEqual(schemaIndex, -1, `schema \`${schemaName}\` not found in openapi.yaml`)

  const enumIndex = spec.indexOf('enum:', schemaIndex)
  assert.notEqual(enumIndex, -1, `schema \`${schemaName}\` has no enum block`)

  const values: string[] = []
  for (const line of spec.slice(enumIndex).split('\n').slice(1)) {
    const match = /^\s+- ([a-z_]+)\s*$/.exec(line)
    if (match?.[1] === undefined) break
    values.push(match[1])
  }

  assert.ok(values.length > 0, `schema \`${schemaName}\` enum parsed as empty`)
  return values
}

describe('§43.4 — the OpenAPI contract does not diverge from the domain', () => {
  it('publishes exactly the §43.3 lifecycle states the machine implements', () => {
    assert.deepEqual(
      enumValuesOf('OrderLifecycleState').sort(),
      [...ALL_ORDER_LIFECYCLE_STATES].sort(),
    )
  })

  it('publishes exactly the events the machine accepts, less the one that is not a transition', () => {
    // `checkout_submitted` is deliberately absent from the contract: §43.3's first
    // row has no source state, so it is `POST /store/checkout`, not a transition
    // anyone may request on an existing order.
    const expected = ALL_ORDER_EVENTS.filter(
      (event) => event !== ORDER_EVENTS.CHECKOUT_SUBMITTED,
    )
    assert.deepEqual(enumValuesOf('OrderEvent').sort(), [...expected].sort())
  })

  it('publishes exactly the constraint-violation codes the engine can produce', () => {
    // A client switches on these codes to decide what to show. A code the engine
    // emits but the contract does not publish is a violation the studio renders
    // as "something went wrong" — which §33.2 specifically forbids.
    assert.deepEqual(
      enumValuesOf('ConstraintViolation').sort(),
      Object.values(VIOLATION_CODES).sort(),
    )
  })

  it('publishes the same upload cap the engine enforces (C2 — 15 MB)', () => {
    // §14.4 says 15 MB, §43.5 says 20 MB, C2 ruled 15. Three places have to
    // agree — client, server and bucket policy — and this asserts two of them.
    const match = /maximum: (\d+)/.exec(spec)
    assert.notEqual(match, null, 'no byte_size maximum found in openapi.yaml')
    assert.equal(Number(match?.[1]), MAX_UPLOAD_BYTES)
  })

  it('offers no admin endpoint that writes a lifecycle state directly (D4)', () => {
    // The transition endpoint takes an `event`. If a `state` or `status` property
    // ever appears in an admin request body, §43.3's "no administrative override
    // that skips a state" has been quietly abandoned.
    const adminSection = spec.slice(spec.indexOf('/admin/orders/{orderId}/transition'))
    const requestBody = adminSection.slice(
      adminSection.indexOf('requestBody:'),
      adminSection.indexOf('responses:'),
    )
    assert.doesNotMatch(requestBody, /^\s+(lifecycle_state|status|state):/m)
    assert.match(requestBody, /event:/)
  })

  it('never accepts a price, discount or surcharge in a request body (§27.2, risk R7)', () => {
    // §27.2 calls a client-supplied price "the single most commonly exploited
    // weakness in custom e-commerce builds". This asserts the contract does not
    // even offer the field — a body that cannot express a price cannot be used to
    // send one.
    for (const [index, body] of spec.split('requestBody:').slice(1).entries()) {
      const scoped = body.slice(0, body.indexOf('responses:'))
      assert.doesNotMatch(
        scoped,
        /^\s+(price|unit_price|amount|amount_minor|discount|surcharge|total)\w*:/m,
        `request body #${index + 1} exposes a client-settable price field`,
      )
    }
  })
})
