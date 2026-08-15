/**
 * Gap **G7** — the gapless invoice sequence.
 *
 * The block that matters most is the financial-year boundary. An order paid at
 * 03:00 IST on 1 April is 21:30 UTC on **31 March**, and a naive
 * `getUTCFullYear()` files it in the previous financial year — producing a real
 * gap in a real series, on the one day of the year when it is least noticeable
 * and most expensive to explain.
 *
 * The second is `formatDocumentNumber`'s length check. Rule 46 caps a serial at
 * sixteen characters; the obvious rendering is twenty-two, and a format that
 * exceeds the cap is not something that fails at review — it fails on a filed
 * return.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { TaxDataError } from './place-of-supply.ts'
import {
  DOCUMENT_SERIES,
  MAX_SERIAL_LENGTH,
  assertFinancialYear,
  financialYearFromShort,
  financialYearOf,
  financialYearShort,
  findSequenceBreaks,
  formatDocumentNumber,
  istCalendarDate,
  nextOrdinal,
  parseDocumentNumber,
} from './sequence.ts'

describe('the financial year runs April to March', () => {
  it('puts April in the year that starts then', () => {
    assert.equal(financialYearOf('2026-04-01'), '2026-27')
  })

  it('puts March in the year that started the previous April', () => {
    assert.equal(financialYearOf('2027-03-31'), '2026-27')
  })

  it('flips on 1 April and not on 1 January', () => {
    assert.equal(financialYearOf('2027-03-31'), '2026-27')
    assert.equal(financialYearOf('2027-04-01'), '2027-28')
    assert.equal(financialYearOf('2027-01-01'), '2026-27')
  })

  it('rolls the two-digit end year over a century boundary', () => {
    assert.equal(financialYearOf('2099-04-01'), '2099-00')
  })

  it('refuses an instant dressed as a date', () => {
    assert.throws(() => financialYearOf('2026-04-01T00:00:00Z'), TaxDataError)
    assert.throws(() => financialYearOf('01/04/2026'), TaxDataError)
  })
})

describe('istCalendarDate — the 31 March trap', () => {
  it('gives 1 April IST for an instant that is still 31 March in UTC', () => {
    // 03:00 IST on 1 April 2027 is 21:30 UTC on 31 March 2027.
    const instant = new Date('2027-03-31T21:30:00.000Z')

    assert.equal(istCalendarDate(instant), '2027-04-01')
    assert.equal(
      financialYearOf(istCalendarDate(instant)),
      '2027-28',
      'a UTC reading would file this in 2026-27 and leave a gap in the new series',
    )
  })

  it('gives 31 March IST for an instant late on 31 March', () => {
    // 23:40 IST on 31 March 2027 is 18:10 UTC the same day.
    assert.equal(istCalendarDate(new Date('2027-03-31T18:10:00.000Z')), '2027-03-31')
    assert.equal(financialYearOf(istCalendarDate(new Date('2027-03-31T18:10:00.000Z'))), '2026-27')
  })

  it('crosses midnight IST correctly at the start of a day', () => {
    // 00:00 IST on 19 October is 18:30 UTC on 18 October.
    assert.equal(istCalendarDate(new Date('2026-10-18T18:30:00.000Z')), '2026-10-19')
  })

  it('refuses an invalid Date', () => {
    assert.throws(() => istCalendarDate(new Date('nonsense')), TaxDataError)
  })
})

describe('the printed document number', () => {
  it('renders as SERIES/FY/ordinal', () => {
    assert.equal(
      formatDocumentNumber({
        series: DOCUMENT_SERIES.INVOICE,
        financial_year: '2026-27',
        ordinal: 47,
      }),
      'INV/2627/000047',
    )
  })

  it('fits inside Rule 46s sixteen-character cap, with the largest ordinal', () => {
    const number = formatDocumentNumber({
      series: DOCUMENT_SERIES.CREDIT_NOTE,
      financial_year: '2026-27',
      ordinal: 999_999,
    })

    assert.ok(
      number.length <= MAX_SERIAL_LENGTH,
      `${number} is ${number.length} characters, over the ${MAX_SERIAL_LENGTH} cap`,
    )
  })

  it('keeps credit notes in their own series', () => {
    const invoice = formatDocumentNumber({
      series: DOCUMENT_SERIES.INVOICE,
      financial_year: '2026-27',
      ordinal: 47,
    })
    const creditNote = formatDocumentNumber({
      series: DOCUMENT_SERIES.CREDIT_NOTE,
      financial_year: '2026-27',
      ordinal: 47,
    })

    assert.notEqual(invoice, creditNote, 'a shared counter puts gaps in the invoice series')
  })

  it('round-trips through the parser', () => {
    const parts = { series: DOCUMENT_SERIES.INVOICE, financial_year: '2026-27', ordinal: 47 } as const
    assert.deepEqual(parseDocumentNumber(formatDocumentNumber(parts)), parts)
  })

  it('refuses a number this system did not issue', () => {
    assert.throws(() => parseDocumentNumber('TMM/INV/2026-27/47'), TaxDataError)
    assert.throws(() => parseDocumentNumber('XYZ/2627/000047'), TaxDataError)
    assert.throws(() => parseDocumentNumber('INV/2627'), TaxDataError)
  })

  it('refuses an ordinal of zero or a fraction', () => {
    assert.throws(
      () =>
        formatDocumentNumber({
          series: DOCUMENT_SERIES.INVOICE,
          financial_year: '2026-27',
          ordinal: 0,
        }),
      TaxDataError,
    )
    assert.throws(
      () =>
        formatDocumentNumber({
          series: DOCUMENT_SERIES.INVOICE,
          financial_year: '2026-27',
          ordinal: 1.5,
        }),
      TaxDataError,
    )
  })
})

describe('the four-digit financial year', () => {
  it('round-trips', () => {
    assert.equal(financialYearShort('2026-27'), '2627')
    assert.equal(financialYearFromShort('2627'), '2026-27')
  })

  it('round-trips across the century roll', () => {
    assert.equal(financialYearShort('2099-00'), '9900')
    assert.equal(financialYearFromShort('9900'), '2099-00')
  })

  it('refuses anything that is not four digits', () => {
    assert.throws(() => financialYearFromShort('262'), TaxDataError)
    assert.throws(() => financialYearFromShort('26-27'), TaxDataError)
  })

  it('refuses a financial year naming two non-consecutive years', () => {
    assert.throws(() => assertFinancialYear('2026-29'), TaxDataError)
    assert.throws(() => assertFinancialYear('2026-2027'), TaxDataError)
  })
})

describe('nextOrdinal', () => {
  it('starts a fresh financial year at one, not zero', () => {
    assert.equal(nextOrdinal(null), 1)
  })

  it('increments', () => {
    assert.equal(nextOrdinal(46), 47)
  })

  it('refuses a last ordinal that was never legal', () => {
    assert.throws(() => nextOrdinal(0), TaxDataError)
    assert.throws(() => nextOrdinal(-1), TaxDataError)
  })
})

describe('findSequenceBreaks — §11.3s proof that the series is intact', () => {
  it('passes an intact series', () => {
    assert.deepEqual([...findSequenceBreaks([1, 2, 3, 4, 5])], [])
  })

  it('passes an intact series given out of order', () => {
    assert.deepEqual([...findSequenceBreaks([3, 1, 5, 4, 2])], [])
  })

  it('passes an empty financial year', () => {
    assert.deepEqual([...findSequenceBreaks([])], [])
  })

  it('reports a gap with both sides of it', () => {
    assert.deepEqual(
      [...findSequenceBreaks([1, 2, 4])],
      [{ kind: 'gap', after: 2, before: 4 }],
    )
  })

  it('reports a duplicate — the other half of the concurrency failure', () => {
    assert.deepEqual([...findSequenceBreaks([1, 2, 2, 3])], [{ kind: 'duplicate', ordinal: 2 }])
  })

  it('reports a series that does not start at one', () => {
    assert.deepEqual(
      [...findSequenceBreaks([2, 3])],
      [{ kind: 'does_not_start_at_one', first: 2 }],
    )
  })

  it('reports every break, not the first — one incident usually leaves several', () => {
    assert.equal(findSequenceBreaks([2, 4, 4, 7]).length, 4)
  })

  it('refuses an ordinal that was never legal, rather than reporting it as a gap', () => {
    assert.throws(() => findSequenceBreaks([1, 2.5]), TaxDataError)
  })
})
