import { MedusaError } from '@medusajs/framework/utils'
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from '@medusajs/framework/workflows-sdk'
import {
  ledgerEntriesForRelease,
  ledgerEntriesForReservation,
  planReservation,
  type BundleComponent as BundleComponentShape,
  type OrderLine,
  type ReservationPlan,
  type Shortfall,
} from '@tmm/catalogue'

import { CATALOGUE_MODULE } from '../modules/catalogue'
import { COMPLIANCE_MODULE } from '../modules/compliance'
import type CatalogueModuleService from '../modules/catalogue/service'
import type ComplianceModuleService from '../modules/compliance/service'

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * §21.4 / §27.2 — reserve stock, and write the ledger that explains it.
 *
 * Two modules have to agree, and neither may reach into the other's tables
 * (§4.2). The catalogue module owns the claim; the compliance module owns the
 * append-only `stock_ledger` from improvement I10. So this is a workflow with
 * compensations rather than one transaction spanning both — which is the
 * framework-idiomatic answer, and also the honest one: a single transaction
 * across two module schemas is exactly the coupling D2 exists to prevent.
 *
 * WHAT IS AND IS NOT ATOMIC, STATED PLAINLY:
 *
 *   - The **claim** is atomic. `reserveAtomically` takes an advisory lock per
 *     variant, sums committed holds inside it, and inserts — no read-then-write
 *     window, and therefore no oversell. That is the guarantee §27.2 asks for.
 *   - The **ledger append** is a second step. If it fails, the claim is
 *     compensated: the rows go to `released` and a `reservation_release` entry is
 *     appended. The stock is never left claimed with no explanation.
 *
 * COMPENSATION APPENDS; IT NEVER DELETES. The ledger is append-only at the
 * database level — the trigger from I10's migration would refuse a delete
 * anyway — and that is the correct behaviour rather than an obstacle. A
 * reservation that was taken and then rolled back genuinely happened, and §18's
 * reconciliation should see both halves.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type ReserveStockInput = {
  readonly order_id: string
  /** As submitted. Bundle lines are expanded by the workflow, not by the caller. */
  readonly lines: readonly OrderLine[]
  /**
   * `stocked_quantity` per variant, read from the engine's inventory module by
   * the caller. It is not read here because inventory is another module's table
   * and because passing it in keeps the reservation step testable.
   */
  readonly stocked: Record<string, number>
  /** §43.3's `reserve_stock_with_ttl`. `null` holds indefinitely. */
  readonly expires_at: Date | null
}

export type ReserveStockOutput =
  | { readonly ok: true; readonly replayed: boolean }
  | { readonly ok: false; readonly shortfalls: readonly Shortfall[] }

/* ── Step 1: expand bundles into a per-variant claim ──────────────────────── */

/**
 * §21.3 — a bundle draws stock from its component variants.
 *
 * Read-only, so it has no compensation. The expansion arithmetic is
 * `planReservation` in `@tmm/catalogue`, tested exhaustively there; this step
 * only fetches the component rows it needs.
 */
const planReservationStep = createStep(
  'plan-reservation',
  async (input: { lines: readonly OrderLine[] }, { container }) => {
    const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)

    const variantIds = input.lines.map((line) => line.variant_id)
    const bundles = await catalogue.listBundles({ variant_id: variantIds })

    const componentMap = new Map<string, readonly BundleComponentShape[]>()

    for (const bundle of bundles) {
      const components = await catalogue.listBundleComponents({ bundle_id: bundle.id })

      componentMap.set(
        bundle.variant_id,
        components.map((component) => ({
          variant_id: component.variant_id,
          quantity_per_bundle: component.quantity_per_bundle,
          // Neither field is read by planReservation — it expands, it does not
          // decide feasibility. They are required by the shared type, and
          // supplying a placeholder that could be mistaken for real stock would
          // be worse than the zeroes: the decision is made under a lock, from
          // committed rows, in reserveAtomically.
          available_quantity: 0,
          lead_time_days: 0,
        })),
      )
    }

    return new StepResponse(planReservation(input.lines, componentMap))
  },
)

/* ── Step 2: the atomic claim ─────────────────────────────────────────────── */

const reserveStockAtomicallyStep = createStep(
  'reserve-stock-atomically',
  async (
    input: {
      order_id: string
      plan: ReservationPlan
      stocked: Record<string, number>
      expires_at: Date | null
    },
    { container },
  ) => {
    const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)

    const result = await catalogue.reserveAtomically({
      order_id: input.order_id,
      demands: input.plan.demands,
      stocked: new Map(Object.entries(input.stocked)),
      expires_at: input.expires_at,
    })

    // A shortfall is not an error — it is the answer, and the caller needs the
    // numbers to say "only 2 left" rather than "something went wrong" (§33.2).
    // But it must NOT be carried forward into the ledger step, so the workflow
    // short-circuits on it below.
    //
    // `compensateInput` is undefined on a shortfall and on a replay: neither
    // took anything that needs giving back. Compensating a replay would release
    // the *original* reservation, which is the one bug a replay must not cause.
    return new StepResponse(
      result,
      result.ok && !result.replayed ? { order_id: input.order_id } : undefined,
    )
  },
  async (compensateInput, { container }) => {
    if (compensateInput === undefined) return

    const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)
    const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

    const released = await catalogue.releaseReservations(compensateInput.order_id)
    if (released.length === 0) return

    // Appended, never deleted — the ledger's trigger would refuse a delete, and
    // refusing is right: the stock genuinely left and came back.
    await compliance.createStockLedgers(
      ledgerEntriesForRelease({ demands: released }, compensateInput.order_id).map((entry) => ({
        ...entry,
      })),
    )
  },
)

/* ── Step 3: the ledger (§21.4) ───────────────────────────────────────────── */

/**
 * One negative entry per variant, reason `sale`, referencing the order.
 *
 * Why `sale` rather than a reservation-specific reason is argued at length in
 * `packages/catalogue/src/reservation.ts`: the `stock_ledger` enum carries
 * `reservation_release` and no `reservation_created`, and stock genuinely leaves
 * the sellable pool at reservation time — that is the point of reserving.
 */
const appendStockLedgerStep = createStep(
  'append-stock-ledger',
  async (
    input: { order_id: string; plan: ReservationPlan; reservation: ReserveStockOutput },
    { container },
  ) => {
    // Nothing moved on a shortfall, and on a replay the entries already exist —
    // a second set would double the negative on every reconciliation from then
    // on. Either way there is nothing to compensate, so no compensation input is
    // returned.
    if (!shouldWriteLedger(input.reservation)) {
      return new StepResponse(undefined, undefined)
    }

    const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

    await compliance.createStockLedgers(
      ledgerEntriesForReservation(input.plan, input.order_id).map((entry) => ({ ...entry })),
    )

    return new StepResponse(undefined, { order_id: input.order_id, plan: input.plan })
  },
  async (compensateInput, { container }) => {
    if (compensateInput === undefined) return

    const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)

    await compliance.createStockLedgers(
      ledgerEntriesForRelease(compensateInput.plan, compensateInput.order_id).map((entry) => ({
        ...entry,
      })),
    )
  },
)

/**
 * The composed workflow.
 *
 * Note what it does NOT do: decide the price, validate the personalisation, or
 * create the order. §27.2 puts all of those on the server too, but each in its
 * own place. This reserves stock and records why.
 */
export const reserveStockWorkflow = createWorkflow(
  'reserve-stock',
  (input: ReserveStockInput) => {
    const plan = planReservationStep({ lines: input.lines })

    const reservation = reserveStockAtomicallyStep({
      order_id: input.order_id,
      plan,
      stocked: input.stocked,
      expires_at: input.expires_at,
    })

    // The ledger step runs unconditionally in the graph; it refuses internally on
    // a shortfall or a replay. Medusa's workflow composer builds a static graph,
    // so a conditional edge here would be a runtime branch the compensation
    // ordering cannot see — and a compensation that does not know whether its
    // step ran is worse than one extra no-op call.
    appendStockLedgerStep({ order_id: input.order_id, plan, reservation })

    return new WorkflowResponse(reservation)
  },
)

/**
 * Guard for the ledger step: it must not write for a shortfall (nothing moved)
 * or for a replay (the entries already exist, and a second set would double the
 * negative on every reconciliation from then on).
 *
 * Exported so the step's behaviour is testable without a workflow engine.
 */
export function shouldWriteLedger(result: ReserveStockOutput): boolean {
  return result.ok && !result.replayed
}

/** Thrown when the caller supplies no stock figures at all — always a bug. */
export function assertStockedSupplied(stocked: Record<string, number>): void {
  if (Object.keys(stocked).length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      'No stock levels supplied. Read them from the inventory module before reserving; an empty ' +
        'map would make every variant look like a missing level rather than an empty shelf.',
    )
  }
}
