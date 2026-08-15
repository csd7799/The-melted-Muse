/**
 * §13.2 — "instrumented by step", and §34.1's version-controlled tracking plan.
 *
 * The instruction is one clause long and it is the most important clause on the
 * screen. A gift finder either converts or it is a four-question wall between a
 * customer and the catalogue, and **the difference is only visible per step**:
 * an aggregate completion rate of 38% cannot tell you whether the budget
 * question is scaring people off or the mood question is boring them, and those
 * two findings have opposite remedies.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE EVENT NAMES ARE A CLOSED UNION HERE RATHER THAN STRINGS AT CALL SITES
 *
 * §34.1 asks for the tracking plan to be version-controlled. A plan in a
 * spreadsheet describes events; this *is* the events. A renamed event breaks the
 * build rather than quietly ending a funnel report — which is the failure mode
 * that makes analytics untrustworthy six months in, because nobody can tell
 * whether the drop to zero was a product change or a rename.
 *
 * NO PII, EVER. The payloads carry answers from a closed vocabulary and counts.
 * §30.3's rule applies to analytics as much as to the database, and §43.4 adds
 * that money in an analytics payload is integer minor units like everywhere
 * else — a float here is the same bug it is anywhere.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { STEP_ORDER } from './steps.ts'
import type { Answers, Step } from './types.ts'

export const GIFT_FINDER_EVENTS = {
  STARTED: 'gift_finder_started',
  STEP_ANSWERED: 'gift_finder_step_answered',
  STEP_SKIPPED: 'gift_finder_step_skipped',
  SHORTLIST_SHOWN: 'gift_finder_shortlist_shown',
  SHORTLIST_SHARED: 'gift_finder_shortlist_shared',
  PRODUCT_OPENED: 'gift_finder_product_opened',
} as const

export type GiftFinderEventName =
  (typeof GIFT_FINDER_EVENTS)[keyof typeof GIFT_FINDER_EVENTS]

/**
 * One event, ready for the analytics port.
 *
 * `step_index` is one-based and present on every step event, because the funnel
 * has to be orderable by something other than the event name — and a report that
 * sorts `budget` before `occasion` alphabetically is a report that reads as a
 * drop-off where there is none.
 */
export type GiftFinderEvent =
  | { readonly name: 'gift_finder_started'; readonly entry_point: string }
  | {
      readonly name: 'gift_finder_step_answered'
      readonly step: Step
      readonly step_index: number
      readonly value: string
    }
  | {
      readonly name: 'gift_finder_step_skipped'
      readonly step: Step
      readonly step_index: number
    }
  | {
      readonly name: 'gift_finder_shortlist_shown'
      readonly code: string
      readonly result_count: number
      readonly relaxation_count: number
    }
  | { readonly name: 'gift_finder_shortlist_shared'; readonly code: string }
  | {
      readonly name: 'gift_finder_product_opened'
      readonly code: string
      readonly position: number
      readonly price_minor: number
    }

export function stepIndex(step: Step): number {
  return STEP_ORDER.indexOf(step) + 1
}

/** The event for answering a question. */
export function stepAnswered(step: Step, value: string): GiftFinderEvent {
  return {
    name: GIFT_FINDER_EVENTS.STEP_ANSWERED,
    step,
    step_index: stepIndex(step),
    value,
  }
}

/**
 * The event for skipping the optional question.
 *
 * A distinct event rather than an absent one. "Nobody answered the mood
 * question" and "nobody reached the mood question" are different findings, and
 * only the first is an argument for removing it.
 */
export function stepSkipped(step: Step): GiftFinderEvent {
  return { name: GIFT_FINDER_EVENTS.STEP_SKIPPED, step, step_index: stepIndex(step) }
}

/* ── The report ───────────────────────────────────────────────────────────── */

export type StepFunnelRow = {
  readonly step: Step
  readonly step_index: number
  readonly answered: number
  readonly skipped: number
  /** Sessions that reached this step and neither answered nor skipped it. */
  readonly dropped: number
}

/**
 * Turn a window of events into a per-step funnel.
 *
 * Sessions are counted, not events: a customer who changes their mind about the
 * occasion answers step one twice, and counting events would report more
 * completions of step one than starts of the finder.
 *
 * "Reached" is derived from the previous step rather than recorded, because
 * there is no reliable client-side event for "saw a question and left" — the
 * page unload that would carry it is exactly the request browsers drop.
 */
export function stepFunnel(
  sessions: readonly {
    readonly session_id: string
    readonly events: readonly GiftFinderEvent[]
  }[],
): readonly StepFunnelRow[] {
  return STEP_ORDER.map((step, index) => {
    let answered = 0
    let skipped = 0
    let reached = 0

    for (const session of sessions) {
      const touched = (name: GiftFinderEventName, target: Step): boolean =>
        session.events.some(
          (event) => event.name === name && 'step' in event && event.step === target,
        )

      const previous = STEP_ORDER[index - 1]
      const reachedThis =
        index === 0
          ? session.events.some((event) => event.name === GIFT_FINDER_EVENTS.STARTED)
          : previous !== undefined &&
            (touched(GIFT_FINDER_EVENTS.STEP_ANSWERED, previous) ||
              touched(GIFT_FINDER_EVENTS.STEP_SKIPPED, previous))

      if (!reachedThis) continue
      reached += 1

      if (touched(GIFT_FINDER_EVENTS.STEP_ANSWERED, step)) answered += 1
      else if (touched(GIFT_FINDER_EVENTS.STEP_SKIPPED, step)) skipped += 1
    }

    return {
      step,
      step_index: index + 1,
      answered,
      skipped,
      dropped: reached - answered - skipped,
    }
  })
}

/**
 * The events a completed run should have emitted, for a parity check in tests
 * and for the storefront to replay after a page reload.
 *
 * Built from the answers rather than accumulated, so a customer who reloads
 * mid-run does not lose their funnel position and does not double-count it
 * either — the same answers produce the same event list.
 */
export function eventsFor(answers: Answers, entryPoint: string): readonly GiftFinderEvent[] {
  const events: GiftFinderEvent[] = [
    { name: GIFT_FINDER_EVENTS.STARTED, entry_point: entryPoint },
  ]

  for (const step of STEP_ORDER) {
    const value = answers[step]
    events.push(value === undefined ? stepSkipped(step) : stepAnswered(step, value))
  }

  return events
}
