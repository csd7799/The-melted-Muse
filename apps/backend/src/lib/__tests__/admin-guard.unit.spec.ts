import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ADMIN_ROLES, CAPABILITIES } from '@tmm/rbac'

import { COMPLIANCE_MODULE } from '../../modules/compliance'
import {
  MFA_CLAIM,
  PRODUCTION_RELEVANT_STATES,
  ROLE_CLAIM,
  isProductionScoped,
  maySeeRevenue,
  requireCapability,
  twoFactorEnforced,
} from '../admin-guard'

/**
 * The admin authorisation gate — roadmap **E8**, §8, §30.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS AND IS NOT UNDER TEST HERE
 *
 * §8's capability grid is not. It lives in `@tmm/rbac`, has no dependencies, and
 * all fifty-six of its cells are exhausted by that package's own suite.
 * Re-asserting its rulings through a request object would produce slower tests
 * that fail in two places for one cause.
 *
 * What is under test is everything this file decides *around* the grid, and
 * every one of those is a place where a correct grid still produces an insecure
 * system:
 *
 *   - **the denial is audited** — §8's "every capability check writes a denial
 *     to the audit log, because repeated denials are a signal". A refusal that
 *     is only an HTTP status is a refusal nobody can count;
 *   - **the second factor is checked before the capability**, and its absence
 *     is a refusal rather than a pass (§30.1, §7);
 *   - **a missing claim is a downgrade and a malformed claim is a refusal** —
 *     two different facts that the obvious implementation conflates (OQ12);
 *   - **enforcement defaults to on in production**, which is the setting nobody
 *     will notice is wrong until it matters.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see apps/backend/src/lib/admin-guard.ts
 * @see packages/rbac/src/rbac.test.ts — the grid's own suite
 */

interface Harness {
  req: AuthenticatedMedusaRequest
  res: MedusaResponse
  sent: { status?: number; body?: Record<string, unknown> }
  /** Every audit row written. §8 requires exactly one per denial and none per allow. */
  auditRows: Record<string, unknown>[]
}

function harness(options: {
  /** The `role` claim. `undefined` simulates an account that has none. */
  role?: unknown
  /** The MFA marker. `undefined` simulates a session that never presented one. */
  mfa?: unknown
  actorId?: string
  path?: string
} = {}): Harness {
  const auditRows: Record<string, unknown>[] = []
  const sent: { status?: number; body?: Record<string, unknown> } = {}

  const res = {
    status(code: number) {
      sent.status = code
      return res
    },
    json(body: Record<string, unknown>) {
      sent.body = body
      return res
    },
  }

  const appMetadata: Record<string, unknown> = {}
  if (options.role !== undefined) appMetadata[ROLE_CLAIM] = options.role
  if (options.mfa !== undefined) appMetadata[MFA_CLAIM] = options.mfa

  const req = {
    method: 'GET',
    path: options.path ?? '/admin/order-lifecycle',
    requestId: 'req_test',
    headers: {},
    socket: { remoteAddress: '10.0.0.1' },
    auth_context: {
      actor_id: options.actorId ?? 'user_1',
      app_metadata: appMetadata,
    },
    scope: {
      resolve: (key: string) => {
        if (key === COMPLIANCE_MODULE) {
          return {
            createAuditLogs: async (row: Record<string, unknown>) => {
              auditRows.push(row)
            },
          }
        }
        throw new Error(`unexpected resolve(${key})`)
      },
    },
  } as unknown as AuthenticatedMedusaRequest

  return { req, res: res as unknown as MedusaResponse, sent, auditRows }
}

/** Run a block with `ADMIN_2FA_ENFORCED` and `NODE_ENV` set, then put them back. */
async function withEnv(
  vars: Record<string, string | undefined>,
  run: () => Promise<void>,
): Promise<void> {
  const previous: Record<string, string | undefined> = {}

  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }

  try {
    await run()
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

describe('§30.1 — the second factor is mandatory, and its absence is a refusal', () => {
  it('refuses a session carrying no MFA marker when enforcement is on', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'true' }, async () => {
      const h = harness({ role: ADMIN_ROLES.OWNER })

      const actor = await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      // An owner. The most privileged role in the system, refused — because the
      // token might have been minted by a path that skipped the second factor,
      // and that is the exact token this check exists to stop.
      expect(actor).toBeNull()
      expect(h.sent.status).toBe(403)
      expect(h.sent.body?.['code']).toBe('two_factor_required')
    })
  })

  it('is checked before the capability, so a single-factor session is told so', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'true' }, async () => {
      // A production account asking for something §8 denies it outright. If the
      // capability were checked first it would be told "you may not do that",
      // and it would go looking for a permissions problem it does not have.
      const h = harness({ role: ADMIN_ROLES.PRODUCTION })

      await requireCapability(h.req, h.res, CAPABILITIES.CHANGE_PRICE)

      expect(h.sent.body?.['code']).toBe('two_factor_required')
    })
  })

  it('lets a satisfied session through', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'true' }, async () => {
      const h = harness({ role: ADMIN_ROLES.OWNER, mfa: true })

      const actor = await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      expect(actor?.role).toBe(ADMIN_ROLES.OWNER)
      expect(h.sent.status).toBeUndefined()
    })
  })

  it('accepts only a literal `true`, not a truthy string', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'true' }, async () => {
      // A provider that writes `"false"` into the claim would otherwise satisfy
      // the second factor, because every non-empty string is truthy.
      const h = harness({ role: ADMIN_ROLES.OWNER, mfa: 'false' })

      expect(await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)).toBeNull()
      expect(h.sent.body?.['code']).toBe('two_factor_required')
    })
  })

  it('does not enforce in development, so a local admin still works', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: undefined, NODE_ENV: 'development' }, async () => {
      const h = harness({ role: ADMIN_ROLES.OWNER })

      expect((await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS))?.role).toBe(
        ADMIN_ROLES.OWNER,
      )
    })
  })
})

describe('the enforcement default', () => {
  it('is ON in production when nothing is set', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: undefined, NODE_ENV: 'production' }, async () => {
      // The failure this guards is silent: a deployed instance accepting
      // single-factor admin sessions because one variable was never set.
      expect(twoFactorEnforced({ NODE_ENV: 'production' })).toBe(true)
    })
  })

  it('is OFF elsewhere when nothing is set', () => {
    expect(twoFactorEnforced({ NODE_ENV: 'development' })).toBe(false)
    expect(twoFactorEnforced({})).toBe(false)
  })

  it('can be forced in either direction, so staging can rehearse it', () => {
    expect(twoFactorEnforced({ NODE_ENV: 'development', ADMIN_2FA_ENFORCED: 'true' })).toBe(true)
    expect(twoFactorEnforced({ NODE_ENV: 'production', ADMIN_2FA_ENFORCED: 'false' })).toBe(false)
  })
})

describe('OQ12 — a missing claim is a downgrade, a malformed claim is a refusal', () => {
  it('treats an account with no claim as staff, not as locked out', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({})

      const actor = await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      // §30.1 least privilege arrived at by default rather than by
      // configuration. The failure mode of the opposite default is a junior
      // account starting production runs.
      expect(actor?.role).toBe(ADMIN_ROLES.STAFF)
    })
  })

  it('still denies that account anything staff may not do', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({})

      expect(await requireCapability(h.req, h.res, CAPABILITIES.CHANGE_PRICE)).toBeNull()
      expect(h.sent.status).toBe(403)
    })
  })

  it('refuses a claim that is present but not one of the four', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      // The failure this guards: a malformed claim inheriting whatever `staff`
      // happens to hold. `['owner']` is not `'owner'` and must not pass either.
      for (const claim of ['superuser', '', ['owner'], 42]) {
        const h = harness({ role: claim })
        expect(await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)).toBeNull()
      }
    })
  })

  it('reads an explicit `null` as absent rather than as malformed', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      // `app_metadata` is JSON off an identity provider, and a field that was
      // never set arrives as `null` as often as it arrives missing — the two are
      // indistinguishable after one round-trip. Treating `null` as a malformed
      // claim would lock out every account the provider serialises that way,
      // which is a lockout caused by a serialiser rather than by a policy.
      const h = harness({ role: null })

      expect((await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS))?.role).toBe(
        ADMIN_ROLES.STAFF,
      )
      expect(h.auditRows).toHaveLength(0)
    })
  })

  it('records the claim as presented, so "which account is failing" is answerable', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: 'superuser' })

      await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      expect(h.auditRows[0]?.['after']).toMatchObject({
        role_claim_presented: '"superuser"',
      })
    })
  })
})

describe('§8 — every denial writes an audit row, because repeated denials are a signal', () => {
  it('writes exactly one row per refusal', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: ADMIN_ROLES.STAFF })

      await requireCapability(h.req, h.res, CAPABILITIES.CHANGE_PRICE)

      expect(h.auditRows).toHaveLength(1)
      expect(h.auditRows[0]).toMatchObject({
        actor_id: 'user_1',
        actor_role: ADMIN_ROLES.STAFF,
        action: 'capability_denied',
        entity_type: 'admin_request',
      })
      expect(h.auditRows[0]?.['after']).toMatchObject({
        capability: CAPABILITIES.CHANGE_PRICE,
      })
    })
  })

  it('writes none when the request is allowed', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: ADMIN_ROLES.MANAGER })

      await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      // An audit row per successful admin read would drown the signal §8 wants.
      expect(h.auditRows).toHaveLength(0)
    })
  })

  it('records the path that was refused, not just the capability', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: ADMIN_ROLES.STAFF, path: '/admin/reports/revenue-by-category' })

      await requireCapability(h.req, h.res, CAPABILITIES.ISSUE_REFUND)

      expect(h.auditRows[0]?.['entity_id']).toBe('/admin/reports/revenue-by-category')
    })
  })

  it('never loses the row to an enum it cannot satisfy', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      // A denial whose role is `unknown` has no member in audit_log's actor_role
      // enum. Losing the row to a constraint violation would be the worst
      // possible outcome for the one write §8 says must always happen.
      const h = harness({ role: 'superuser' })

      await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      expect(h.auditRows).toHaveLength(1)
      expect(h.auditRows[0]?.['actor_role']).toBe(ADMIN_ROLES.STAFF)
    })
  })
})

describe('§8 scopes are carried to the handler, not flattened to a boolean', () => {
  it('marks a production account as production-scoped', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: ADMIN_ROLES.PRODUCTION })

      const actor = await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      // §8's cell reads "✅ (production-relevant only)". A boolean would have
      // dropped the qualifier, and the qualifier is the control.
      expect(actor).not.toBeNull()
      expect(isProductionScoped(actor!)).toBe(true)
    })
  })

  it('does not scope a manager', async () => {
    await withEnv({ ADMIN_2FA_ENFORCED: 'false' }, async () => {
      const h = harness({ role: ADMIN_ROLES.MANAGER })
      const actor = await requireCapability(h.req, h.res, CAPABILITIES.VIEW_ORDERS)

      expect(isProductionScoped(actor!)).toBe(false)
    })
  })

  it('keeps the production state set to work the floor actually does', () => {
    // Narrow on purpose: the floor makes things and checks them. An order not
    // yet approved for production is not production-relevant, and a shipped one
    // is finished.
    expect([...PRODUCTION_RELEVANT_STATES].sort()).toEqual(
      ['in_production', 'proof_approved', 'ready_to_pack', 'remake'].sort(),
    )
  })
})

describe('who sees money', () => {
  it('is owner and manager only (§8, §19)', () => {
    expect(maySeeRevenue(ADMIN_ROLES.OWNER)).toBe(true)
    expect(maySeeRevenue(ADMIN_ROLES.MANAGER)).toBe(true)
    expect(maySeeRevenue(ADMIN_ROLES.STAFF)).toBe(false)
    expect(maySeeRevenue(ADMIN_ROLES.PRODUCTION)).toBe(false)
  })
})
