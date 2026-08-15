/**
 * The Melted Muse — operations ↔ lifecycle parity
 *
 * This package names §43.3 states and deliberately does not depend on
 * `@tmm/order-lifecycle` (see `package.json`). That is only safe while the two
 * agree, and the ways they can stop agreeing are all silent:
 *
 *   - a state is renamed in the machine → every queue rule keyed on the old
 *     name matches nothing, and the exception queue quietly empties. An empty
 *     queue is the single most dangerous thing an operations screen can say
 *     when it is wrong, because it says "nothing needs you";
 *   - a state is added to the machine → orders sit in it with no stall
 *     allowance and no rule, invisible forever;
 *   - §37.3's round bound or §43.3's chase count is changed in one place →
 *     the queue flags exhaustion at a different count than the machine
 *     enforces it, so it either cries wolf or stays silent through the
 *     escalation.
 *
 * This file fails on all three. It is the only place in the package that
 * imports `@tmm/order-lifecycle`, and it does so from source by relative path,
 * so the dependency is a test-time one — the same posture `@tmm/rbac` takes,
 * for the same reason.
 *
 * Run:
 *   node --test --experimental-strip-types packages/operations/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ALL_ORDER_LIFECYCLE_STATES,
  MAX_PROOF_ROUNDS,
  REQUIRED_CHASE_ATTEMPTS,
  type OrderLifecycleState,
} from '../../order-lifecycle/src/index.ts'
import { DEFAULT_EXCEPTION_THRESHOLDS } from './exceptions.ts'
import { ALL_REFERENCED_STATES, type ReferencedState } from './types.ts'

describe('E8 — every state this package names exists in the machine', () => {
  const machineStates: ReadonlySet<string> = new Set(ALL_ORDER_LIFECYCLE_STATES)

  for (const state of ALL_REFERENCED_STATES) {
    it(`\`${state}\` is a §43.3 state`, () => {
      assert.ok(
        machineStates.has(state),
        `\`${state}\` is named by a rule in @tmm/operations but is not a state in @tmm/order-lifecycle. ` +
          'Every rule keyed on it now matches nothing, and the queue it feeds is silently empty.',
      )
    })
  }

  it('every state with a stall allowance is a real state', () => {
    // `stallHours` is a plain record, so a typo in a key is not a type error —
    // it is an allowance that never fires.
    for (const state of Object.keys(DEFAULT_EXCEPTION_THRESHOLDS.stallHours)) {
      assert.ok(
        machineStates.has(state),
        `\`${state}\` has a stall allowance but is not a §43.3 state.`,
      )
    }
  })

  it('leaves states unreferenced only where a queue would be meaningless', () => {
    // Not every state needs a rule — `cancelled` needs no attention. But the set
    // that has none should be small and deliberate, so it is written down here
    // and a new state joining it fails this test until somebody has decided.
    const unreferenced = ALL_ORDER_LIFECYCLE_STATES.filter(
      (state) => !ALL_REFERENCED_STATES.includes(state as ReferencedState),
    )

    assert.deepEqual([...unreferenced].sort(), ['cancelled'])
  })
})

describe('the two numbers §43.3 owns are not restated differently here', () => {
  it('mirrors §37.3’s three proof rounds', () => {
    assert.equal(DEFAULT_EXCEPTION_THRESHOLDS.maxProofRounds, MAX_PROOF_ROUNDS)
  })

  it('mirrors §43.3’s two chases', () => {
    assert.equal(DEFAULT_EXCEPTION_THRESHOLDS.requiredChaseAttempts, REQUIRED_CHASE_ATTEMPTS)
  })
})

/* ========================================================================== *
 * COMPILE-TIME: the state strings are the machine's state strings
 *
 * The runtime assertions above catch a rename. This catches the narrower case
 * where a string here is not a member of the machine's union at all — in `tsc`,
 * at the line that caused it, rather than in a queue that returns nothing.
 * ========================================================================== */

/** Compiles only if `Actual` is assignable to `Expected`. */
function assertAssignable<Expected, Actual extends Expected>(): void {
  /* Nothing to do. The type parameters are the assertion. */
}

describe('the referenced states are a subset of the machine’s states', () => {
  it('every ReferencedState is an OrderLifecycleState', () => {
    // One direction only, on purpose. The machine holds `cancelled`, which needs
    // no operational rule; asserting the reverse would assert something false
    // about the domain rather than catching drift.
    assertAssignable<OrderLifecycleState, ReferencedState>()
    assert.ok(true)
  })
})
