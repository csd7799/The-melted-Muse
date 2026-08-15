import { MedusaError, Modules } from '@medusajs/framework/utils'
import type { ExecArgs } from '@medusajs/framework/types'

import { ALL_ADMIN_ROLES, setAdminRole } from '../lib/admin-roles'

/**
 * Grant a staff role from the command line — roadmap **E8**, §30.1, D6.
 *
 * ```bash
 * npm run role:grant --workspace @tmm/backend -- --email owner@themeltedmuse.com --role owner
 * npm run role:grant --workspace @tmm/backend -- --list
 * ```
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A SCRIPT EXISTS AT ALL
 *
 * §8 grants `MANAGE_USERS_AND_ROLES` to `owner` alone — that is the row holding
 * the whole table up. It also means the **first** owner cannot be granted over
 * HTTP, because nobody holds the capability yet.
 *
 * The two ways out are an environment variable naming a bootstrap superuser, or
 * a script that requires database access. The first is a permanent backdoor in
 * the request path for a one-time need, and it would still be there in year
 * three; the second requires the deploy credentials, which is a much better
 * proxy for "is allowed to do this", and leaves the same audit row the HTTP
 * route does. This is the second.
 *
 * It writes through `setAdminRole`, exactly as the route does. One writer, so
 * the audit row cannot be the thing the second copy forgot.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A user must have signed in at least once: the claim lives on the auth
 * identity, and the identity is created by the first sign-in.
 *
 * @see apps/backend/src/lib/admin-roles.ts
 * @see docs/secrets.md — 2FA, and what is still owner-owned
 */

type UserRow = { id: string; email: string | null }

/** Read `--flag value` out of `process.argv`, because `medusa exec` forwards it verbatim. */
function flagValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined

  const value = process.argv[index + 1]
  return value === undefined || value.startsWith('--') ? undefined : value
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

export default async function grantAdminRole({ container }: ExecArgs): Promise<void> {
  const userService = container.resolve(Modules.USER)
  const users = (await userService.listUsers({}, { take: 500 })) as UserRow[]

  /* ── `--list`: who exists, and what they currently hold ──────────────────── */

  if (hasFlag('list') || (flagValue('email') === undefined && flagValue('user-id') === undefined)) {
    const auth = container.resolve(Modules.AUTH)
    const identities = (await auth.listAuthIdentities({}, { take: 500 })) as {
      app_metadata: Record<string, unknown> | null
    }[]

    const roleByUser = new Map<string, unknown>()
    for (const identity of identities) {
      const userId = identity.app_metadata?.['user_id']
      if (typeof userId === 'string') roleByUser.set(userId, identity.app_metadata?.['role'])
    }

    console.log('\nAdmin users and their §8 role claim:\n')
    for (const user of users) {
      const claim = roleByUser.get(user.id)
      console.log(
        `  ${(user.email ?? '(no email)').padEnd(40)} ${user.id.padEnd(32)} ` +
          // "none" rather than a blank: an unset claim resolves to `staff` at
          // request time (OQ12), and a blank column would read as "no access".
          `${claim === undefined || claim === null ? 'none → staff (OQ12)' : String(claim)}`,
      )
    }

    console.log(
      `\nGrant one with:\n  npm run role:grant --workspace @tmm/backend -- --email <address> --role <${ALL_ADMIN_ROLES.join('|')}>\n`,
    )
    return
  }

  /* ── The grant ──────────────────────────────────────────────────────────── */

  const role = flagValue('role')

  if (role === undefined) {
    // `MedusaError` rather than a bare `Error` even here, where nothing maps it
    // to a status: `setAdminRole` raises the same type for the same class of
    // mistake, so a caller that ever wraps this script gets one shape to handle.
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `--role is required. One of: ${ALL_ADMIN_ROLES.join(', ')}.`,
    )
  }

  const email = flagValue('email')
  const explicitId = flagValue('user-id')

  const user =
    explicitId !== undefined
      ? users.find((candidate) => candidate.id === explicitId)
      : users.find((candidate) => candidate.email?.toLowerCase() === email?.toLowerCase())

  if (user === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No admin user matches ${explicitId !== undefined ? `id \`${explicitId}\`` : `email \`${String(email)}\``}. ` +
        'Run with --list to see who exists.',
    )
  }

  const result = await setAdminRole(container, {
    userId: user.id,
    role,
    // Audited as the platform acting on its own behalf, which is exactly what a
    // deploy-credentialled script is. The audit row records the change; the
    // identity of the person holding the credential is the deploy log's job.
    actorId: 'cli:grant-admin-role',
    actorRole: 'system',
    ip: null,
  })

  console.log(
    `\n${user.email ?? user.id}: ${result.previousRole ?? 'none'} → ${result.role}\n` +
      `  auth identity: ${result.authIdentityId}\n` +
      '  audit_log: admin_role_granted\n\n' +
      'The claim applies to tokens issued from now on; a session already open keeps its previous role\n' +
      'until that token expires (OQ27).\n',
  )
}
