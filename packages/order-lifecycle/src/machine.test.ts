/**
 * The Melted Muse — Order lifecycle tests
 *
 * §43.6 requires this: "The order state machine in §43.3 is implemented as an
 * enumeration with transition guards, and tested — before any screen that
 * changes an order status is built."
 *
 * Run with Node's built-in runner and native type stripping — no test framework,
 * no build step, no install:
 *
 *   node --test --experimental-strip-types packages/order-lifecycle/src/*.test.ts
 *
 * The most important tests here are the **exhaustive** ones. A test that walks a
 * happy path proves the path works; a test that walks all 14 states × 16 events
 * proves that nothing *else* works, which is the property §43.3 actually cares
 * about.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ACTOR_ROLES,
  ALL_ORDER_EVENTS,
  ALL_ORDER_LIFECYCLE_STATES,
  EFFECTS,
  MAX_PROOF_ROUNDS,
  ORDER_EVENTS as E,
  ORDER_LIFECYCLE_STATES as S,
  REFUSAL_CODES,
  REQUIRED_CHASE_ATTEMPTS,
  TRANSITIONS,
  canTransition,
  isTerminalState,
  legalEventsFrom,
  openOrder,
  transition,
  type Actor,
  type OrderEvent,
  type OrderLifecycleContext,
  type OrderLifecycleState,
} from './index.ts'

/* ========================================================================== *
 * FIXTURES
 * ========================================================================== */

const AT = '2026-07-28T10:00:00.000Z'

const SYSTEM: Actor = { role: ACTOR_ROLES.SYSTEM, id: 'webhook:razorpay' }
const CUSTOMER: Actor = { role: ACTOR_ROLES.CUSTOMER, id: 'cus_01' }
const STAFF: Actor = { role: ACTOR_ROLES.STAFF, id: 'usr_staff' }
const PRODUCTION: Actor = { role: ACTOR_ROLES.PRODUCTION, id: 'usr_prod' }
const OWNER: Actor = { role: ACTOR_ROLES.OWNER, id: 'usr_owner' }

function ctx(
  overrides: Partial<OrderLifecycleContext> = {},
): OrderLifecycleContext {
  return {
    orderId: 'ord_01',
    hasPersonalisedLine: true,
    paymentSignatureVerified: true,
    proofRoundsUsed: 0,
    chaseAttemptsMade: 0,
    ...overrides,
  }
}

function fire(
  state: OrderLifecycleState,
  event: OrderEvent,
  actor: Actor,
  context: OrderLifecycleContext = ctx(),
) {
  return transition({ state, event, context, actor, occurredAt: AT })
}

/** Walks a sequence of events, asserting each one applies, and returns the end state. */
function walk(
  start: OrderLifecycleState,
  steps: readonly (readonly [OrderEvent, Actor])[],
  context: OrderLifecycleContext = ctx(),
): OrderLifecycleState {
  let state = start
  for (const [event, actor] of steps) {
    const outcome = fire(state, event, actor, context)
    assert.equal(
      outcome.ok,
      true,
      `expected \`${event}\` to apply from \`${state}\`, got: ${outcome.ok ? '' : outcome.message}`,
    )
    if (!outcome.ok) throw new Error('unreachable')
    state = outcome.to
  }
  return state
}

/* ========================================================================== *
 * THE RULE — §43.3's "single most valuable line of code in the system"
 * ========================================================================== */

describe('§43.3 — the only path into in_production is through proof_approved', () => {
  it('admits no direct predecessor of in_production other than proof_approved or remake', () => {
    const predecessors = new Set(
      TRANSITIONS.filter((rule) => rule.to === S.IN_PRODUCTION).map((r) => r.from),
    )

    // `remake` is permitted because it is only ever reachable *from*
    // in_production, which was itself only reachable from proof_approved. The
    // invariant therefore holds transitively — asserted by the next test.
    assert.deepEqual([...predecessors].sort(), [S.PROOF_APPROVED, S.REMAKE].sort())
  })

  it('admits no predecessor of remake other than in_production', () => {
    const predecessors = new Set(
      TRANSITIONS.filter((rule) => rule.to === S.REMAKE).map((r) => r.from),
    )
    assert.deepEqual([...predecessors], [S.IN_PRODUCTION])
  })

  it('refuses every event that would reach in_production from any state except proof_approved and remake, for every actor', () => {
    const actors = [SYSTEM, CUSTOMER, STAFF, PRODUCTION, OWNER]

    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      if (state === S.PROOF_APPROVED || state === S.REMAKE) continue

      for (const event of ALL_ORDER_EVENTS) {
        for (const actor of actors) {
          for (const hasPersonalisedLine of [true, false]) {
            const outcome = fire(state, event, actor, ctx({ hasPersonalisedLine }))
            if (outcome.ok) {
              assert.notEqual(
                outcome.to,
                S.IN_PRODUCTION,
                `\`${event}\` from \`${state}\` as \`${actor.role}\` reached in_production — this is the failure §43.3 exists to prevent`,
              )
            }
          }
        }
      }
    }
  })

  it('never routes a personalised order to ready_to_pack without production', () => {
    const outcome = fire(S.PAID, E.ROUTE_AFTER_PAYMENT, SYSTEM, ctx({ hasPersonalisedLine: true }))
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.AWAITING_PROOF)
    assert.ok(outcome.effects.includes(EFFECTS.ENQUEUE_PROOF_GENERATION))
  })
})

/* ========================================================================== *
 * HAPPY PATHS
 * ========================================================================== */

describe('§43.3 — happy paths', () => {
  it('opens an order at pending_payment and reserves stock with a TTL', () => {
    const outcome = openOrder({ context: ctx(), actor: CUSTOMER, occurredAt: AT })
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.PENDING_PAYMENT)
    assert.deepEqual(outcome.effects, [EFFECTS.RESERVE_STOCK_WITH_TTL])
    assert.equal(outcome.audit.event, E.CHECKOUT_SUBMITTED)
  })

  it('walks a non-personalised order from payment to delivery, skipping the proofing branch', () => {
    const context = ctx({ hasPersonalisedLine: false })
    const end = walk(
      S.PENDING_PAYMENT,
      [
        [E.PAYMENT_CONFIRMED, SYSTEM],
        [E.ROUTE_AFTER_PAYMENT, SYSTEM],
        [E.PACKED, STAFF],
        [E.HANDED_TO_COURIER, STAFF],
        [E.DELIVERY_CONFIRMED, SYSTEM],
      ],
      context,
    )
    assert.equal(end, S.DELIVERED)
  })

  it('walks a personalised order through proof, approval, production and QC to delivery', () => {
    const end = walk(S.PENDING_PAYMENT, [
      [E.PAYMENT_CONFIRMED, SYSTEM],
      [E.ROUTE_AFTER_PAYMENT, SYSTEM],
      [E.PROOF_SENT, STAFF],
      [E.PROOF_APPROVED, CUSTOMER],
      [E.PRODUCTION_STARTED, PRODUCTION],
      [E.QC_PASSED, PRODUCTION],
      [E.PACKED, STAFF],
      [E.HANDED_TO_COURIER, STAFF],
      [E.DELIVERY_CONFIRMED, SYSTEM],
    ])
    assert.equal(end, S.DELIVERED)
  })

  it('routes a QC failure to remake and back into production', () => {
    const end = walk(S.IN_PRODUCTION, [
      [E.QC_FAILED, PRODUCTION],
      [E.REMAKE_PRODUCTION_STARTED, PRODUCTION],
    ])
    assert.equal(end, S.IN_PRODUCTION)
  })

  it('locks the print file and freezes the design when production begins', () => {
    const outcome = fire(S.PROOF_APPROVED, E.PRODUCTION_STARTED, PRODUCTION)
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.ok(outcome.effects.includes(EFFECTS.LOCK_PRINT_FILE))
    assert.ok(outcome.effects.includes(EFFECTS.FREEZE_DESIGN))
    assert.ok(outcome.effects.includes(EFFECTS.CONSUME_PRODUCTION_CAPACITY))
  })
})

/* ========================================================================== *
 * GUARDS
 * ========================================================================== */

describe('§43.4 — payment signature', () => {
  it('refuses to reach paid on an unverified webhook', () => {
    const outcome = fire(
      S.PENDING_PAYMENT,
      E.PAYMENT_CONFIRMED,
      SYSTEM,
      ctx({ paymentSignatureVerified: false }),
    )
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.PAYMENT_SIGNATURE_NOT_VERIFIED)
  })

  it('releases the reservation and triggers recovery on failure', () => {
    const outcome = fire(S.PENDING_PAYMENT, E.PAYMENT_FAILED, SYSTEM)
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.PAYMENT_FAILED)
    assert.deepEqual(
      [...outcome.effects].sort(),
      [EFFECTS.RELEASE_STOCK_RESERVATION, EFFECTS.TRIGGER_PAYMENT_RECOVERY].sort(),
    )
  })
})

describe('§37.3 — proof rounds are bounded at three', () => {
  it('allows three change requests', () => {
    for (let used = 0; used < MAX_PROOF_ROUNDS; used++) {
      const outcome = fire(
        S.PROOF_SENT,
        E.PROOF_CHANGE_REQUESTED,
        CUSTOMER,
        ctx({ proofRoundsUsed: used }),
      )
      assert.equal(outcome.ok, true, `round ${used + 1} should be allowed`)
      if (!outcome.ok) return
      assert.equal(outcome.to, S.AWAITING_PROOF)
      assert.ok(outcome.effects.includes(EFFECTS.INCREMENT_PROOF_ROUND))
    }
  })

  it('refuses a fourth and escalates instead', () => {
    const outcome = fire(
      S.PROOF_SENT,
      E.PROOF_CHANGE_REQUESTED,
      CUSTOMER,
      ctx({ proofRoundsUsed: MAX_PROOF_ROUNDS }),
    )
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.PROOF_ROUNDS_EXHAUSTED)
    assert.equal(outcome.audit.outcome, 'refused')
  })
})

describe('C1 — proof non-response cancels and refunds; it never auto-approves', () => {
  it('cancels and refunds once both chases have been sent', () => {
    const outcome = fire(
      S.PROOF_SENT,
      E.PROOF_RESPONSE_CUT_OFF_REACHED,
      SYSTEM,
      ctx({ chaseAttemptsMade: REQUIRED_CHASE_ATTEMPTS }),
    )
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.CANCELLED_NO_RESPONSE)
    assert.ok(outcome.effects.includes(EFFECTS.REFUND_PAYMENT))
  })

  it('refuses to cancel before both chases have been sent', () => {
    const outcome = fire(
      S.PROOF_SENT,
      E.PROOF_RESPONSE_CUT_OFF_REACHED,
      SYSTEM,
      ctx({ chaseAttemptsMade: 1 }),
    )
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.CHASE_ATTEMPTS_INCOMPLETE)
  })

  it('has no transition that treats non-response as approval', () => {
    const autoApprove = TRANSITIONS.filter(
      (rule) =>
        rule.event === E.PROOF_RESPONSE_CUT_OFF_REACHED &&
        rule.to === S.PROOF_APPROVED,
    )
    assert.equal(autoApprove.length, 0)
  })
})

/* ========================================================================== *
 * CANCELLATION (§43.3 final rows, §30.4)
 * ========================================================================== */

describe('§43.3 — cancellation', () => {
  it('cancels and refunds from any state before production', () => {
    for (const state of [S.PAID, S.AWAITING_PROOF, S.PROOF_SENT, S.PROOF_APPROVED, S.READY_TO_PACK]) {
      const outcome = fire(state, E.CANCELLATION_REQUESTED, CUSTOMER)
      assert.equal(outcome.ok, true, `cancellation should be legal from \`${state}\``)
      if (!outcome.ok) return
      assert.equal(outcome.to, S.CANCELLED)
      assert.ok(outcome.effects.includes(EFFECTS.REFUND_PAYMENT))
    }
  })

  it('cancels from pending_payment without a refund — no money moved yet', () => {
    const outcome = fire(S.PENDING_PAYMENT, E.CANCELLATION_REQUESTED, CUSTOMER)
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.deepEqual(outcome.effects, [EFFECTS.RELEASE_STOCK_RESERVATION])
  })

  it('refuses cancellation of a personalised order once in production, with the §30.4 reason', () => {
    for (const state of [S.IN_PRODUCTION, S.REMAKE, S.PACKED, S.SHIPPED]) {
      const outcome = fire(
        state,
        E.CANCELLATION_REQUESTED,
        CUSTOMER,
        ctx({ hasPersonalisedLine: true }),
      )
      assert.equal(outcome.ok, false, `personalised cancellation should be refused from \`${state}\``)
      if (outcome.ok) return
      assert.equal(
        outcome.code,
        REFUSAL_CODES.PERSONALISED_GOODS_NOT_CANCELLABLE,
        `wrong refusal code from \`${state}\` — the customer is owed the §30.4 reason, not a generic one`,
      )
      assert.equal(outcome.audit.outcome, 'refused')
      assert.equal(outcome.audit.to, null)
    }
  })

  /* ---- C7 — the OQ2 ruling ---------------------------------------------- */

  it('C7: cancels a non-personalised order in production, refunding and restocking', () => {
    const outcome = fire(
      S.IN_PRODUCTION,
      E.CANCELLATION_REQUESTED,
      CUSTOMER,
      ctx({ hasPersonalisedLine: false }),
    )
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.CANCELLED)
    assert.deepEqual(
      [...outcome.effects].sort(),
      [EFFECTS.REFUND_PAYMENT, EFFECTS.RESTOCK_UNIT].sort(),
    )
  })

  it('C7: cancels a non-personalised order in remake without restocking the failed unit', () => {
    const outcome = fire(
      S.REMAKE,
      E.CANCELLATION_REQUESTED,
      CUSTOMER,
      ctx({ hasPersonalisedLine: false }),
    )
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.CANCELLED)
    // Refund only. A unit that failed QC must not return to sellable stock (§36.3).
    assert.deepEqual(outcome.effects, [EFFECTS.REFUND_PAYMENT])
  })

  it('C7: cancels a packed non-personalised order, unpacking it before it is restocked', () => {
    const outcome = fire(
      S.PACKED,
      E.CANCELLATION_REQUESTED,
      CUSTOMER,
      ctx({ hasPersonalisedLine: false }),
    )
    assert.equal(outcome.ok, true)
    if (!outcome.ok) return
    assert.equal(outcome.to, S.CANCELLED)
    assert.deepEqual(
      [...outcome.effects].sort(),
      [EFFECTS.REFUND_PAYMENT, EFFECTS.UNPACK_ORDER, EFFECTS.RESTOCK_UNIT].sort(),
    )
  })

  it('C7: closes the window at handover — a shipped non-personalised order is refused', () => {
    const outcome = fire(
      S.SHIPPED,
      E.CANCELLATION_REQUESTED,
      CUSTOMER,
      ctx({ hasPersonalisedLine: false }),
    )
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.CANCELLATION_WINDOW_CLOSED)
  })

  it('C7: never cancels a personalised order that a non-personalised one could cancel from', () => {
    for (const state of [S.IN_PRODUCTION, S.REMAKE, S.PACKED]) {
      const allowed = fire(state, E.CANCELLATION_REQUESTED, CUSTOMER, ctx({ hasPersonalisedLine: false }))
      const refused = fire(state, E.CANCELLATION_REQUESTED, CUSTOMER, ctx({ hasPersonalisedLine: true }))
      assert.equal(allowed.ok, true, `\`${state}\` should cancel when not personalised`)
      assert.equal(refused.ok, false, `\`${state}\` must not cancel when personalised`)
    }
  })

  it('C7: cancelling never puts an order back into a live state', () => {
    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      for (const hasPersonalisedLine of [true, false]) {
        const outcome = fire(
          state,
          E.CANCELLATION_REQUESTED,
          CUSTOMER,
          ctx({ hasPersonalisedLine }),
        )
        if (outcome.ok) assert.equal(outcome.to, S.CANCELLED)
      }
    }
  })
})

/* ========================================================================== *
 * AUTHORISATION (§30.1, D6)
 * ========================================================================== */

describe('§30.1 / D6 — least privilege per transition', () => {
  it('does not let a customer start production', () => {
    const outcome = fire(S.PROOF_APPROVED, E.PRODUCTION_STARTED, CUSTOMER)
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.NOT_AUTHORISED)
  })

  it('does not let staff forge a payment confirmation', () => {
    const outcome = fire(S.PENDING_PAYMENT, E.PAYMENT_CONFIRMED, STAFF)
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.NOT_AUTHORISED)
  })

  it('does not let a customer mark their own order shipped', () => {
    const outcome = fire(S.PACKED, E.HANDED_TO_COURIER, CUSTOMER)
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.NOT_AUTHORISED)
  })
})

/* ========================================================================== *
 * STRUCTURAL INVARIANTS
 * ========================================================================== */

describe('structure', () => {
  it('accepts nothing from a terminal state', () => {
    for (const state of ALL_ORDER_LIFECYCLE_STATES.filter(isTerminalState)) {
      for (const event of ALL_ORDER_EVENTS) {
        const outcome = fire(state, event, OWNER)
        assert.equal(outcome.ok, false, `\`${event}\` should be refused from terminal \`${state}\``)
      }
    }
  })

  it('audits every outcome, applied or refused, with actor, timestamp and before/after', () => {
    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      for (const event of ALL_ORDER_EVENTS) {
        const outcome = fire(state, event, OWNER)
        const { audit } = outcome
        assert.equal(audit.orderId, 'ord_01')
        assert.equal(audit.from, state)
        assert.equal(audit.event, event)
        assert.equal(audit.actor.id, OWNER.id)
        assert.equal(audit.occurredAt, AT)
        assert.equal(audit.outcome, outcome.ok ? 'applied' : 'refused')
        assert.equal(audit.to, outcome.ok ? outcome.to : null)
      }
    }
  })

  it('never produces a state outside the §43.3 enumeration', () => {
    const actors = [SYSTEM, CUSTOMER, STAFF, PRODUCTION, OWNER]
    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      for (const event of ALL_ORDER_EVENTS) {
        for (const actor of actors) {
          const outcome = fire(state, event, actor)
          if (outcome.ok) {
            assert.ok(
              ALL_ORDER_LIFECYCLE_STATES.includes(outcome.to),
              `\`${outcome.to}\` is not a §43.3 state`,
            )
          }
        }
      }
    }
  })

  it('rejects checkout_submitted as a transition — orders are opened, not transitioned', () => {
    const outcome = fire(S.PENDING_PAYMENT, E.CHECKOUT_SUBMITTED, SYSTEM)
    assert.equal(outcome.ok, false)
    if (outcome.ok) return
    assert.equal(outcome.code, REFUSAL_CODES.ILLEGAL_TRANSITION)
  })

  it('cites a spec row or an explicit beyondSpec note on every rule', () => {
    for (const rule of TRANSITIONS) {
      assert.ok(rule.spec.length > 0, `${rule.from} --${rule.event}--> ${rule.to} has no spec citation`)
      if (rule.spec.startsWith('No row in')) {
        assert.ok(
          rule.beyondSpec !== undefined,
          `${rule.from} --${rule.event}--> ${rule.to} goes beyond §43.3 without saying so`,
        )
      }
    }
  })

  it('leaves no state unreachable and no non-terminal state without an exit', () => {
    const reachable = new Set(TRANSITIONS.map((r) => r.to))
    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      if (state !== S.PENDING_PAYMENT) {
        assert.ok(reachable.has(state), `\`${state}\` is unreachable`)
      }
      if (!isTerminalState(state)) {
        assert.ok(
          TRANSITIONS.some((r) => r.from === state),
          `\`${state}\` is not terminal but has no exit`,
        )
      }
    }
  })
})

/* ========================================================================== *
 * ADMIN HELPERS (D4 — no status dropdown that writes the column)
 * ========================================================================== */

describe('legalEventsFrom', () => {
  it('offers production and QC actions to production staff on a proof-approved order', () => {
    const events = legalEventsFrom(S.PROOF_APPROVED, ctx(), PRODUCTION, AT)
    assert.deepEqual([...events], [E.PRODUCTION_STARTED])
  })

  it('offers a customer nothing on an order already in production', () => {
    const events = legalEventsFrom(S.IN_PRODUCTION, ctx(), CUSTOMER, AT)
    assert.deepEqual([...events], [])
  })

  it('agrees with canTransition', () => {
    for (const state of ALL_ORDER_LIFECYCLE_STATES) {
      const offered = legalEventsFrom(state, ctx(), OWNER, AT)
      for (const event of offered) {
        assert.ok(
          canTransition({ state, event, context: ctx(), actor: OWNER, occurredAt: AT }),
          `legalEventsFrom offered \`${event}\` from \`${state}\` but canTransition refuses it`,
        )
      }
    }
  })
})
