/**
 * The Melted Muse — Calendar arithmetic
 *
 * Date maths on `YYYY-MM-DD` strings, with no dependency and no clock.
 *
 * `Date` is used only as a calendar calculator through `Date.UTC` — never as a
 * source of "now", and never in local time. Local-time `Date` arithmetic across
 * a date boundary is the classic way an order placed at 23:50 gets promised a
 * day early, and it only ever reproduces at 23:50.
 *
 * @see §36.1 Dispatch cut-offs
 * @see §38.2 Festive calendar
 */

import { DeliveryDataError, type IsoDate, type WorkingCalendar } from './types.ts'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

export function assertIsoDate(value: string, label = 'date'): void {
  const match = ISO_DATE.exec(value)
  if (match === null) {
    throw new DeliveryDataError(`Invalid ${label}: "${value}". Expected YYYY-MM-DD.`)
  }
  // Rejects 2026-02-30, which the regex alone happily accepts.
  if (toIsoDate(toEpochDay(value)) !== value) {
    throw new DeliveryDataError(`Invalid ${label}: "${value}" is not a real calendar date.`)
  }
}

function toEpochDay(date: IsoDate): number {
  const match = ISO_DATE.exec(date)
  if (match === null) throw new DeliveryDataError(`Invalid date: "${date}".`)
  const [, year, month, day] = match
  return Date.UTC(Number(year), Number(month) - 1, Number(day)) / MS_PER_DAY
}

function toIsoDate(epochDay: number): IsoDate {
  const value = new Date(epochDay * MS_PER_DAY)
  const year = String(value.getUTCFullYear()).padStart(4, '0')
  const month = String(value.getUTCMonth() + 1).padStart(2, '0')
  const day = String(value.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return toIsoDate(toEpochDay(date) + days)
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return toEpochDay(to) - toEpochDay(from)
}

/** 0 = Sunday, matching `getUTCDay()`. */
export function dayOfWeek(date: IsoDate): number {
  return new Date(toEpochDay(date) * MS_PER_DAY).getUTCDay()
}

export function isWorkingDay(date: IsoDate, calendar: WorkingCalendar): boolean {
  if (calendar.weeklyOffDays.includes(dayOfWeek(date))) return false
  return !calendar.holidays.includes(date)
}

/** The given date if it is a working day, otherwise the next one that is. */
export function nextWorkingDay(
  date: IsoDate,
  calendar: WorkingCalendar,
  maxSearchDays: number,
): IsoDate {
  let candidate = date
  for (let step = 0; step <= maxSearchDays; step++) {
    if (isWorkingDay(candidate, calendar)) return candidate
    candidate = addDays(candidate, 1)
  }
  throw new DeliveryDataError(
    `No working day found within ${maxSearchDays} days of ${date}. Check the holiday calendar — this usually means every weekday is marked a holiday.`,
  )
}

/**
 * ISO dates compare correctly as strings — `'2026-11-08' < '2026-11-09'` — which
 * is why they are strings here rather than `Date` objects. Named so the intent
 * survives someone later "fixing" the comparison.
 */
export function isOnOrBefore(a: IsoDate, b: IsoDate): boolean {
  return a <= b
}

export function isAfter(a: IsoDate, b: IsoDate): boolean {
  return a > b
}
