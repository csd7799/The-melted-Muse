/**
 * The Melted Muse — RBAC ↔ lifecycle parity
 *
 * `TRANSITION_ORDER_STATE` is the one capability whose answer this package does
 * not finish. §8 qualifies it — staff "(pack/ship)", production "(production/QC
 * only)" — and both qualifiers are already encoded, row by row, as
 * `allowedActors` in `@tmm/order-lifecycle`. The matrix therefore says "yes, ask
 * the machine", which is only honest while the two agree.
 *
 * They can drift in both directions and both are silent:
 *
 *   - the matrix permits a role the machine gives no rows to → an admin screen
 *     offers a button that always returns `not_authorised`;
 *   - the machine gives a role rows the matrix denies → §30.1 least privilege
 *     has been widened by a table edit nobody reviewed as a permissions change.
 *
 * This file fails on either. It is the only place in the package that imports
 * `@tmm/order-lifecycle`, and it does so from source by relative path: the
 * dependency is a test-time one, so `package.json` stays at zero dependencies.
 *
 * Run:
 *   node --test --experimental-strip-types packages/rbac/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ACTOR_ROLES, TRANSITIONS, type ActorRole } from '../../order-lifecycle/src/index.ts'
import { CAPABILITIES as C } from './capabilities.ts'
import { can, isPermitted } from './can.ts'
import { ALL_ADMIN_ROLES, type AdminRole, type AnyRole } from './roles.ts'

/** Roles that appear in at least one row of §43.3's table. */
const ROLES_WITH_TRANSITIONS: ReadonlySet<ActorRole> = new Set(
  TRANSITIONS.flatMap((rule) => [...rule.allowedActors]),
)

describe('E0.11 — the matrix and the lifecycle machine agree on who may move an order', () => {
  for (const role of ALL_ADMIN_ROLES) {
    it(`\`${role}\`: the capability and the transition table say the same thing`, () => {
      const permittedByMatrix = isPermitted(can(role, C.TRANSITION_ORDER_STATE))
      const hasRowsInMachine = ROLES_WITH_TRANSITIONS.has(role)

      assert.equal(
        permittedByMatrix,
        hasRowsInMachine,
        permittedByMatrix
          ? `§8 grants \`${role}\` TRANSITION_ORDER_STATE but no row in @tmm/order-lifecycle lists it in allowedActors — the capability is unreachable.`
          : `@tmm/order-lifecycle lets \`${role}\` cause a transition but §8's matrix denies TRANSITION_ORDER_STATE — least privilege was widened in the transition table, not in the permissions grid.`,
      )
    })
  }

  it('defers rather than duplicating: the matrix names no individual event', () => {
    // If this package ever grows a per-event capability, the qualifier lives in
    // two tables and one of them will be edited alone.
    const capabilityNames: string[] = Object.values(C)
    for (const rule of TRANSITIONS) {
      assert.equal(
        capabilityNames.includes(rule.event),
        false,
        `\`${rule.event}\` is both a lifecycle event and an RBAC capability`,
      )
    }
  })
})

/* ========================================================================== *
 * COMPILE-TIME: the two role unions cannot drift
 *
 * Runtime assertions cannot catch a role added to one union and not the other,
 * because a union has no runtime existence. These do, in `tsc`.
 * ========================================================================== */

/** Compiles only if `Actual` is assignable to `Expected`. */
function assertAssignable<Expected, Actual extends Expected>(): void {
  /* Nothing to do. The type parameters are the assertion. */
}

describe('the staff roles are a subset of the machine actors', () => {
  it('every AdminRole is an ActorRole', () => {
    // One direction only, on purpose. `ActorRole` also holds `system` and
    // `customer`, which hold no §8 capability — asserting the reverse would be
    // asserting something false about the domain rather than catching drift.
    assertAssignable<ActorRole, AdminRole>()
    assertAssignable<ActorRole, AnyRole>()
    assert.ok(true)
  })

  it('spells the four roles exactly as the machine spells them', () => {
    // The compile-time check above catches a *renamed* role. This catches the
    // case where both unions independently hold the same four strings but this
    // package's copy was typed from memory rather than derived — same result,
    // different failure, and this one names the string that is wrong.
    assert.deepEqual([...ALL_ADMIN_ROLES].sort(), [
      ACTOR_ROLES.MANAGER,
      ACTOR_ROLES.OWNER,
      ACTOR_ROLES.PRODUCTION,
      ACTOR_ROLES.STAFF,
    ].sort())
  })
})
