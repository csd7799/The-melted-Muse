/**
 * Stock reconciliation — the query three documents point at and none contained.
 *
 *   npx medusa exec ./src/scripts/reconcile-stock.ts
 *   npm run reconcile:stock --workspace @tmm/backend
 *   npm run reconcile:stock --workspace @tmm/backend -- --json > drill.json
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE EXISTS
 *
 * Three separate procedures name a "ledger reconciliation" as a pass condition
 * and every one of them described it in English:
 *
 *   1. `docs/runbooks/database-restore.md` §3.3 item 3 — a **go/no-go on a
 *      restore**. If this fails, the restored copy is internally inconsistent
 *      and §3.4's destructive cut-over must not proceed.
 *   2. The same runbook §4 — "ledger reconciliation clean" as the exit
 *      condition for declaring an incident over.
 *   3. `load-tests/README.md`, which calls it *"the most important line in this
 *      table"* — a performance run that corrupts stock has failed whatever the
 *      latency was — and then pointed the reader at (1) for the query.
 *
 * (1) pointed at prose. So the load test pointed at a runbook step that pointed
 * at a paragraph, and nobody could run any of it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS FILE IS THE PLUMBING. THE DECISIONS ARE IN `lib/stock-reconciliation.ts`
 *
 * Everything that could be wrong about the arithmetic — the identity, the
 * oversell invariant, which findings fail and which only warn — is pure and has
 * its own suite. This file resolves the container, flattens Medusa's query shape
 * and formats the output, and it is deliberately the only part that cannot be
 * tested without Postgres.
 *
 * The identity it asserts, restated here because getting it backwards is the
 * whole risk:
 *
 *     SUM(stock_ledger.delta)  ==  stocked_quantity - reserved_quantity
 *
 * Not `== stocked_quantity`. OQ18 ledgers a reservation immediately as `sale`,
 * so the ledger tracks **available**, not physical. Argued in full in the module.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * **It does not write.** Not a correction, not a compensating row, not a log
 * entry. `stock_ledger` is append-only by trigger (I10), and a reconciliation
 * that repairs what it finds destroys the evidence of the divergence it was
 * built to surface. It reports and exits; a human decides what compensating row
 * to append, if any.
 *
 * **It does not reach across a module boundary in SQL.** §4.2 forbids reading
 * another module's tables directly, and Medusa v2's variant↔inventory link table
 * is a generated name this codebase has no business hard-coding. Inventory is
 * read through the query graph, the same way `api/admin/dashboard/route.ts` and
 * `api/store/delivery-estimate/route.ts` already read it.
 *
 * @see apps/backend/src/lib/stock-reconciliation.ts — the decisions and their tests
 * @see docs/runbooks/database-restore.md §3.3, §4
 * @see docs/evidence/restore-drill.md — where a drill result is recorded
 */

import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { CATALOGUE_MODULE } from '../modules/catalogue'
import type CatalogueModuleService from '../modules/catalogue/service'
import { COMPLIANCE_MODULE } from '../modules/compliance'
import type ComplianceModuleService from '../modules/compliance/service'
import { type InventoryVariant, reconcile } from '../lib/stock-reconciliation'

/** The slice of the remote-query result this script reads. Declared, not inferred. */
type QueriedVariant = {
  id: string
  title: string | null
  manage_inventory: boolean
  product: { title: string | null } | null
  inventory_items:
    | {
        required_quantity: number
        inventory: {
          location_levels: { stocked_quantity: number; reserved_quantity: number }[] | null
        } | null
      }[]
    | null
}

/** Medusa's nested shape → the flat one the pure module takes. */
function flatten(variant: QueriedVariant): InventoryVariant {
  const levels: { stocked_quantity: number; reserved_quantity: number }[] = []

  for (const link of variant.inventory_items ?? []) {
    for (const level of link.inventory?.location_levels ?? []) {
      levels.push(level)
    }
  }

  return {
    id: variant.id,
    label: `${variant.product?.title ?? '?'} / ${variant.title ?? variant.id}`,
    manage_inventory: variant.manage_inventory,
    levels,
  }
}

export default async function reconcileStock({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
  const catalogue: CatalogueModuleService = container.resolve(CATALOGUE_MODULE)

  const asJson = process.argv.includes('--json')

  if (!asJson) logger.info('[reconcile-stock] reading the engine, the ledger and the claims…')

  // ── The engine's side ──────────────────────────────────────────────────────
  const { data: variantRows } = await query.graph({
    entity: 'variant',
    fields: [
      'id',
      'title',
      'manage_inventory',
      'product.title',
      'inventory_items.required_quantity',
      'inventory_items.inventory.location_levels.stocked_quantity',
      'inventory_items.inventory.location_levels.reserved_quantity',
    ],
  })
  const variants = (variantRows as unknown as QueriedVariant[]).map(flatten)

  // ── Our side ───────────────────────────────────────────────────────────────
  //
  // Read whole rather than paged. The ledger is append-only and grows forever,
  // so this will need a windowed sum eventually — but "eventually" is a real
  // festive season away, and a paged reconciliation reading a moving table in
  // chunks can straddle a concurrent write and report a divergence that does not
  // exist. That false positive is worse than the memory: §31.3's rule is that a
  // report nobody trusts is a report nobody reads.
  const ledgerRows = await compliance.listStockLedgers({}, { select: ['variant_id', 'delta'] })

  const ledgerByVariant = new Map<string, number>()
  for (const row of ledgerRows as { variant_id: string; delta: number }[]) {
    ledgerByVariant.set(row.variant_id, (ledgerByVariant.get(row.variant_id) ?? 0) + row.delta)
  }

  const heldRows = await catalogue.listStockReservations(
    { state: 'held' },
    { select: ['variant_id', 'quantity'] },
  )

  const heldByVariant = new Map<string, number>()
  for (const row of heldRows as { variant_id: string; quantity: number }[]) {
    heldByVariant.set(row.variant_id, (heldByVariant.get(row.variant_id) ?? 0) + row.quantity)
  }

  // ── The decisions ──────────────────────────────────────────────────────────
  const report = reconcile({ variants, ledgerByVariant, heldByVariant })

  // ── Report ─────────────────────────────────────────────────────────────────
  if (asJson) {
    // For the drill record. `docs/evidence/` asks for a measured number rather
    // than the word "clean", and a person retyping a table into a form is a
    // person introducing a typo into evidence.
    //
    // Written with `console.log` rather than the logger deliberately: the logger
    // decorates and may wrap, and this output is redirected into a file that a
    // second person diffs.
    console.log(
      JSON.stringify(
        {
          checked: report.positions.length,
          clean: report.clean,
          failures: report.failures,
          warnings: report.warnings,
          positions: report.positions,
        },
        null,
        2,
      ),
    )
  } else {
    logger.info(`[reconcile-stock] ${report.positions.length} inventory-managed variants checked`)

    for (const p of report.positions) {
      const ok = p.ledger === p.available ? '✓' : '✗'
      logger.info(
        `  ${ok} ${p.label}  ledger ${p.ledger}  available ${p.available} ` +
          `(stocked ${p.stocked} − reserved ${p.reserved})  held ${p.held}`,
      )
    }

    for (const f of report.findings) {
      const line = `[${f.check}] ${f.label}: ${f.detail}`
      if (f.severity === 'fail') logger.error(`  ✗ ${line}`)
      else logger.warn(`  ⚠ ${line}`)
    }
  }

  if (!report.clean) {
    logger.error(
      `[reconcile-stock] RECONCILIATION FAILED — ${report.failures.length} divergence(s). ` +
        `If this is a restore drill, do NOT proceed to database-restore.md §3.4.`,
    )
    // Non-zero exit so this can gate a load run or a cut-over from a shell
    // script, rather than relying on somebody reading the output.
    process.exitCode = 1
    return
  }

  logger.info(
    report.warnings.length > 0
      ? `[reconcile-stock] clean, with ${report.warnings.length} warning(s) to read before trusting it`
      : '[reconcile-stock] clean — ledger, engine and claims agree on every variant',
  )
}
