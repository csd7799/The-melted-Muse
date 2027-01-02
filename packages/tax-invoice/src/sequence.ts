/**
 * Roadmap gap **G7** — the gapless invoice sequence.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A GAP IS A STATUTORY PROBLEM AND NOT A COSMETIC ONE
 *
 * Rule 46 of the CGST Rules requires a tax invoice to carry a *"consecutive
 * serial number ... unique for a financial year"*. Consecutive is the operative
 * word: number 47 missing between 46 and 48 is, to an assessing officer, an
 * invoice that was issued and then suppressed. The burden of proving otherwise
 * falls on the business, and "our allocator had a race condition" is not a
 * defence that removes the burden.
 *
 * The roadmap names the naive failure directly: **`count(*) + 1` breaks under
 * concurrency**. Two checkouts completing in the same millisecond both read 46
 * and both issue 47 — a duplicate, which is the same violation from the other
 * direction. Adding a unique index turns the duplicate into a crash *after* the
 * payment has settled, which is worse than either.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DIVISION OF LABOUR, WHICH IS THE POINT OF THIS FILE
 *
 * Gaplessness cannot be achieved in a pure function. It is a property of a row
 * lock: `SELECT ... FOR UPDATE` on the `invoice_sequence` row for the financial
 * year, increment, insert the invoice, commit. That statement lives in
 * `apps/backend/src/modules/compliance/service.ts#allocateInvoiceNumber`.
 *
 * What lives *here* is everything about the sequence that a lock does not give
 * you and that goes wrong silently:
 *
 *   1. **Which financial year a date belongs to** — April to March, not January
 *      to December, and the boundary is where this is got wrong.
 *   2. **The printed format**, so two code paths cannot render the same number
 *      differently.
 *   3. **The reconciliation check** — §11.3's daily job needs to *prove* the
 *      series is intact, and a lock that was correct every time still has to be
 *      demonstrated to have been.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see docs/architecture/erd.md §6 — `invoice_sequence`, `invoice`
 * @see IMPLEMENTATION_ROADMAP.md G7, R11
 */

import { TaxDataError } from './place-of-supply.ts'

/**
 * An Indian financial year, printed as it appears on the invoice: `2026-27`.
 *
 * A string rather than a start year integer, because it is what is printed and
 * what the sequence is keyed by. Deriving the display from an integer at three
 * call sites is how `2026-27` and `2026-2027` end up on invoices from the same
 * month.
 */
export type FinancialYear = string

const FY_PATTERN = /^(\d{4})-(\d{2})$/

/**
 * Which Indian financial year a date falls in. April 1 to March 31.
 *
 * **The input is a calendar date, not an instant**, and that is deliberate. An
 * order paid at 23:40 IST on 31 March is a `2025-26` invoice; the same moment is
 * 18:10 UTC on 31 March, which a naive `Date.getUTCFullYear()` also puts in
 * `2025-26` — but an order paid at 05:30 IST on 1 April is 00:00 UTC on 1 April,
 * and one paid at 03:00 IST on 1 April is **21:30 UTC on 31 March**, which the
 * naive version files in the *previous* financial year.
 *
 * That is a real gap in a real series, on the one day of the year when it is
 * least noticeable and most expensive. So this function refuses to accept an
 * instant: the caller converts to an IST calendar date first, deliberately, and
 * `istCalendarDate` below is how.
 */
export function financialYearOf(date: IsoDate): FinancialYear {
  const { year, month } = parseIsoDate(date)

  // April (4) starts the year. January to March belong to the year that began
  // the previous April.
  const startYear = month >= 4 ? year : year - 1
  const endShort = String((startYear + 1) % 100).padStart(2, '0')

  return `${startYear}-${endShort}`
}

/** `YYYY-MM-DD`, in the seller's own timezone. */
export type IsoDate = string

/**
 * The IST calendar date for an instant.
 *
 * India has a single timezone and no daylight saving, so this is a fixed
 * +05:30 offset and not a timezone database lookup — which is why it can live in
 * a zero-dependency package at all. If the business ever invoices from a second
 * country, this is the function that must grow a real timezone, and the failure
 * it would otherwise produce is the 31 March one described above.
 */
export function istCalendarDate(instant: Date): IsoDate {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new TaxDataError('Cannot take an IST calendar date from an invalid Date.')
  }

  const IST_OFFSET_MS = 5.5 * 3_600_000
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS)

  const year = shifted.getUTCFullYear()
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const day = String(shifted.getUTCDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

/* ── The printed number ───────────────────────────────────────────────────── */

/**
 * Two independent series, and they must stay independent.
 *
 * A credit note is not an invoice with a minus sign; it is its own document with
 * its own consecutive series, referencing the invoice it reverses. Sharing one
 * counter would put gaps in the invoice series every time a refund was issued —
 * manufacturing the exact defect this file exists to prevent.
 */
export const DOCUMENT_SERIES = {
  INVOICE: 'INV',
  CREDIT_NOTE: 'CRN',
} as const

export type DocumentSeries = (typeof DOCUMENT_SERIES)[keyof typeof DOCUMENT_SERIES]

/**
 * Rule 46's ceiling on the serial number's length: sixteen characters.
 *
 * This is the constraint that shapes the format, and it is tighter than it
 * looks. The obvious rendering — `TMM/INV/2026-27/000047` — is twenty-two
 * characters and is therefore not a legal serial, however good it looks on a
 * PDF. So the seller prefix is dropped (the legal name and GSTIN are printed
 * elsewhere on the invoice; Rule 46 does not ask for them in the serial) and the
 * financial year is carried in four digits rather than seven.
 *
 * `INV/2627/000047` — fifteen characters, one to spare.
 */
export const MAX_SERIAL_LENGTH = 16

/**
 * The ordinal width. Six digits is 999,999 documents in one financial year —
 * three orders a minute, continuously, for a year — which this business will not
 * reach, and the width is fixed so that numbers sort lexically the way they sort
 * numerically.
 */
const ORDINAL_WIDTH = 6

/** `2026-27` → `2627`, the four-digit form the serial has room for. */
export function financialYearShort(financial_year: FinancialYear): string {
  assertFinancialYear(financial_year)
  const [start, end] = financial_year.split('-') as [string, string]
  return `${start.slice(2)}${end}`
}

/** The inverse of {@link financialYearShort}. `2627` → `2026-27`. */
export function financialYearFromShort(short: string): FinancialYear {
  if (!/^\d{4}$/.test(short)) {
    throw new TaxDataError(`\`${short}\` is not a four-digit financial year, as in \`2627\`.`)
  }

  // Two-digit years are unambiguous for a business founded in this century and
  // this one is pinned to the 2000s rather than to a sliding window: a window
  // would silently re-interpret archived invoice numbers at some future
  // boundary, and an invoice number that changes meaning is worse than one that
  // stops working in 2100.
  const startShort = short.slice(0, 2)
  const endShort = short.slice(2)
  const financial_year = `20${startShort}-${endShort}`

  assertFinancialYear(financial_year)
  return financial_year
}

/**
 * Render one document number: `INV/2627/000047`.
 *
 * Slashes are permitted by Rule 46 (which allows alphanumerics, hyphen and
 * slash) and are what make the parts legible to a human reading a bank
 * statement. There is exactly one renderer so that the PDF, the email, the admin
 * list and the GSTR export cannot disagree about the same document — and one
 * length check, so a format change that breaks the cap fails here rather than on
 * a filed return.
 */
export function formatDocumentNumber(input: {
  readonly series: DocumentSeries
  readonly financial_year: FinancialYear
  readonly ordinal: number
}): string {
  assertOrdinal(input.ordinal)

  const number = `${input.series}/${financialYearShort(input.financial_year)}/${String(
    input.ordinal,
  ).padStart(ORDINAL_WIDTH, '0')}`

  if (number.length > MAX_SERIAL_LENGTH) {
    throw new TaxDataError(
      `Document number \`${number}\` is ${number.length} characters. Rule 46 caps a tax invoice ` +
        `serial at ${MAX_SERIAL_LENGTH}. Shorten the format — do not truncate at the point of ` +
        'printing, which would produce two documents carrying one number.',
    )
  }

  return number
}

/** The inverse, for reading a number back off a document or a bank statement. */
export function parseDocumentNumber(value: string): {
  readonly series: DocumentSeries
  readonly financial_year: FinancialYear
  readonly ordinal: number
} {
  const parts = value.split('/')
  const [series, short, ordinal] = parts

  if (
    parts.length !== 3 ||
    series === undefined ||
    short === undefined ||
    ordinal === undefined ||
    !isDocumentSeries(series)
  ) {
    throw new TaxDataError(
      `\`${value}\` is not a document number this system issued. Expected ` +
        `<${Object.values(DOCUMENT_SERIES).join('|')}>/<FY>/<ordinal>, as in INV/2627/000047.`,
    )
  }

  const parsed = Number(ordinal)
  assertOrdinal(parsed)

  return { series, financial_year: financialYearFromShort(short), ordinal: parsed }
}

function isDocumentSeries(value: string): value is DocumentSeries {
  return (Object.values(DOCUMENT_SERIES) as readonly string[]).includes(value)
}

/* ── The allocator's contract, and the reconciliation that checks it ──────── */

/**
 * The next ordinal in a series, given the last one issued.
 *
 * Trivial arithmetic with a non-trivial precondition, which is the reason it is
 * a named function rather than `+ 1` at the call site: **the caller must hold the
 * row lock**. This function cannot check that, so it says so here and the
 * service that calls it takes the lock in the same statement it reads
 * `last_ordinal` from. Written inline, the increment looks safe on its own and
 * the lock becomes something a later edit can drop without anything reading
 * wrong.
 *
 * A financial year with no invoices yet starts at 1, not 0 — Rule 46's series is
 * one-based and an invoice numbered 000000 is one nobody can explain.
 */
export function nextOrdinal(last_ordinal: number | null): number {
  if (last_ordinal === null) return 1

  assertOrdinal(last_ordinal)
  return last_ordinal + 1
}

export type SequenceBreak =
  | { readonly kind: 'gap'; readonly after: number; readonly before: number }
  | { readonly kind: 'duplicate'; readonly ordinal: number }
  | { readonly kind: 'does_not_start_at_one'; readonly first: number }

/**
 * §11.3's daily reconciliation, on the invoice series.
 *
 * A row lock that has been correct every time still has to be *demonstrated* to
 * have been — by a job that reads the series back and proves it is intact,
 * rather than by an argument about the lock. Risk **R11** asks for exactly this
 * ("gapless allocator; reconciliation job; tested under load"), and this is the
 * half of it that a database cannot assert about itself.
 *
 * Returns every break, not the first: one incident usually leaves several, and
 * an operator who fixes one and re-runs to find another loses the shape of what
 * happened.
 */
export function findSequenceBreaks(ordinals: readonly number[]): readonly SequenceBreak[] {
  if (ordinals.length === 0) return []

  const sorted = [...ordinals].sort((a, b) => a - b)
  const breaks: SequenceBreak[] = []

  const first = sorted[0] as number
  assertOrdinal(first)
  if (first !== 1) {
    breaks.push({ kind: 'does_not_start_at_one', first })
  }

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1] as number
    const current = sorted[index] as number
    assertOrdinal(current)

    if (current === previous) {
      breaks.push({ kind: 'duplicate', ordinal: current })
    } else if (current > previous + 1) {
      breaks.push({ kind: 'gap', after: previous, before: current })
    }
  }

  return breaks
}

/* ── Assertions ───────────────────────────────────────────────────────────── */

export function assertFinancialYear(value: FinancialYear): void {
  const match = FY_PATTERN.exec(value)
  if (match === null) {
    throw new TaxDataError(
      `\`${value}\` is not a financial year. The format is \`2026-27\` — four digits, a hyphen, ` +
        'and the last two digits of the following year.',
    )
  }

  const startYear = Number(match[1])
  const endShort = Number(match[2])

  if ((startYear + 1) % 100 !== endShort) {
    throw new TaxDataError(
      `\`${value}\` names two years that are not consecutive. A financial year runs from April of ` +
        'one year to March of the next.',
    )
  }
}

function assertOrdinal(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new TaxDataError(
      `Document ordinal is ${value}. The series is one-based and whole — an invoice numbered 0 ` +
        'or 1.5 is one nobody can explain to an assessing officer.',
    )
  }
}

function parseIsoDate(date: IsoDate): { readonly year: number; readonly month: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (match === null) {
    throw new TaxDataError(
      `\`${date}\` is not an ISO calendar date (YYYY-MM-DD). Pass a calendar date, not an ` +
        'instant — see `istCalendarDate` and the 31 March note above it.',
    )
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new TaxDataError(`\`${date}\` is not a real calendar date.`)
  }

  return { year, month }
}
