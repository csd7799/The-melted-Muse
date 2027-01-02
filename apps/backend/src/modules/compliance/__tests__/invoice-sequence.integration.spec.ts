import { moduleIntegrationTestRunner } from '@medusajs/test-utils'
import { DOCUMENT_SERIES, findSequenceBreaks } from '@tmm/tax-invoice'

import { COMPLIANCE_MODULE } from '..'
import type ComplianceModuleService from '../service'

/**
 * Gap **G7**, risk **R11** — the gapless invoice sequence, **under concurrency**.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS THE ONE TEST A MANUAL WALK CANNOT REPLACE
 *
 * R11's mitigation is written as three things: *"gapless allocator; reconciliation
 * job; tested under load"*. The first two are code and are covered elsewhere —
 * `allocateDocumentNumber` in `../service.ts`, and `findSequenceBreaks` in
 * `@tmm/tax-invoice`, which has its own unit suite.
 *
 * The third cannot be. Every failure mode this file exists to catch is invisible
 * to a sequential test:
 *
 *   - `count(*) + 1` passes every single-threaded test ever written, and issues
 *     duplicates the moment two checkouts land in the same millisecond.
 *   - A `SELECT … FOR UPDATE` whose `FOR UPDATE` was dropped in a refactor looks
 *     identical in review and behaves identically until there is contention.
 *   - The `INSERT … ON CONFLICT DO NOTHING` that opens a financial year is only
 *     load-bearing on the *first* allocation of that year — which is exactly the
 *     moment two requests are most likely to arrive together, because a new
 *     financial year starts at midnight and orders queue behind it.
 *
 * So the whole point of this file is `Promise.all`. A version of these assertions
 * written with `await` in a loop would pass against a knowingly broken allocator.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **It needs a real Postgres.** `moduleIntegrationTestRunner` creates a database,
 * runs this module's migrations into it and tears it down. There is no fixture and
 * no in-memory substitute, deliberately: the guarantee under test *is* a Postgres
 * row lock, and a fake that implemented locking correctly would be testing the
 * fake.
 *
 * @see apps/backend/src/modules/compliance/service.ts — `allocateDocumentNumber`
 * @see packages/tax-invoice/src/sequence.ts — the format and `findSequenceBreaks`
 * @see docs/archive/e7-cart-checkout-payments.md §5 — the verification list this closes
 */

jest.setTimeout(60_000)

moduleIntegrationTestRunner<ComplianceModuleService>({
  moduleName: COMPLIANCE_MODULE,
  resolve: './src/modules/compliance',

  testSuite: ({ service }) => {
    /**
     * A financial year per test, so the suites cannot interfere.
     *
     * Not a shared year with a reset between tests: a reset is a `DELETE`, and this
     * module refuses `DELETE` on `invoice` by trigger. Using a fresh year is both
     * cheaper and closer to production, where a year is opened once and never
     * cleared.
     */
    let year = 2000

    const nextYear = (): string => {
      year += 1
      return `${String(year)}-${String((year + 1) % 100).padStart(2, '0')}`
    }

    describe('allocateDocumentNumber — sequential behaviour', () => {
      it('starts a fresh financial year at 1, not 0', async () => {
        const fy = nextYear()

        const first = await service.allocateDocumentNumber({
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
        })

        // Rule 46's series is one-based. An invoice numbered 000000 is one nobody
        // can explain to an assessing officer.
        expect(first).toBe(1)
      })

      it('increments', async () => {
        const fy = nextYear()

        const a = await service.allocateDocumentNumber({ series: 'INV', financialYear: fy })
        const b = await service.allocateDocumentNumber({ series: 'INV', financialYear: fy })

        expect(b).toBe(a + 1)
      })

      it('keeps the two series independent', async () => {
        const fy = nextYear()

        await service.allocateDocumentNumber({ series: 'INV', financialYear: fy })
        await service.allocateDocumentNumber({ series: 'INV', financialYear: fy })
        const crn = await service.allocateDocumentNumber({ series: 'CRN', financialYear: fy })

        /*
         * A credit note must not consume an invoice number. Sharing one counter
         * would punch a hole in the invoice series every time a refund was issued —
         * manufacturing the exact defect the mechanism exists to prevent.
         */
        expect(crn).toBe(1)
      })

      it('keeps two financial years independent', async () => {
        const first = nextYear()
        const second = nextYear()

        await service.allocateDocumentNumber({ series: 'INV', financialYear: first })
        await service.allocateDocumentNumber({ series: 'INV', financialYear: first })

        expect(await service.allocateDocumentNumber({ series: 'INV', financialYear: second })).toBe(1)
      })
    })

    describe('allocateDocumentNumber — under concurrency (R11)', () => {
      it('issues 50 concurrent allocations with no duplicate and no gap', async () => {
        const fy = nextYear()

        /*
         * `Promise.all`, not a loop. This is the whole test: fifty allocations in
         * flight at once against one counter row.
         *
         * A `count(*) + 1` allocator returns a set full of duplicates here and its
         * highest value is far below 50. A correct one serialises on the row and
         * returns exactly 1..50 in some order.
         */
        const ordinals = await Promise.all(
          Array.from({ length: 50 }, () =>
            service.allocateDocumentNumber({ series: 'INV', financialYear: fy }),
          ),
        )

        expect(ordinals).toHaveLength(50)

        // No duplicate — the violation seen from one side.
        expect(new Set(ordinals).size).toBe(50)

        // No gap — the same violation seen from the other. Asserted with the very
        // function §11.3's nightly reconciliation will use on live data.
        expect(findSequenceBreaks(ordinals)).toEqual([])

        // And the range is exactly 1..50, which the two assertions above do not
        // quite pin on their own: a set of 50 unique consecutive integers starting
        // at 7 would satisfy both.
        expect(Math.min(...ordinals)).toBe(1)
        expect(Math.max(...ordinals)).toBe(50)
      })

      it('opens a brand-new financial year exactly once under a concurrent first hit', async () => {
        const fy = nextYear()

        /*
         * The narrower race, and the one most likely to be missed.
         *
         * `allocateDocumentNumber` opens a year with `INSERT … ON CONFLICT DO
         * NOTHING` before it can lock anything — you cannot `FOR UPDATE` a row that
         * does not exist. Without the unique index on (series, financial_year),
         * twenty concurrent first-allocations each insert their **own** counter row,
         * then each lock their own copy, read `last_ordinal = 0`, and every one of
         * them returns **1**.
         *
         * A new financial year begins at midnight on 1 April with orders queued
         * behind it, so this is a realistic morning rather than a contrived one.
         */
        const ordinals = await Promise.all(
          Array.from({ length: 20 }, () =>
            service.allocateDocumentNumber({ series: 'CRN', financialYear: fy }),
          ),
        )

        expect(new Set(ordinals).size).toBe(20)
        expect(findSequenceBreaks(ordinals)).toEqual([])
      })

      it('does not let two series contend with each other', async () => {
        const fy = nextYear()

        const [invoices, creditNotes] = await Promise.all([
          Promise.all(
            Array.from({ length: 25 }, () =>
              service.allocateDocumentNumber({ series: 'INV', financialYear: fy }),
            ),
          ),
          Promise.all(
            Array.from({ length: 25 }, () =>
              service.allocateDocumentNumber({ series: 'CRN', financialYear: fy }),
            ),
          ),
        ])

        // Each series is intact on its own, and neither borrowed from the other.
        expect(findSequenceBreaks(invoices)).toEqual([])
        expect(findSequenceBreaks(creditNotes)).toEqual([])
        expect(Math.max(...invoices)).toBe(25)
        expect(Math.max(...creditNotes)).toBe(25)
      })
    })

    describe('issueInvoice — the document and its number commit together', () => {
      const basis = {
        placeOfSupply: '29',
        supplyType: 'intra_state' as const,
        lines: [{ line_id: 'li_1', hsn_code: '3406', quantity: 1 }],
        hsnSummary: [{ hsn_code: '3406', rate_bps: 1200 }],
        taxableMinor: 116_000,
        cgstMinor: 6_960,
        sgstMinor: 6_960,
        igstMinor: 0,
        taxMinor: 13_920,
        totalMinor: 129_920,
        hideInvoice: false,
        creditNoteOf: null,
      }

      it('writes a numbered document', async () => {
        const fy = nextYear()

        const issued = await service.issueInvoice({
          orderId: `ord_${fy}_a`,
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
          issuedOn: new Date('2026-10-18T09:00:00.000Z'),
          ...basis,
        })

        expect(issued.replayed).toBe(false)
        expect(issued.ordinal).toBe(1)
        // Rule 46 caps the serial at sixteen characters, and the format is pinned
        // in `@tmm/tax-invoice`. Both are asserted here against a real row.
        expect(issued.number).toMatch(/^INV\/\d{4}\/\d{6}$/)
        expect(issued.number.length).toBeLessThanOrEqual(16)
      })

      it('is idempotent for one order — a redelivered webhook issues no second invoice', async () => {
        const fy = nextYear()
        const orderId = `ord_${fy}_b`

        const first = await service.issueInvoice({
          orderId,
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
          issuedOn: new Date('2026-10-18T09:00:00.000Z'),
          ...basis,
        })

        const second = await service.issueInvoice({
          orderId,
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
          issuedOn: new Date('2026-10-18T09:05:00.000Z'),
          ...basis,
        })

        expect(second.replayed).toBe(true)
        expect(second.number).toBe(first.number)

        /*
         * And — the assertion that actually matters — the second call consumed **no
         * ordinal**. If it had, the next document would be numbered 3 and the series
         * would carry a gap for an invoice that was never issued.
         */
        const next = await service.allocateDocumentNumber({
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
        })
        expect(next).toBe(2)
      })

      it('leaves no gap when concurrent deliveries race on one order', async () => {
        const fy = nextYear()
        const orderId = `ord_${fy}_c`

        /*
         * `payment.captured` and `order.paid` arriving together for one payment.
         * The dedupe key in `@tmm/payments` collapses them, and this is the second
         * line of defence beneath it: even if both reach the service, one wins on
         * the unique index and the other must not leave a consumed-but-unissued
         * number behind it.
         *
         * A rejection is an acceptable outcome for the loser — the transaction
         * aborts on the constraint, which is the database deciding rather than the
         * application guessing. What is not acceptable is a gap.
         */
        const results = await Promise.allSettled([
          service.issueInvoice({
            orderId,
            series: DOCUMENT_SERIES.INVOICE,
            financialYear: fy,
            issuedOn: new Date('2026-10-18T09:00:00.000Z'),
            ...basis,
          }),
          service.issueInvoice({
            orderId,
            series: DOCUMENT_SERIES.INVOICE,
            financialYear: fy,
            issuedOn: new Date('2026-10-18T09:00:00.100Z'),
            ...basis,
          }),
        ])

        const succeeded = results.filter((result) => result.status === 'fulfilled')
        expect(succeeded.length).toBeGreaterThanOrEqual(1)

        const invoices = await service.listInvoices({ order_id: orderId })
        expect(invoices).toHaveLength(1)

        const issued = await service.listIssuedOrdinals({
          series: DOCUMENT_SERIES.INVOICE,
          financialYear: fy,
        })
        expect(findSequenceBreaks(issued)).toEqual([])
      })
    })

    describe('the invoice table refuses what the statute refuses', () => {
      it('is append-only — update and delete both throw', async () => {
        /*
         * The service narrows these to `never` and a database trigger enforces the
         * same rule. This asserts the *service* half; the trigger is asserted by the
         * migration existing, and by the fact that these calls never reach it.
         *
         * An issued tax document has no lifecycle. A mistake is corrected by a
         * credit note and a fresh invoice, which is what leaves the paper trail an
         * assessment needs.
         */
        await expect(service.updateInvoices()).rejects.toThrow(/append-only/i)
        await expect(service.deleteInvoices()).rejects.toThrow(/gap in a statutory series/i)
      })
    })
  },
})
