import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import {
  ADMIN_ROLES,
  CAPABILITIES,
  DENIAL_CODES,
  LEAST_PRIVILEGED_ROLE,
  SCOPES,
  adminRoleFromClaim,
  can,
  canClaim,
  denialAuditRow,
  isAdminRole,
  type AdminRole,
  type Capability,
  type Decision,
} from '@tmm/rbac'

import { COMPLIANCE_MODULE } from '../modules/compliance'
import type ComplianceModuleService from '../modules/compliance/service'

/**
 * The admin authorisation gate — roadmap **E8**, TECHNICAL_ARCHITECTURE.md §8,
 * §30.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * §8: "PERMISSIONS ARE CAPABILITY-BASED, CHECKED SERVER-SIDE ON EVERY REQUEST;
 * THE UI HIDES WHAT A ROLE CANNOT DO AS A COURTESY, NEVER AS THE CONTROL."
 *
 * `@tmm/rbac` holds the fourteen-row grid and answers what a role may do. It
 * writes nothing and knows nothing about HTTP. This file is the other half: it
 * turns a request into a role, asks the grid, **writes the denial to the audit
 * log**, and sends the refusal.
 *
 * The audit write is not optional decoration. §8's own sentence is "every
 * capability check writes a denial to the audit log, because repeated denials
 * are a signal" — one denial is a mis-click, forty in an hour is either a
 * misconfigured account or somebody trying doors, and neither is visible if the
 * refusal is only an HTTP status.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THREE DISTINCT ANSWERS TO "WHO IS THIS", AND THEY ARE NOT THE SAME
 *
 *   1. **No role claim at all** — absent, or an explicit `null`, which are
 *      indistinguishable after one JSON round-trip — → `staff`, the least
 *      privileged role. This is
 *      OQ12's ruling and it is deliberately *not* a refusal: an account whose
 *      claim has not been provisioned yet should be able to look at an order
 *      while somebody fixes the claim. The failure mode of the opposite default
 *      is a junior account starting production runs.
 *   2. **A claim that is present but not one of the four** → refused, and the
 *      claim is recorded as presented. A malformed claim must not inherit
 *      whatever `staff` happens to hold; `@tmm/rbac`'s `canClaim` draws exactly
 *      this line and this file is the reason it exists.
 *   3. **A recognised claim** → that role, and §8's grid decides.
 *
 * @see packages/rbac — the matrix, and why `can()` does not return a boolean
 * @see docs/archive/OPEN_QUESTIONS.md OQ12
 * @see docs/secrets.md — 2FA
 */

/* ========================================================================== *
 * THE CLAIMS THIS FILE READS
 * ========================================================================== */

/**
 * Where the role lives on the identity.
 *
 * `DECISIONS.md` D6 puts §30.1's four roles on the identity provider as claims,
 * so this is a read and never a write. `src/scripts/grant-admin-role.ts` is the
 * one thing in this repository that sets it, and `POST /admin/users/:id/role`
 * is the one HTTP route that does — owner only, by the grid below.
 */
export const ROLE_CLAIM = 'role'

/**
 * The marker an identity carries once its second factor has been satisfied.
 *
 * §30.1 makes TOTP mandatory on every admin account and
 * `TECHNICAL_ARCHITECTURE.md` §7 restates it: "email + password **plus mandatory
 * TOTP 2FA**". The auth provider owns enrolment and verification; this file owns
 * the consequence, which is that a request whose identity does not carry this
 * marker does not reach a handler.
 *
 * **The absence of the claim is a refusal, not a pass.** That is the whole
 * value of enforcing it here rather than trusting the login screen: a token
 * minted by a path that skipped the second factor is exactly the token this
 * check exists to stop, and treating "no marker" as "probably fine" would let
 * it through.
 */
export const MFA_CLAIM = 'mfa_verified'

/* ========================================================================== *
 * 2FA ENFORCEMENT
 * ========================================================================== */

/**
 * Is the second factor enforced in this environment?
 *
 * **Defaults to ON in production and OFF elsewhere**, and the asymmetry is the
 * same one `src/api/middlewares.ts` makes about the rate limiter, for the same
 * reason. A developer running `npm run dev` has no identity provider issuing MFA
 * claims and should get a working admin; a deployed instance silently accepting
 * single-factor admin sessions because one environment variable was unset is
 * precisely the failure §30.1 exists to prevent, and it is invisible until
 * somebody finds it.
 *
 * `ADMIN_2FA_ENFORCED` overrides in both directions, so a staging environment
 * can rehearse enforcement before production depends on it — §17.1 lists 2FA
 * enforcement as a property of the environment, not of the code.
 */
export function twoFactorEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  const setting = env['ADMIN_2FA_ENFORCED']

  if (setting === 'true') return true
  if (setting === 'false') return false

  return env['NODE_ENV'] === 'production'
}

/* ========================================================================== *
 * READING THE REQUEST
 * ========================================================================== */

type AppMetadata = Record<string, unknown>

function appMetadataOf(req: AuthenticatedMedusaRequest): AppMetadata {
  const metadata = req.auth_context?.app_metadata as AppMetadata | undefined
  return metadata ?? {}
}

/** The role claim exactly as presented, for the audit row. May be anything. */
export function rawRoleClaim(req: AuthenticatedMedusaRequest): unknown {
  return appMetadataOf(req)[ROLE_CLAIM]
}

/**
 * Who this request is, for the purpose of *recording what happened*.
 *
 * Never throws and never refuses — an unrecognised claim resolves to
 * `LEAST_PRIVILEGED_ROLE` so that the audit row has a role to carry even when
 * the authorisation decision below is a denial.
 */
export function adminRoleOf(req: AuthenticatedMedusaRequest): AdminRole {
  return adminRoleFromClaim(rawRoleClaim(req))
}

/** The actor id an audit row is written against. */
export function actorIdOf(req: AuthenticatedMedusaRequest): string {
  return req.auth_context?.actor_id ?? 'unknown'
}

/**
 * The source address, as evidence rather than as a parsed type.
 *
 * A comma-separated forwarding chain is kept whole: parsing it into "the real
 * client IP" here would discard the evidence that there were three hops, which
 * is the part that matters when the row is read after an incident.
 */
export function ipOf(req: AuthenticatedMedusaRequest): string | null {
  const forwarded = req.headers['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
  return value ?? req.socket.remoteAddress ?? null
}

/* ========================================================================== *
 * THE GATE
 * ========================================================================== */

/** What a handler gets once it is allowed to run. */
export interface AdminActor {
  readonly id: string
  readonly role: AdminRole

  /**
   * §8's answer in full, scope included.
   *
   * Handed to the handler rather than reduced to a boolean because four cells of
   * the grid are *qualified* — "production-relevant only", "pack/ship",
   * "production consumption only", "capped" — and a boolean has nowhere to put
   * the qualifier. A handler that ignores `decision.scope` has to ignore it
   * visibly. See `packages/rbac/src/can.ts`.
   */
  readonly decision: Decision
}

/**
 * Refuse, audit the refusal, and tell the caller why.
 *
 * The audit write is deliberately **awaited before the response is sent**. A
 * fire-and-forget write would make the signal §8 asks for the first thing lost
 * under load, which is the moment it is worth most.
 */
async function refuse(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  input: {
    status: number
    code: string
    message: string
    capability: Capability
    decision: Extract<Decision, { kind: 'deny' }>
  },
): Promise<null> {
  const compliance: ComplianceModuleService = req.scope.resolve(COMPLIANCE_MODULE)
  const occurredAt = new Date()

  const row = denialAuditRow(input.decision, {
    actorId: actorIdOf(req),
    occurredAt: occurredAt.toISOString(),
    entityType: 'admin_request',
    entityId: req.path,
  })

  await compliance.createAuditLogs({
    actor_id: row.actorId,
    // The audit table's enum holds the six §21.5 actors. A denial whose role is
    // `unknown` — an unrecognised claim — has no enum member, so it is recorded
    // under the least privileged role and the claim as presented goes in
    // `after`. Losing the row entirely to a constraint violation would be the
    // worst possible outcome for the one write §8 says must always happen.
    actor_role: isAdminRole(row.actorRole) ? row.actorRole : LEAST_PRIVILEGED_ROLE,
    action: row.action,
    entity_type: row.entityType ?? 'admin_request',
    entity_id: row.entityId ?? req.path,
    before: null,
    after: {
      capability: row.capability,
      code: row.code,
      message: row.message,
      method: req.method,
      // What was actually presented, so "which account is failing" is answerable
      // without reading the identity provider's own logs.
      role_claim_presented: JSON.stringify(rawRoleClaim(req)),
    },
    ip: ipOf(req),
    occurred_at: occurredAt,
  })

  res.status(input.status).json({
    code: input.code,
    message: input.message,
    request_id: req.requestId,
  })

  return null
}

/**
 * The gate every custom admin route opens with.
 *
 * ```ts
 * const actor = await requireCapability(req, res, CAPABILITIES.VIEW_ORDERS)
 * if (actor === null) return          // already refused, already audited
 * ```
 *
 * Returning `null` rather than throwing is deliberate. A thrown error would be
 * converted to a response by Medusa's error middleware, which knows nothing
 * about writing an audit row — so the refusal would be correct and invisible.
 * The `null` return makes the handler's early exit explicit at the call site,
 * and an author who forgets it gets a type error on `actor.role` rather than a
 * silently unauthorised handler.
 *
 * Order of checks: **second factor first, then capability.** A single-factor
 * session should be told it is single-factor whatever it was asking for, and
 * telling it "you may not do that" instead would send an admin looking for a
 * permissions problem they do not have.
 */
export async function requireCapability(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  capability: Capability,
): Promise<AdminActor | null> {
  /* ── The second factor (§30.1, §7) ──────────────────────────────────────── */

  if (twoFactorEnforced() && appMetadataOf(req)[MFA_CLAIM] !== true) {
    return refuse(req, res, {
      status: 403,
      code: 'two_factor_required',
      message:
        'This admin session has not satisfied the second factor. §30.1 makes TOTP mandatory on every ' +
        'admin account. Enrol and re-authenticate; if this is a local environment, `ADMIN_2FA_ENFORCED=false` ' +
        'turns enforcement off for development only.',
      capability,
      decision: {
        kind: 'deny',
        role: adminRoleOf(req),
        capability,
        code: DENIAL_CODES.NOT_AN_ADMIN_ROLE,
        message: `Second factor not satisfied (claim \`${MFA_CLAIM}\` absent or not true).`,
      },
    })
  }

  /* ── The claim (§30.1 least privilege, OQ12) ────────────────────────────── */

  const claim = rawRoleClaim(req)

  // Present but unrecognised is a refusal; absent is a downgrade. The two are
  // different facts and `@tmm/rbac` draws the line — see the header.
  const decision: Decision =
    claim === undefined || claim === null
      ? can(LEAST_PRIVILEGED_ROLE, capability)
      : canClaim(claim, capability)

  if (decision.kind === 'deny') {
    return refuse(req, res, {
      status: 403,
      code: 'capability_not_granted',
      message: decision.message,
      capability,
      decision,
    })
  }

  return {
    id: actorIdOf(req),
    role: decision.role,
    decision,
  }
}

/* ========================================================================== *
 * SCOPES
 *
 * §8's grid is not binary, and the four qualified cells are the most valuable
 * text in the table. These helpers exist so a handler applies a scope by asking
 * rather than by remembering.
 * ========================================================================== */

/**
 * True when this actor may only see orders they have production work on.
 *
 * §8: view orders "(production-relevant only)". §19's data minimisation applies
 * to staff as well as to third parties — the production floor sees the work, not
 * the money.
 */
export function isProductionScoped(actor: AdminActor): boolean {
  return (
    actor.decision.kind === 'allow_within' &&
    actor.decision.scope === SCOPES.PRODUCTION_RELEVANT_ORDERS_ONLY
  )
}

/**
 * States the production floor has legitimate work in.
 *
 * Deliberately narrow, and derived from what production actually *does* rather
 * than from what is convenient: the floor makes things and checks them. An order
 * that has not been approved for production is not production-relevant, and an
 * order that has shipped is finished.
 */
export const PRODUCTION_RELEVANT_STATES: readonly string[] = Object.freeze([
  'proof_approved',
  'in_production',
  'remake',
  'ready_to_pack',
])

/**
 * Whether this actor sees money at all.
 *
 * Used by the report and dashboard routes to blank revenue rather than to refuse
 * the whole screen: a production lead looking at the despatch count should not
 * be met with a 403 because the same page also carries a revenue tile.
 */
export function maySeeRevenue(role: AdminRole): boolean {
  return role === ADMIN_ROLES.OWNER || role === ADMIN_ROLES.MANAGER
}

export { CAPABILITIES }
