/**
 * The Melted Muse — RBAC tests
 *
 * Run:
 *   node --test --experimental-strip-types packages/rbac/src/*.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ALL_CAPABILITIES,
  CAPABILITIES as C,
  SCOPES,
  type Capability,
} from './capabilities.ts'
import {
  DENIAL_CODES,
  can,
  canClaim,
  denialAuditRow,
  isPermitted,
  type Decision,
} from './can.ts'
import { CAPABILITY_MATRIX } from './matrix.ts'
import {
  ADMIN_ROLES as R,
  ALL_ADMIN_ROLES,
  LEAST_PRIVILEGED_ROLE,
  NON_ADMIN_ROLES,
  adminRoleFromClaim,
  isAdminRole,
} from './roles.ts'

describe('§8 — the matrix is complete', () => {
  it('answers all fourteen capabilities for all four roles', () => {
    // Fifty-six explicit answers. The point of asserting completeness rather
    // than relying on a default is that a capability added in Sprint 4 without a
    // decision for `production` fails here instead of defaulting to something
    // nobody chose.
    assert.equal(ALL_CAPABILITIES.length, 14)
    assert.equal(ALL_ADMIN_ROLES.length, 4)

    for (const capability of ALL_CAPABILITIES) {
      for (const role of ALL_ADMIN_ROLES) {
        const grant = CAPABILITY_MATRIX[capability][role]
        assert.ok(
          grant.kind === 'allow' || grant.kind === 'deny' || grant.kind === 'allow_within',
          `${capability} × ${role} has no grant`,
        )
      }
    }
  })

  it('cites a clause of §8 on every row', () => {
    // A row whose spec is blank is a rule nobody can argue with, because there
    // is nothing to argue against.
    for (const capability of ALL_CAPABILITIES) {
      assert.match(CAPABILITY_MATRIX[capability].spec, /§\d/, `${capability} cites no clause`)
    }
  })

  it('grants the owner every capability', () => {
    // Not a design goal in itself — it is what §8's column says, and asserting it
    // is how a future edit that quietly removes an owner grant gets noticed.
    for (const capability of ALL_CAPABILITIES) {
      assert.equal(
        CAPABILITY_MATRIX[capability][R.OWNER].kind,
        'allow',
        `owner is not unconditionally granted ${capability}`,
      )
    }
  })

  it('gives no role but the owner the ability to grant a role', () => {
    // The row that holds the rest of the table up. If a manager could manage
    // roles, every other denial below is one edit away from being void.
    for (const role of [R.MANAGER, R.STAFF, R.PRODUCTION]) {
      assert.equal(can(role, C.MANAGE_USERS_AND_ROLES).kind, 'deny')
    }
  })
})

describe('§21.5 — the worked example, made enforceable', () => {
  it('lets staff transition an order but not change a price', () => {
    // "Staff can pack orders but not change prices." The one rule the planning
    // document spells out end to end, so it is the one that must never regress.
    assert.ok(isPermitted(can(R.STAFF, C.TRANSITION_ORDER_STATE)))
    assert.equal(can(R.STAFF, C.CHANGE_PRICE).kind, 'deny')
  })

  it('separates editing a product from pricing it', () => {
    // A single EDIT_PRODUCT capability would have granted both. Staff holds
    // neither, but the separation is what lets a future role hold one.
    assert.notEqual(C.EDIT_PRODUCT, C.CHANGE_PRICE)
    assert.equal(can(R.STAFF, C.EDIT_PRODUCT).kind, 'deny')
  })
})

describe('§8 — the qualified cells keep their qualifiers', () => {
  it('scopes production order access to production-relevant orders', () => {
    const decision = can(R.PRODUCTION, C.VIEW_ORDERS)
    assert.equal(decision.kind, 'allow_within')
    assert.equal(
      decision.kind === 'allow_within' ? decision.scope : null,
      SCOPES.PRODUCTION_RELEVANT_ORDERS_ONLY,
    )
  })

  it('scopes production stock adjustment to consumption', () => {
    // The control that stops a shortage being papered over from the floor.
    const decision = can(R.PRODUCTION, C.ADJUST_STOCK)
    assert.equal(
      decision.kind === 'allow_within' ? decision.scope : null,
      SCOPES.PRODUCTION_CONSUMPTION_ONLY,
    )
  })

  it('caps a manager refund and refuses to name the cap', () => {
    const decision = can(R.MANAGER, C.ISSUE_REFUND)
    assert.equal(
      decision.kind === 'allow_within' ? decision.scope : null,
      SCOPES.CAPPED_BY_AMOUNT,
    )
    // OQ20. The note has to tell the caller that an unset cap is a refusal, not
    // an unlimited one — that is the whole safety of shipping with the figure open.
    assert.match(
      decision.kind === 'allow_within' ? decision.note : '',
      /Refuse the refund if no cap is configured/,
    )
  })

  it('gives the manager the audit log read-only', () => {
    const decision = can(R.MANAGER, C.VIEW_AUDIT_LOG)
    assert.equal(decision.kind === 'allow_within' ? decision.scope : null, SCOPES.READ_ONLY)
  })

  it('carries a usable note on every scoped grant', () => {
    // A scope with no instruction attached gets ignored at the call site, and an
    // ignored scope is an unqualified permission.
    for (const capability of ALL_CAPABILITIES) {
      for (const role of ALL_ADMIN_ROLES) {
        const decision = can(role, capability)
        if (decision.kind !== 'allow_within') continue
        assert.ok(decision.note.length > 40, `${capability} × ${role} has a token note`)
      }
    }
  })
})

describe('§30.1 — least privilege on the way in', () => {
  it('treats a missing, malformed or unknown claim as the least privileged role', () => {
    // OQ12, and the behaviour both admin routes already implement by hand.
    for (const claim of [undefined, null, '', 'superadmin', ['owner'], { role: 'owner' }, 42]) {
      assert.equal(adminRoleFromClaim(claim), LEAST_PRIVILEGED_ROLE)
    }
  })

  it('never lets an array or object claim pass as a role', () => {
    // `['owner']` is the shape a JWT actually arrives in when someone configures
    // the identity provider for multiple roles, and a `typeof === 'string'` check
    // followed by a cast would have let it through.
    assert.equal(isAdminRole(['owner']), false)
    assert.equal(isAdminRole('owner'), true)
  })

  it('denies an unrecognised claim rather than downgrading it, when deciding what it may do', () => {
    // The asymmetry is deliberate: downgrade when deciding *who* someone is,
    // deny when deciding *what they may do*. Downgrading here would hand a
    // malformed claim every capability `staff` happens to hold.
    const decision = canClaim('superadmin', C.VIEW_ORDERS)
    assert.equal(decision.kind, 'deny')
    assert.equal(decision.kind === 'deny' ? decision.code : null, DENIAL_CODES.NOT_AN_ADMIN_ROLE)
    // ...whereas staff, the downgrade target, would have been allowed.
    assert.ok(isPermitted(can(LEAST_PRIVILEGED_ROLE, C.VIEW_ORDERS)))
  })

  it('records the claim as presented in the denial', () => {
    const decision = canClaim(['owner'], C.CHANGE_PRICE)
    assert.match(decision.kind === 'deny' ? decision.message : '', /\["owner"\]/)
  })
})

describe('the two identities that are not staff', () => {
  for (const role of [NON_ADMIN_ROLES.SYSTEM, NON_ADMIN_ROLES.CUSTOMER]) {
    it(`denies \`${role}\` every capability, with its own code`, () => {
      for (const capability of ALL_CAPABILITIES) {
        const decision = can(role, capability)
        assert.equal(decision.kind, 'deny')
        assert.equal(
          decision.kind === 'deny' ? decision.code : null,
          DENIAL_CODES.NOT_AN_ADMIN_ROLE,
          `${role} × ${capability} used the wrong denial code`,
        )
      }
    })
  }

  it('tells a caller who asked about `system` where the answer actually lives', () => {
    // The trap this message exists for: the outbox dispatcher legitimately
    // transitions orders, and someone wiring it through this matrix would break
    // the payment path. Its authority is `allowedActors`, not §8.
    const decision = can(NON_ADMIN_ROLES.SYSTEM, C.TRANSITION_ORDER_STATE)
    assert.match(decision.kind === 'deny' ? decision.message : '', /order-lifecycle/)
  })

  it('distinguishes a non-admin identity from a real denial', () => {
    // §8 wants repeated denials to be a signal. A signal that also fires every
    // time a worker asks the wrong object a question is not a signal.
    assert.notEqual(DENIAL_CODES.NOT_AN_ADMIN_ROLE, DENIAL_CODES.CAPABILITY_NOT_GRANTED)
    const real = can(R.STAFF, C.CHANGE_PRICE)
    assert.equal(real.kind === 'deny' ? real.code : null, DENIAL_CODES.CAPABILITY_NOT_GRANTED)
  })
})

describe('§8 — every denial is auditable', () => {
  it('builds a row carrying the role, capability, code and reason', () => {
    const decision = can(R.STAFF, C.DOWNLOAD_PRODUCTION_ARTEFACT)
    assert.equal(decision.kind, 'deny')
    if (decision.kind !== 'deny') return

    const row = denialAuditRow(decision, {
      actorId: 'usr_01',
      occurredAt: '2026-07-29T10:00:00.000Z',
      entityType: 'order',
      entityId: 'ord_01',
    })

    assert.deepEqual(row, {
      actorId: 'usr_01',
      actorRole: R.STAFF,
      action: 'capability_denied',
      capability: C.DOWNLOAD_PRODUCTION_ARTEFACT,
      code: DENIAL_CODES.CAPABILITY_NOT_GRANTED,
      message: row.message,
      occurredAt: '2026-07-29T10:00:00.000Z',
      entityType: 'order',
      entityId: 'ord_01',
    })
    assert.match(row.message, /§8/)
  })

  it('omits the entity keys rather than writing undefined into them', () => {
    // `exactOptionalPropertyTypes` is on, and a row with `entityId: undefined`
    // serialises to a null column that reads as "we looked and there was none".
    const decision = can(R.PRODUCTION, C.CREATE_DISCOUNT)
    assert.equal(decision.kind, 'deny')
    if (decision.kind !== 'deny') return

    const row = denialAuditRow(decision, { actorId: 'usr_02', occurredAt: '2026-07-29T10:00:00.000Z' })
    assert.equal('entityType' in row, false)
    assert.equal('entityId' in row, false)
  })

  it('never reads the clock', () => {
    // Same rule as the lifecycle machine: a pure decision that stamps its own
    // time cannot be replayed and cannot be tested without freezing time.
    const decision = can(R.STAFF, C.ISSUE_REFUND)
    assert.equal(decision.kind, 'deny')
    if (decision.kind !== 'deny') return
    assert.equal(
      denialAuditRow(decision, { actorId: 'u', occurredAt: '2020-01-01T00:00:00.000Z' }).occurredAt,
      '2020-01-01T00:00:00.000Z',
    )
  })
})

describe('the table is data, and stays data', () => {
  it('is frozen', () => {
    // Not decoration. A permissions grid that a module can mutate at runtime is
    // a permissions grid an imported dependency can mutate at runtime.
    assert.equal(Object.isFrozen(CAPABILITY_MATRIX), true)
    assert.throws(() => {
      // @ts-expect-error — the point of the test is that the type also forbids it.
      CAPABILITY_MATRIX[C.CHANGE_PRICE][R.STAFF] = { kind: 'allow' }
    })
  })

  it('returns the same decision every time for the same question', () => {
    const first: Decision = can(R.MANAGER, C.ISSUE_REFUND)
    const second: Decision = can(R.MANAGER, C.ISSUE_REFUND)
    assert.deepEqual(first, second)
  })

  it('names every capability with a lower_snake_case string identical to its key', () => {
    // These strings end up in audit rows and in the admin UI's disabled-state
    // logic. A key and value that disagree make a grep for either one incomplete.
    for (const [key, value] of Object.entries(C) as [string, Capability][]) {
      assert.equal(value, key.toLowerCase())
      assert.match(value, /^[a-z][a-z_]*$/)
    }
  })
})
