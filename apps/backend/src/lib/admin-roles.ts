import type { MedusaContainer } from '@medusajs/framework/types'
import { MedusaError, Modules } from '@medusajs/framework/utils'
import { ADMIN_ROLES, ALL_ADMIN_ROLES, isAdminRole, type AdminRole } from '@tmm/rbac'

import { ROLE_CLAIM } from './admin-guard'
import { COMPLIANCE_MODULE } from '../modules/compliance'
import type ComplianceModuleService from '../modules/compliance/service'

/**
 * Granting a role — roadmap **E8**, `DECISIONS.md` **D6**, §30.1.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE WRITER, TWO DOORS
 *
 * A role can be granted from the admin (`POST /admin/users/:id/role`, owner
 * only) and from the command line (`npm run role:grant --workspace @tmm/backend`).
 * They call this function; neither reimplements it.
 *
 * That matters more than it looks. The write is three things at once — locate
 * the identity, change the claim, record who did it — and a second copy would
 * get the third one wrong first. §30.1 lists role changes among the events that
 * must be audited, and an unaudited privilege grant is the single hardest thing
 * to reconstruct after an incident.
 *
 * THE COMMAND LINE EXISTS BECAUSE OF THE BOOTSTRAP.
 *
 * `MANAGE_USERS_AND_ROLES` is owner-only — that is what stops any other role
 * granting itself the rest of §8's table. Which means the *first* owner cannot
 * be granted through the HTTP route, because nobody holds the capability yet.
 * The alternatives are an environment variable naming a bootstrap superuser (a
 * permanent backdoor in the request path, for a one-time need) or a script that
 * requires database access and leaves an audit row. This is the second.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS DOES NOT DO — and it is a real gap, recorded rather than hidden.
 *
 * `TECHNICAL_ARCHITECTURE.md` §7 says "sessions are revoked immediately on role
 * removal". Changing the claim here changes what the *next* token carries; a JWT
 * already in a browser keeps the old role until it expires. Closing that needs a
 * token denylist or short-lived tokens with a revocation check, and both are
 * infrastructure decisions rather than code ones. Tracked as **OQ27**.
 *
 * @see packages/rbac — what each role may then do
 * @see apps/backend/src/lib/admin-guard.ts — where the claim is read
 */

/** What one auth identity looks like to this file. */
type AuthIdentityRow = {
  id: string
  app_metadata: Record<string, unknown> | null
}

export interface RoleGrantResult {
  readonly authIdentityId: string
  readonly userId: string
  readonly previousRole: AdminRole | null
  readonly role: AdminRole
}

export interface RoleGrantInput {
  readonly userId: string
  readonly role: string
  /** Who is granting. `system` for the bootstrap script — audited as such. */
  readonly actorId: string
  readonly actorRole: AdminRole | 'system'
  readonly ip?: string | null
}

/**
 * Point the claim at a new role, and record that it happened.
 *
 * Returns the previous role so the caller can say "manager → owner" rather than
 * "owner", which is the difference between a log line somebody can act on and
 * one they have to go and diff.
 */
export async function setAdminRole(
  container: MedusaContainer,
  input: RoleGrantInput,
): Promise<RoleGrantResult> {
  if (!isAdminRole(input.role)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`${input.role}\` is not a staff role. Valid roles are: ${ALL_ADMIN_ROLES.join(', ')}.`,
    )
  }

  const auth = container.resolve(Modules.AUTH)
  const identity = await findAuthIdentity(auth, input.userId)

  const metadata = identity.app_metadata ?? {}
  const previous = metadata[ROLE_CLAIM]
  const previousRole = isAdminRole(previous) ? previous : null

  await auth.updateAuthIdentities({
    id: identity.id,
    app_metadata: { ...metadata, [ROLE_CLAIM]: input.role },
  })

  /* §30.1 — a privilege change is an audited event. Written after the change
   * rather than before, so a row exists only for a grant that actually landed;
   * the opposite order records intentions, and an audit log of intentions is
   * one nobody can rely on. */
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
  const occurredAt = new Date()

  await compliance.createAuditLogs({
    actor_id: input.actorId,
    actor_role: input.actorRole,
    action: 'admin_role_granted',
    entity_type: 'admin_user',
    entity_id: input.userId,
    before: { role: previousRole },
    after: { role: input.role, auth_identity_id: identity.id },
    ip: input.ip ?? null,
    occurred_at: occurredAt,
  })

  return {
    authIdentityId: identity.id,
    userId: input.userId,
    previousRole,
    role: input.role,
  }
}

/**
 * Find the auth identity that belongs to an admin user.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS LISTS AND FILTERS IN MEMORY
 *
 * `user_id` lives inside `app_metadata`, which is a JSON column, so it is not a
 * first-class filter. Listing and filtering here is honest about that.
 *
 * It is also safe *at this scale and only at this scale*: the set being scanned
 * is the shop's staff accounts — §21.5 describes an owner, a manager, some
 * fulfilment staff and a production floor, which is single figures. The `take`
 * below is what turns "this assumption stopped being true" into a clear error
 * rather than into a slow page, and the message says what to do about it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const MAX_ADMIN_IDENTITIES = 500

async function findAuthIdentity(
  auth: { listAuthIdentities: (filters?: unknown, config?: unknown) => Promise<unknown[]> },
  userId: string,
): Promise<AuthIdentityRow> {
  const identities = (await auth.listAuthIdentities(
    {},
    { take: MAX_ADMIN_IDENTITIES },
  )) as AuthIdentityRow[]

  if (identities.length >= MAX_ADMIN_IDENTITIES) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `More than ${String(MAX_ADMIN_IDENTITIES)} auth identities exist, so scanning them to find one user is no longer ` +
        'appropriate. Move the role claim to a queryable column, or filter by provider identity, before granting more roles.',
    )
  }

  const identity = identities.find((candidate) => candidate.app_metadata?.['user_id'] === userId)

  if (identity === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No auth identity is linked to user \`${userId}\`. A role claim lives on the identity (D6), so the user must ` +
        'have signed in at least once before a role can be granted to them.',
    )
  }

  return identity
}

/** Re-exported so callers do not need a second import to name a role. */
export { ADMIN_ROLES, ALL_ADMIN_ROLES, isAdminRole, type AdminRole }
