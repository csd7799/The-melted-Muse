/**
 * The Melted Muse — The capability matrix
 *
 * TECHNICAL_ARCHITECTURE.md §8 rendered as data, one entry per row, in the same
 * order as the document so the two can be read side by side.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A TABLE AND NOT A SET OF `if` STATEMENTS
 *
 * The same reason §43.3's transition table is data: a conditional hides the
 * cells that are *missing*. `rbac.test.ts` walks this table and asserts that all
 * fourteen capabilities × four roles are present — fifty-six explicit answers.
 * Adding a capability without deciding what `production` may do with it fails
 * the build rather than defaulting to something.
 *
 * The default it would otherwise pick is the whole argument. `deny` by default
 * is safe but silent: the capability quietly does not work for a role until
 * someone complains. `allow` by default is a privilege escalation introduced by
 * omission. Neither is a decision, and §30.1 asks for least privilege to be
 * decided rather than defaulted.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §8
 */

import { CAPABILITIES, SCOPES, type Capability, type Scope } from './capabilities.ts'
import { ADMIN_ROLES, type AdminRole } from './roles.ts'

/** What one cell of §8's grid says. */
export type Grant =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny' }
  /** ✅ with a qualifier in brackets. The qualifier is the point; see `SCOPES`. */
  | { readonly kind: 'allow_within'; readonly scope: Scope }

const ALLOW: Grant = Object.freeze({ kind: 'allow' })
const DENY: Grant = Object.freeze({ kind: 'deny' })

const within = (scope: Scope): Grant => Object.freeze({ kind: 'allow_within', scope })

/** One row of §8's table: a capability and its answer for each of the four roles. */
export type CapabilityRow = {
  readonly [R in AdminRole]: Grant
} & {
  /** The clause of §8 this row implements, so a disagreement is traceable to a sentence. */
  readonly spec: string
}

const R = ADMIN_ROLES
const C = CAPABILITIES

const ROWS: { readonly [K in Capability]: CapabilityRow } = {
  [C.VIEW_ORDERS]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: ALLOW,
    [R.PRODUCTION]: within(SCOPES.PRODUCTION_RELEVANT_ORDERS_ONLY),
    spec: '§8 — View orders. Production sees production-relevant orders only.',
  },

  [C.TRANSITION_ORDER_STATE]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: within(SCOPES.LIFECYCLE_MACHINE_DECIDES),
    [R.PRODUCTION]: within(SCOPES.LIFECYCLE_MACHINE_DECIDES),
    spec: "§8 — Transition order state; staff '(pack/ship)', production '(production/QC only)', both already row-by-row in @tmm/order-lifecycle allowedActors.",
  },

  [C.REVIEW_PROOF]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: ALLOW,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Review / approve / correct proofs. Production makes the thing; it does not decide whether the artwork is right.',
  },

  [C.DOWNLOAD_PRODUCTION_ARTEFACT]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: ALLOW,
    spec: '§8 — Download production artefact. Staff is denied and production allowed: the file is needed on the floor, not at the fulfilment desk. §30.1 audits every download regardless of role, so that qualifier is not a scope here.',
  },

  [C.UPLOAD_EMBROIDERY_FILE]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: ALLOW,
    spec: '§8 — Upload digitised embroidery file (§16). Digitisation happens on the production side.',
  },

  [C.EDIT_PRODUCT]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Edit product / variant.',
  },

  [C.CHANGE_PRICE]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: "§8 — Change price. §21.5's worked example: 'staff can pack orders but not change prices'.",
  },

  [C.ADJUST_STOCK]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: within(SCOPES.PRODUCTION_CONSUMPTION_ONLY),
    spec: '§8 — Adjust stock; production consumption only.',
  },

  [C.PUBLISH_TEMPLATE]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Publish template (sample-gated). The §7.1 sample gate is a separate, additional check: passing the gate does not grant the capability, and holding the capability does not bypass the gate.',
  },

  [C.CREATE_DISCOUNT]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: ALLOW,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Create discount / coupon.',
  },

  [C.ISSUE_REFUND]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: within(SCOPES.CAPPED_BY_AMOUNT),
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Issue refund; manager capped by amount and fully audit-logged (§30.2). The cap is not stated in the planning document — OQ20.',
  },

  [C.MANAGE_USERS_AND_ROLES]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: DENY,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Manage users and roles. Owner only, which is what stops any other role granting itself the rest of this table.',
  },

  [C.EXPORT_CUSTOMER_DATA]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: DENY,
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — Export customer data (DSAR, §19). Owner only: a DSAR export is the single largest concentration of personal data the system can produce.',
  },

  [C.VIEW_AUDIT_LOG]: {
    [R.OWNER]: ALLOW,
    [R.MANAGER]: within(SCOPES.READ_ONLY),
    [R.STAFF]: DENY,
    [R.PRODUCTION]: DENY,
    spec: '§8 — View audit log; manager read. Nobody may write or amend it at all — I10 enforces append-only with a database trigger, below the application.',
  },
}

/**
 * Frozen to the leaves, not just at the top.
 *
 * `Object.freeze` is shallow, so freezing only the outer object would leave
 * every row writable — and a permissions grid a module can mutate at runtime is
 * a permissions grid an imported dependency can mutate at runtime. The grants
 * themselves are already frozen singletons; this closes the layer between.
 */
for (const row of Object.values(ROWS)) Object.freeze(row)

export const CAPABILITY_MATRIX: { readonly [K in Capability]: CapabilityRow } = Object.freeze(ROWS)
