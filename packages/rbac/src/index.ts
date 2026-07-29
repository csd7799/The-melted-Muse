/**
 * `@tmm/rbac` — public surface.
 *
 * TECHNICAL_ARCHITECTURE.md §8's capability matrix, as data. Roadmap task
 * **E0.11** ("RBAC roles defined").
 *
 * Zero dependencies, like `@tmm/order-lifecycle` and for the same reason
 * (TECHNICAL_ARCHITECTURE.md §1 principle 2): the same answer has to be
 * available in a Medusa route handler, in a worker, in the admin UI's disabled
 * states and in a test that finishes in milliseconds.
 *
 * @see TECHNICAL_ARCHITECTURE.md §8
 * @see Website Planning Document v6.0 §21.5, §30.1
 */

export {
  ALL_CAPABILITIES,
  CAPABILITIES,
  SCOPES,
  type Capability,
  type Scope,
} from './capabilities.ts'

export {
  ADMIN_ROLES,
  ALL_ADMIN_ROLES,
  LEAST_PRIVILEGED_ROLE,
  NON_ADMIN_ROLES,
  adminRoleFromClaim,
  isAdminRole,
  type AdminRole,
  type AnyRole,
  type NonAdminRole,
} from './roles.ts'

export { CAPABILITY_MATRIX, type CapabilityRow, type Grant } from './matrix.ts'

export {
  DENIAL_CODES,
  REFUND_CAP_REQUIRED,
  can,
  canClaim,
  denialAuditRow,
  isPermitted,
  type CapabilityDenialAudit,
  type Decision,
  type DenialAuditInput,
  type DenialCode,
} from './can.ts'
