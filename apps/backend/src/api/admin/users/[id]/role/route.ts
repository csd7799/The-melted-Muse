import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import { ALL_ADMIN_ROLES } from '@tmm/rbac'

import { CAPABILITIES, ipOf, requireCapability } from '../../../../../lib/admin-guard'
import { setAdminRole } from '../../../../../lib/admin-roles'

/**
 * `POST /admin/users/:id/role` — grant a staff role (roadmap E8, §30.1, D6).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * OWNER ONLY, AND THAT IS WHAT HOLDS THE REST OF §8 UP
 *
 * `MANAGE_USERS_AND_ROLES` is granted to `owner` and denied to the other three.
 * `packages/rbac/src/matrix.ts` says why in one line: it "is what stops any
 * other role granting itself the rest of this table". Every other permission in
 * the system is only as strong as this one endpoint's check.
 *
 * A manager who could grant roles would hold, transitively, `owner` — including
 * uncapped refunds and DSAR exports, neither of which §8 grants them directly.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THE BOOTSTRAP IS NOT HERE. The first owner cannot be granted through this
 * route, because until they exist nobody holds the capability. That is
 * `src/scripts/grant-admin-role.ts`, which needs database access rather than a
 * session — see `src/lib/admin-roles.ts` for why an environment-variable
 * superuser was rejected.
 *
 * @see apps/backend/src/lib/admin-roles.ts — the single writer, and the audit row
 */

type Body = { role?: unknown }

export async function POST(
  req: AuthenticatedMedusaRequest<Body>,
  res: MedusaResponse,
): Promise<void> {
  const userId = req.params['id']
  if (userId === undefined) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'User id is required.')
  }

  const actor = await requireCapability(req, res, CAPABILITIES.MANAGE_USERS_AND_ROLES)
  if (actor === null) return

  const role = req.body?.role

  if (typeof role !== 'string') {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `\`role\` must be one of: ${ALL_ADMIN_ROLES.join(', ')}.`,
    )
  }

  /* Self-demotion is refused.
   *
   * Not paternalism — a single-owner shop (§21.5 describes exactly one) whose
   * owner demotes themselves has nobody left who can grant the role back, and
   * the recovery is the command-line script and database access. Refusing here
   * costs an owner one extra step in the rare case they genuinely want it; the
   * alternative costs them their admin. */
  if (userId === actor.id && role !== actor.role) {
    res.status(409).json({
      code: 'cannot_change_own_role',
      message:
        'An owner may not change their own role. If this shop needs a second owner, grant it to them ' +
        'first; if you are stepping down, the incoming owner performs the change.',
      request_id: req.requestId,
    })
    return
  }

  const result = await setAdminRole(req.scope, {
    userId,
    role,
    actorId: actor.id,
    actorRole: actor.role,
    ip: ipOf(req),
  })

  res.json({
    user_id: result.userId,
    previous_role: result.previousRole,
    role: result.role,

    /**
     * §7 says sessions are revoked immediately on role removal. They are not,
     * yet — a token already issued keeps the old claim until it expires. Said
     * out loud in the response rather than left for somebody to discover, so an
     * owner demoting an account knows to expect a window. Tracked as OQ27.
     */
    note:
      'The new role applies to tokens issued from now on. A session already open keeps its previous ' +
      'claim until the token expires (OQ27).',
  })
}
