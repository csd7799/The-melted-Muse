import ComplianceModuleService from "../service"

/**
 * The compliance module's append-only refusals (§27.2, §43.3, improvement I10).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS SUITE IS FOR, GIVEN THAT THE DATABASE ALREADY ENFORCES THE RULE
 *
 * `audit_log` and `stock_ledger` are append-only at three levels: a Postgres
 * trigger (Migration20260729064700), two CHECK constraints on the ledger
 * (Migration20260729130000), and these four service overrides. The trigger is
 * the guarantee — nothing gets past it. The overrides are the *error message*,
 * and an error message is exactly the kind of thing that rots silently: the
 * generated `updateAuditLogs` is one `MedusaService` upgrade away from
 * reappearing unshadowed, and the failure would then be a Postgres exception
 * three layers from the call site instead of a sentence explaining the rule.
 *
 * So these tests do not assert that history is immutable. They assert that the
 * shadowing is still in place and still says why.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Called through the prototype rather than an instance. `MedusaService`
 * subclasses take an injected container, and constructing one here would mean
 * standing up a dependency graph to reach four methods that throw before they
 * touch any of it. The prototype is what the container would have handed back.
 *
 * @see apps/backend/src/modules/compliance/service.ts
 */

/** The four generated mutators that must not exist on an append-only table. */
const REFUSING_METHODS = [
  "updateAuditLogs",
  "deleteAuditLogs",
  "updateStockLedgers",
  "deleteStockLedgers",
] as const

type RefusingMethod = (typeof REFUSING_METHODS)[number]

/** Invoke an override with no container — none of them read `this`. */
function callRefusing(method: RefusingMethod): Promise<never> {
  const fn = ComplianceModuleService.prototype[method] as () => Promise<never>
  return fn.call(ComplianceModuleService.prototype)
}

describe("ComplianceModuleService — append-only enforcement", () => {
  describe.each(REFUSING_METHODS)("%s", (method) => {
    it("rejects rather than resolving", async () => {
      await expect(callRefusing(method)).rejects.toThrow()
    })

    it("names the table and explains the correction, not just 'not allowed'", async () => {
      /*
       * The whole value of this layer is the sentence. A refusal that says
       * "operation not permitted" sends the reader to the source; one that says
       * "append a compensating entry" tells them what to do instead, which is
       * the difference between a developer fixing the call and a developer
       * reaching for a raw SQL update to get around it.
       */
      await expect(callRefusing(method)).rejects.toThrow(/append-only/i)

      const table = method.includes("AuditLog") ? "audit_log" : "stock_ledger"
      await expect(callRefusing(method)).rejects.toThrow(new RegExp(table))
    })

    it("says the database enforces this too, so nobody reads it as advisory", async () => {
      /*
       * Without this clause the override reads like an application-level
       * preference that a sufficiently determined caller could work around by
       * dropping to the repository. It cannot — the trigger is underneath — and
       * the message has to say so or the attempt gets made.
       */
      await expect(callRefusing(method)).rejects.toThrow(/trigger/i)
    })
  })

  it("shadows every generated mutator on both models — no gaps", () => {
    /*
     * `MedusaService` generates its methods from the model names it is handed.
     * Add a third append-only model to that call and it silently arrives with a
     * working `update*` and `delete*`; this list is the reminder that the
     * override has to be written too.
     */
    for (const method of REFUSING_METHODS) {
      expect(
        Object.prototype.hasOwnProperty.call(ComplianceModuleService.prototype, method),
      ).toBe(true)
    }
  })

  it("leaves create and read alone — append-only is not read-only", () => {
    /*
     * The distinction matters: a ledger nothing can write to records nothing.
     * If a future refactor blanket-refuses mutation by shadowing more broadly,
     * this fails rather than the first reconciliation run.
     */
    for (const method of ["createAuditLogs", "listAuditLogs", "createStockLedgers", "listStockLedgers"]) {
      expect(
        typeof (ComplianceModuleService.prototype as unknown as Record<string, unknown>)[method],
      ).toBe("function")
      expect(
        Object.prototype.hasOwnProperty.call(ComplianceModuleService.prototype, method),
      ).toBe(false)
    }
  })
})
