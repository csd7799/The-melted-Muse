/**
 * E6 items 5 and 6 — the cut-off and the capacity gate, against the real database.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A SCRIPT AND NOT A REQUEST
 *
 * `GET /store/delivery-estimate` stamps the shop-local date and minute itself,
 * from the server's clock — deliberately, because §36.1's cut-off is decided by
 * the shop's clock and not the customer's, and a browser in London computing an
 * Asia/Kolkata cut-off gets yesterday. That is the right design and it makes the
 * cut-off untestable over HTTP without moving the machine's clock.
 *
 * `DeliveryModuleService.promiseFor` takes `placedOn` and `placedAtMinutes`
 * rather than reading a clock, and its own header says why: *"a service that
 * read the clock could not be tested against a Diwali cut-off."* This is that
 * seam being used for the thing it was built for. Everything below the stamp is
 * the same code the route runs, reading the same seeded rows.
 *
 *   npx medusa exec ./src/scripts/e6-verify.ts
 *
 * @see docs/archive/e6-delivery-promise.md §7 items 5 and 6
 */

import type { ExecArgs } from '@medusajs/framework/types'

import { DELIVERY_MODULE } from '../modules/delivery'
import type DeliveryModuleService from '../modules/delivery/service'

const OUT = process.stdout

let passes = 0
let failures = 0

function check(name: string, held: boolean, detail: string): void {
  if (held) passes++
  else failures++
  OUT.write(`  ${held ? 'PASS' : 'FAIL'}  ${name}\n        ${detail}\n`)
}

function heading(text: string): void {
  OUT.write(`\n${text}\n${'─'.repeat(text.length)}\n`)
}

export default async function e6Verify({ container }: ExecArgs): Promise<void> {
  const delivery: DeliveryModuleService = container.resolve(DELIVERY_MODULE)

  /* ===================================================================== *
   * ITEM 5 — the cut-off
   *
   * The seed writes a `cutoff_override` on 2026-11-06 at 660 minutes (11:00),
   * labelled "Pre-Diwali dispatch — early van". An order stamped 12:00 that day
   * has missed it and must dispatch on the NEXT working day.
   *
   * 2026-11-06 is a Friday. The next working day is Saturday the 7th — the
   * studio works Saturdays, which is why `weekly_off_days` is seeded `[0]` and
   * not `[0, 6]`.
   * ===================================================================== */

  heading('Item 5 — the 2026-11-06 cut-off override at 11:00')

  const stockedLine = {
    pincode: '411001',
    productionLeadDays: 0,
    capability: null,
    personalised: false,
  } as const

  const before = await delivery.promiseFor({
    ...stockedLine,
    placedOn: '2026-11-06',
    placedAtMinutes: 10 * 60, // 10:00 — an hour inside the early van
  })

  const after = await delivery.promiseFor({
    ...stockedLine,
    placedOn: '2026-11-06',
    placedAtMinutes: 12 * 60, // 12:00 — an hour past it
  })

  const beforeDispatch = before.promise.serviceable ? before.promise.basis.dispatchDate : null
  const afterDispatch = after.promise.serviceable ? after.promise.basis.dispatchDate : null

  check(
    '10:00 on 2026-11-06 dispatches THAT day',
    beforeDispatch === '2026-11-06',
    `dispatch_date = ${String(beforeDispatch)} (expected 2026-11-06)`,
  )

  check(
    '12:00 on 2026-11-06 dispatches the NEXT working day',
    afterDispatch === '2026-11-07',
    `dispatch_date = ${String(afterDispatch)} (expected 2026-11-07 — Saturday; the studio works Saturdays)`,
  )

  /*
   * The control: the same 12:00 stamp on an ordinary day. The default cut-off is
   * 14:00, so 12:00 is INSIDE it and dispatch is same-day. Without this, the
   * assertion above passes for a build in which every order dispatches
   * tomorrow — which is the way this test fails silently.
   */
  const ordinary = await delivery.promiseFor({
    ...stockedLine,
    placedOn: '2026-11-05', // Thursday, no override
    placedAtMinutes: 12 * 60,
  })
  const ordinaryDispatch = ordinary.promise.serviceable ? ordinary.promise.basis.dispatchDate : null

  check(
    'CONTROL: 12:00 on an ordinary day still dispatches same-day',
    ordinaryDispatch === '2026-11-05',
    `dispatch_date = ${String(ordinaryDispatch)} (expected 2026-11-05 — 12:00 is inside the default 14:00 cut-off)`,
  )

  /* The Diwali closure, while we are here: 2026-11-08 is a closure row. */
  const acrossDiwali = await delivery.promiseFor({
    ...stockedLine,
    placedOn: '2026-11-07',
    placedAtMinutes: 15 * 60, // past the 14:00 default, so the next working day
  })
  const diwaliDispatch = acrossDiwali.promise.serviceable ? acrossDiwali.promise.basis.dispatchDate : null

  check(
    'a dispatch that would land on Diwali (closure) moves past it',
    diwaliDispatch !== '2026-11-08' && diwaliDispatch !== null,
    `dispatch_date = ${String(diwaliDispatch)} (2026-11-08 is a closure, and the 8th is also a Sunday)`,
  )

  /* ===================================================================== *
   * ITEM 6 — the capacity gate
   *
   * Fill `slots_used = slots_total` for embroidery across a week and confirm the
   * teddy's promise moves out and reports `capacity_constrained: true`.
   * ===================================================================== */

  heading('Item 6 — the embroidery capacity gate')

  const teddyLine = {
    pincode: '411001',
    productionLeadDays: 4,
    capability: 'embroidery' as const,
    personalised: false,
  }

  const placedOn = process.env['E6_PLACED_ON'] ?? ''
  if (placedOn.length === 0) {
    OUT.write('  E6_PLACED_ON is not set — skipping item 6.\n')
  }

  const baseline = await delivery.promiseFor({
    ...teddyLine,
    placedOn,
    placedAtMinutes: 9 * 60,
  })

  const baselineDate = baseline.promise.serviceable ? baseline.promise.promisedDate : null
  const baselineConstrained = baseline.promise.serviceable
    ? baseline.promise.basis.capacityConstrained
    : null

  OUT.write(
    `  baseline (embroidery free): promised_date = ${String(baselineDate)}, capacity_constrained = ${String(baselineConstrained)}\n`,
  )

  check(
    'an unconstrained embroidery promise reports capacity_constrained = false',
    baselineConstrained === false,
    `capacity_constrained = ${String(baselineConstrained)}`,
  )

  /*
   * Fill the embroidery pool for the next ten days. Written through the module
   * service rather than with raw SQL, so the path under test is the one E5's
   * pipeline will use when it decrements capacity on the transition to
   * `in_production` (§21.4).
   */
  const rows = await delivery.listProductionCapacities({ capability: 'embroidery' })
  const window = rows
    .filter((row) => row.date >= placedOn)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 10)

  await delivery.updateProductionCapacities(
    window.map((row) => ({ id: row.id, slots_used: row.slots_total })),
  )

  OUT.write(
    `  filled embroidery ${String(window.length)} days: ${String(window[0]?.date)} … ${String(window[window.length - 1]?.date)}\n`,
  )

  const constrained = await delivery.promiseFor({
    ...teddyLine,
    placedOn,
    placedAtMinutes: 9 * 60,
  })

  const constrainedDate = constrained.promise.serviceable ? constrained.promise.promisedDate : null
  const constrainedFlag = constrained.promise.serviceable
    ? constrained.promise.basis.capacityConstrained
    : null

  check(
    'a full embroidery calendar moves the promise OUT',
    baselineDate !== null && constrainedDate !== null && constrainedDate > baselineDate,
    `${String(baselineDate)} → ${String(constrainedDate)}`,
  )

  check(
    'and it reports capacity_constrained = true',
    constrainedFlag === true,
    `capacity_constrained = ${String(constrainedFlag)}`,
  )

  /*
   * The pour pool must be untouched by an embroidery shortage — the pools are
   * per capability, and a candle does not wait for a stitching queue.
   */
  const candle = await delivery.promiseFor({
    pincode: '411001',
    placedOn,
    placedAtMinutes: 9 * 60,
    productionLeadDays: 2,
    capability: 'pour',
    personalised: false,
  })
  const candleConstrained = candle.promise.serviceable ? candle.promise.basis.capacityConstrained : null

  check(
    'the pour pool is unaffected by a full embroidery calendar',
    candleConstrained === false,
    `pour capacity_constrained = ${String(candleConstrained)}`,
  )

  /* Put the calendar back, so the storefront walk in item 7 starts clean. */
  await delivery.updateProductionCapacities(window.map((row) => ({ id: row.id, slots_used: 0 })))
  OUT.write('  restored: embroidery slots_used = 0 across the same ten days\n')

  heading(`${String(passes)} passed, ${String(failures)} failed`)

  if (failures > 0) throw new Error(`E6 verification: ${String(failures)} checks failed`)
}
