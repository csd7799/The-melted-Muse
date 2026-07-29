import { Module } from "@medusajs/framework/utils"

import ComplianceModuleService from "./service"

/**
 * The compliance module (TECHNICAL_ARCHITECTURE.md §2.2, §4.2).
 *
 * Owns the two append-only tables improvement I10 requires from day one:
 * `audit_log` and `stock_ledger`, plus the transactional `outbox` (I4, OQ11).
 *
 * The outbox sits here rather than in its own module for a structural reason,
 * not a filing one: it must share a transaction with `audit_log`, and in a
 * modular monolith a transaction does not cross a module boundary. See
 * `service.ts#recordTransition`.
 *
 * The rest of §5.5's compliance surface — `invoice_sequence`, `invoice`,
 * `consent_record`, `idempotency_key`, `retention_job_run` — lands in this same
 * module as its sprints arrive.
 *
 * This file is the module's ONLY public surface. Cross-module callers reach the
 * service through this export; nothing imports a model or repository directly.
 * That constraint is what makes the modular monolith (D2) extractable into a
 * separate service later without changing a single caller.
 */
export const COMPLIANCE_MODULE = "compliance"

export default Module(COMPLIANCE_MODULE, {
  service: ComplianceModuleService,
})

export { AuditLog } from "./models/audit-log"
export { IdempotencyKey } from "./models/idempotency-key"
export { Outbox } from "./models/outbox"
export { StockLedger } from "./models/stock-ledger"

export type {
  AuditActorRole,
  AuditEntry,
  ClaimedOutboxRow,
  IdempotencyOutcome,
  OutboxEntry,
  ResponseEnvelope,
} from "./service"
