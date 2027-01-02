/**
 * The Melted Muse — The capability check
 *
 * §8: permissions are "checked server-side on every request; the UI hides what a
 * role cannot do as a courtesy, never as the control."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY `can()` DOES NOT RETURN A BOOLEAN
 *
 * Two reasons, and both come straight out of §8.
 *
 *   1. Four cells of the grid are qualified — "production-relevant only",
 *      "pack/ship", "production consumption only", "capped". A boolean has
 *      nowhere to put a qualifier, so it drops it, and the qualifier is the
 *      control. Returning a decision means a caller that ignores the scope has
 *      to ignore it visibly.
 *   2. "**Every capability check writes a denial to the audit log**, because
 *      repeated denials are a signal." A `false` carries nothing to write.
 *      A denial here carries the role, the capability, the claim as presented
 *      and a message — everything an audit row needs.
 *
 * Like `@tmm/order-lifecycle`, this package *names* the audit row and never
 * writes it: the write belongs in the caller's transaction, next to whatever it
 * was refusing to do.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §8
 */

import type { Capability, Scope } from './capabilities.ts'
import { CAPABILITY_MATRIX } from './matrix.ts'
import { ALL_ADMIN_ROLES, isAdminRole, type AdminRole, type AnyRole } from './roles.ts'

export const DENIAL_CODES = {
  /** §8's grid says no for this (role, capability) pair. */
  CAPABILITY_NOT_GRANTED: 'capability_not_granted',
  /**
   * The role is real, but it is `system` or `customer` — neither of which holds
   * a §8 capability. Distinct from a denial because it is almost always a bug in
   * the caller rather than an access attempt, and a signal that fires on both
   * would be useless for the thing §8 wants it for.
   */
  NOT_AN_ADMIN_ROLE: 'not_an_admin_role',
} as const

export type DenialCode = (typeof DENIAL_CODES)[keyof typeof DENIAL_CODES]

export type Decision =
  | {
      readonly kind: 'allow'
      readonly role: AdminRole
      readonly capability: Capability
    }
  | {
      readonly kind: 'allow_within'
      readonly role: AdminRole
      readonly capability: Capability
      /** Narrower than the capability. The caller must apply it — see `SCOPES`. */
      readonly scope: Scope
      readonly note: string
    }
  | {
      readonly kind: 'deny'
      readonly role: AnyRole | 'unknown'
      readonly capability: Capability
      readonly code: DenialCode
      readonly message: string
    }

/**
 * §8 caps a manager's refund by amount but names no figure, and the planning
 * document does not either. Inventing one here would turn an open question into
 * a permission nobody agreed to, so this package holds no number: the caller
 * reads the cap from configuration and **refuses the refund when it is unset**.
 * Treating "no cap configured" as "no cap" is the failure this sentence exists
 * to prevent.
 *
 * @see docs/archive/OPEN_QUESTIONS.md OQ20
 */
export const REFUND_CAP_REQUIRED =
  'A manager refund is capped by amount (§8). The cap is configuration, not code — OQ20. Refuse the refund if no cap is configured; do not treat an unset cap as unlimited.'

const SCOPE_NOTES: { readonly [K in Scope]: string } = {
  production_relevant_orders_only:
    'Filter the query to orders this account has production work on. §19 data minimisation applies to staff too — the money columns are not production-relevant.',
  lifecycle_machine_decides:
    'The matrix permits transitions in general; which ones is decided per row by `allowedActors` in @tmm/order-lifecycle. Pass the actor to `transition()` and let it refuse — do not pre-filter events here, or the answer lives in two places.',
  production_consumption_only:
    'Negative movements booked against production work only. A positive movement — stock returning to the shelf — is a manager action, because it is the movement that can conceal a shortage.',
  capped_by_amount: REFUND_CAP_REQUIRED,
  read_only:
    'Read. The audit log is append-only and nothing may amend it — I10 enforces that with a database trigger, so an attempt does not fail politely, it throws.',
}

/**
 * Ask §8's grid what a role may do.
 *
 * `role` is typed as `AnyRole` rather than `AdminRole` because the callers that
 * matter — admin route handlers — hold an `ActorRole` off a JWT and would
 * otherwise cast to get in here. Casting to get past a permission check is a bad
 * habit to design into a signature, so the two non-admin identities are accepted
 * and answered explicitly.
 */
export function can(role: AnyRole, capability: Capability): Decision {
  if (!isAdminRole(role)) {
    return {
      kind: 'deny',
      role,
      capability,
      code: DENIAL_CODES.NOT_AN_ADMIN_ROLE,
      message: `\`${role}\` is not a staff role and holds no §8 capability. If this is the platform acting on its own behalf, its authority comes from \`allowedActors\` in @tmm/order-lifecycle, not from this matrix.`,
    }
  }

  const grant = CAPABILITY_MATRIX[capability][role]

  if (grant.kind === 'allow') return { kind: 'allow', role, capability }

  if (grant.kind === 'allow_within') {
    return {
      kind: 'allow_within',
      role,
      capability,
      scope: grant.scope,
      note: SCOPE_NOTES[grant.scope],
    }
  }

  return {
    kind: 'deny',
    role,
    capability,
    code: DENIAL_CODES.CAPABILITY_NOT_GRANTED,
    message: `Role \`${role}\` may not \`${capability}\`. ${CAPABILITY_MATRIX[capability].spec}`,
  }
}

/**
 * The same question for a role claim that has not been validated yet — the shape
 * an admin route actually has.
 *
 * An unrecognised claim is **not** silently downgraded to `staff` here, unlike
 * `adminRoleFromClaim`. It is denied, and the denial records the claim as
 * presented. The downgrade is right when deciding who someone is; it is wrong
 * when deciding what they may do, because it would let a malformed claim inherit
 * every capability `staff` happens to hold.
 */
export function canClaim(claim: unknown, capability: Capability): Decision {
  if (isAdminRole(claim)) return can(claim, capability)

  return {
    kind: 'deny',
    role: 'unknown',
    capability,
    code: DENIAL_CODES.NOT_AN_ADMIN_ROLE,
    message: `Role claim ${JSON.stringify(claim)} is not one of ${ALL_ADMIN_ROLES.join(', ')}.`,
  }
}

/** True for `allow` and `allow_within` alike. */
export function isPermitted(decision: Decision): boolean {
  return decision.kind !== 'deny'
}

/* ========================================================================== *
 * THE DENIAL AUDIT ROW (§8, §30.2)
 * ========================================================================== */

export interface CapabilityDenialAudit {
  readonly actorId: string
  readonly actorRole: AnyRole | 'unknown'
  readonly action: 'capability_denied'
  readonly capability: Capability
  readonly code: DenialCode
  readonly message: string
  /** ISO-8601, supplied by the caller. This package never reads the clock. */
  readonly occurredAt: string
  readonly entityType?: string
  readonly entityId?: string
}

export interface DenialAuditInput {
  readonly actorId: string
  readonly occurredAt: string
  readonly entityType?: string
  readonly entityId?: string
}

/**
 * Build the audit row for a denial. Named, not written — the caller writes it in
 * the same transaction as whatever it refused.
 *
 * Takes the narrowed `deny` decision rather than any `Decision`, so a call site
 * that has not established the check actually failed does not compile.
 */
export function denialAuditRow(
  decision: Extract<Decision, { kind: 'deny' }>,
  input: DenialAuditInput,
): CapabilityDenialAudit {
  return {
    actorId: input.actorId,
    actorRole: decision.role,
    action: 'capability_denied',
    capability: decision.capability,
    code: decision.code,
    message: decision.message,
    occurredAt: input.occurredAt,
    ...(input.entityType === undefined ? {} : { entityType: input.entityType }),
    ...(input.entityId === undefined ? {} : { entityId: input.entityId }),
  }
}
