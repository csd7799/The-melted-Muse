/**
 * The Melted Muse — Roles
 *
 * §21.5 and §30.1 name four staff roles. TECHNICAL_ARCHITECTURE.md §8 turns them
 * into a capability matrix. This file holds the roles; `matrix.ts` holds the grid.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NOT `ActorRole` FROM `@tmm/order-lifecycle`
 *
 * That union has six members, because the lifecycle machine has to name everyone
 * who can *cause* a transition — including `system` (webhooks, the outbox
 * dispatcher) and `customer` (a signed proof link, D6). Neither of those is a
 * staff identity and neither holds a §8 capability.
 *
 * Folding all six into one union would let `can('system', CHANGE_PRICE)` be a
 * sensible-looking question, and the first person to wire a webhook through this
 * matrix would find the answer surprising. So the four staff roles are their own
 * union, the two machine-and-buyer identities are named separately, and
 * `lifecycle-parity.test.ts` asserts at compile time that this file's roles are a
 * subset of the machine's — the two cannot drift, but they also cannot be
 * mistaken for each other.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §8
 * @see Website Planning Document v6.0 §21.5, §30.1
 * @see DECISIONS.md D6
 */

/**
 * The four staff roles of §8, ordered least to most privileged as a reading
 * convenience only. Nothing in this package derives authority from the order —
 * §8's grid is not a ladder (`production` may download a print file and
 * `staff` may not), so a numeric rank would be wrong for four of the fourteen
 * rows and is deliberately absent.
 */
export const ADMIN_ROLES = {
  /** Warehouse and production floor. Sees the work, not the money. */
  PRODUCTION: 'production',
  /** Fulfilment and customer service. §21.5's worked example: packs orders, cannot change prices. */
  STAFF: 'staff',
  /** Runs the shop day to day. Everything except users, DSAR exports and uncapped refunds. */
  MANAGER: 'manager',
  /** The account holder. The only role that can grant a role. */
  OWNER: 'owner',
} as const

export type AdminRole = (typeof ADMIN_ROLES)[keyof typeof ADMIN_ROLES]

export const ALL_ADMIN_ROLES: readonly AdminRole[] = Object.freeze([
  ADMIN_ROLES.PRODUCTION,
  ADMIN_ROLES.STAFF,
  ADMIN_ROLES.MANAGER,
  ADMIN_ROLES.OWNER,
])

/**
 * Identities that exist in the lifecycle machine but hold no §8 capability.
 *
 * They are named here rather than omitted so that `can()` can give them a
 * specific, honest answer instead of falling through to "unknown role". A
 * `system` denial is not a security event; it means the caller asked the wrong
 * question, and the message says so.
 */
export const NON_ADMIN_ROLES = {
  /** The platform: webhooks, schedulers, the outbox dispatcher. */
  SYSTEM: 'system',
  /** The buyer, through the storefront or a signed proof link — no session (D6, §14.5). */
  CUSTOMER: 'customer',
} as const

export type NonAdminRole = (typeof NON_ADMIN_ROLES)[keyof typeof NON_ADMIN_ROLES]

/** Every identity the platform recognises. The input type of `can()`. */
export type AnyRole = AdminRole | NonAdminRole

/**
 * §30.1 least privilege, and OQ12: a user whose role claim is missing,
 * unrecognised or the wrong shape is treated as this role — never as `owner`,
 * and never rejected outright, because a fulfilment account with a broken claim
 * should still be able to look at an order while someone fixes the claim.
 *
 * Both admin routes written so far already default to `staff` for exactly this
 * reason; exporting the constant is what stops the third one choosing
 * differently.
 */
export const LEAST_PRIVILEGED_ROLE: AdminRole = ADMIN_ROLES.STAFF

const ADMIN_ROLE_VALUES: ReadonlySet<string> = new Set(ALL_ADMIN_ROLES)

/**
 * Narrow an unverified claim to an `AdminRole`.
 *
 * Takes `unknown` on purpose: the value comes off a JWT's `app_metadata`, which
 * is whatever the identity provider put there. `['owner']` is not `'owner'` and
 * must not pass, so the check is membership of the frozen set rather than a
 * `typeof` test followed by a cast.
 */
export function isAdminRole(claim: unknown): claim is AdminRole {
  return typeof claim === 'string' && ADMIN_ROLE_VALUES.has(claim)
}

/**
 * The claim-to-role step every authenticated admin route needs, in one place.
 *
 * Returns `LEAST_PRIVILEGED_ROLE` for anything it does not recognise. The route
 * still has to audit what it did — see `can()`, which carries the claim through
 * to the denial so the audit row can record what was actually presented.
 */
export function adminRoleFromClaim(claim: unknown): AdminRole {
  return isAdminRole(claim) ? claim : LEAST_PRIVILEGED_ROLE
}
