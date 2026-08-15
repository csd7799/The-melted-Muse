import { Module } from '@medusajs/framework/utils'

import PaymentsModuleService from './service'

/**
 * The payments module — roadmap epic **E7**.
 *
 * Three tables, none of which duplicates something the engine already owns
 * (§5.1: `payment` and `payment_collection` are Medusa's and are not rebuilt):
 *
 * | Table | § | Why the engine cannot hold it |
 * |---|---|---|
 * | `cod_risk_rule` | §5.4, §20.1 | COD is an order property with rules, and the only one of its inputs that *learns* |
 * | `payment_attempt` | E7 | The correspondence a signed webhook needs to resolve, plus the amount frozen at session creation |
 * | `recovery_link` | §18.2, §23.1 | A single-purpose expiring bearer credential; the hash is stored, never the token |
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A MODULE AND NOT PART OF `compliance`
 *
 * The obvious alternative is to put all of E7's tables in the compliance module,
 * where `invoice` and `invoice_sequence` went. That would be wrong for a reason
 * worth stating: **compliance holds what the business must be able to prove.** Its
 * three append-only tables are evidence, and `invoice` joined them because a tax
 * document is evidence with a statutory series.
 *
 * These three are none of those things. A COD blocklist is edited, an attempt moves
 * through statuses, and a recovery link is consumed. They belong with the machinery
 * rather than with the record — and separating them keeps the append-only rule in
 * `compliance` absolute rather than a rule with three exceptions, which is the
 * shape a rule stops being enforced in.
 *
 * `invoice` therefore stays in `compliance` and this module never writes it. The
 * checkout path calls both, and it is the *transaction* that binds them, not
 * shared ownership of a table.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT IS DELIBERATELY NOT HERE
 *
 * **No Razorpay HTTP client, and no key.** Creating a Razorpay order is a network
 * call: it belongs in the route that needs it, behind the port in
 * `apps/backend/src/lib/razorpay-orders.ts`, so this module stays testable against
 * a fixture and so §17.1's sandbox-credentials rule has one place to be enforced.
 *
 * **No COD policy row.** `LAUNCH_COD_POLICY` in `@tmm/checkout` is the documented
 * starting point and the ceiling is read from configuration, not from a table.
 * A one-row settings table is a migration to change a number; §42.1 #4 has that
 * number as an owner decision still outstanding, and a constant with a name is
 * more honest about that than an empty table implying it has been configured.
 *
 * This file is the module's ONLY public surface (§4.2). Cross-module callers reach
 * the service through this export; nothing imports a model directly.
 */
export const PAYMENTS_MODULE = 'payments'

export default Module(PAYMENTS_MODULE, {
  service: PaymentsModuleService,
})

export { CodRiskRule } from './models/cod-risk-rule'
export { PaymentAttempt } from './models/payment-attempt'
export { RecoveryLink } from './models/recovery-link'

export type { IssuedRecoveryToken } from './service'
