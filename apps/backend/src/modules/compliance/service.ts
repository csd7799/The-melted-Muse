import { MedusaService, MedusaError } from "@medusajs/framework/utils"

import { AuditLog } from "./models/audit-log"
import { StockLedger } from "./models/stock-ledger"

/**
 * The compliance module's public surface (§4.2: `index.ts` is the only way in;
 * nothing outside this folder imports a model or a repository directly).
 *
 * `MedusaService` generates create/list/retrieve/update/delete for every model
 * it is given. For these two tables, update and delete must not exist — so they
 * are overridden below to throw rather than left available and merely
 * discouraged.
 *
 * That is deliberately redundant with the database triggers in ../migrations.
 * The trigger is the guarantee; this is the error message. A developer who
 * calls `updateAuditLogs` should learn why it is wrong at the call site, with a
 * sentence explaining the rule, rather than from a Postgres exception surfacing
 * three layers away at runtime.
 */
class ComplianceModuleService extends MedusaService({
  AuditLog,
  StockLedger,
}) {
  private static refuse(entity: string, correction: string): never {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${entity} is append-only. ${correction} ` +
        `The database enforces this with a trigger, so this call would fail there too.`
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateAuditLogs(): Promise<never> {
    return ComplianceModuleService.refuse(
      "audit_log",
      "History is evidence (§27.2, §43.3); a record that can be edited is not evidence. " +
        "If a previous entry was wrong, append a new one describing the correction."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteAuditLogs(): Promise<never> {
    return ComplianceModuleService.refuse(
      "audit_log",
      "The audit log is excluded from retention purging by design (§19) — the log " +
        "pipeline may drop application logs, never this."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async updateStockLedgers(): Promise<never> {
    return ComplianceModuleService.refuse(
      "stock_ledger",
      "Correct a stock movement by appending a compensating entry with an explicit " +
        "reason, so the mistake and its correction are both visible to reconciliation."
    )
  }

  // @ts-expect-error — deliberately narrowing a generated method to `never`.
  async deleteStockLedgers(): Promise<never> {
    return ComplianceModuleService.refuse(
      "stock_ledger",
      "Deleting a movement silently changes every balance computed after it."
    )
  }
}

export default ComplianceModuleService
