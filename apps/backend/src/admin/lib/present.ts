/**
 * Presentation helpers shared by the E8 screens.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FORMATTING ONLY. NO RULES.
 *
 * Nothing in this file decides anything. Severity, tone, tile order, queue order
 * and which actions are legal all arrive from the server, computed by
 * `@tmm/operations` and `@tmm/order-lifecycle`. This turns those answers into
 * strings and colour names.
 *
 * The line matters because it is the one that erodes. A `if (hours > 24) return
 * 'red'` added here for a quick fix is a second copy of §36.1's threshold, in a
 * browser bundle, that nothing tests — and it will disagree with the queue it
 * sits next to within a sprint.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Every colour here is a `@medusajs/ui` semantic name, never a value (§5.1). */
export type BadgeColour = 'green' | 'orange' | 'red' | 'grey' | 'blue' | 'purple'

/** `@tmm/operations` tile tones → the dashboard's badge colours. */
export function toneColour(tone: string): BadgeColour {
  if (tone === 'urgent') return 'red'
  if (tone === 'attention') return 'orange'
  return 'green'
}

/** §36.1 severities → badge colours. Same three-step scale, same reason. */
export function severityColour(severity: string): BadgeColour {
  if (severity === 'critical') return 'red'
  if (severity === 'high') return 'orange'
  return 'grey'
}

/** §37.1 SLA status → badge colours. */
export function slaColour(sla: string): BadgeColour {
  if (sla === 'breached') return 'red'
  if (sla === 'due_soon') return 'orange'
  return 'green'
}

/**
 * A §43.3 state as a person reads it.
 *
 * Derived from the string rather than held as a lookup table: a table would
 * silently render a new state as blank, and a blank cell on an operations screen
 * reads as a broken row rather than as a state nobody has labelled yet.
 */
export function stateLabel(state: string): string {
  return state.replace(/_/g, ' ').replace(/^./, (first) => first.toUpperCase())
}

/** An event, as a button caption. Same derivation, same reason. */
export function eventLabel(event: string): string {
  return stateLabel(event)
}

/**
 * Integer paise → a rupee string.
 *
 * §43.4: money is integer minor units at every layer. The division happens here,
 * at the last possible moment, and the result is never sent anywhere or compared
 * — it is a string for a person to read.
 */
export function formatMinor(minor: number, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(minor / 100)
}

/**
 * Basis points → a percentage, or a dash.
 *
 * `null` means the denominator was zero, and `@tmm/operations` is deliberate
 * about the difference: "0%" is an emergency and "not computable" is a Tuesday.
 * The dash is what keeps them distinguishable on screen.
 */
export function formatBasisPoints(basisPoints: number | null): string {
  return basisPoints === null ? '—' : `${(basisPoints / 100).toFixed(1)}%`
}

/** Hours as a duration a person would say out loud. */
export function formatHours(hours: number): string {
  if (hours < 1) return 'under an hour'
  if (hours < 48) return `${String(hours)}h`

  const days = Math.floor(hours / 24)
  const remainder = hours % 24
  return remainder === 0 ? `${String(days)}d` : `${String(days)}d ${String(remainder)}h`
}

/** A tile value, or a dash when the number could not be computed at all. */
export function formatCount(value: number | null): string {
  return value === null ? '—' : String(value)
}
