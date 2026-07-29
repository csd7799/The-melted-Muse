/**
 * The Melted Muse — The order lifecycle machine
 *
 * The only legal writer of `order.lifecycle_state` (DECISIONS.md D4). No screen,
 * no service and no migration writes that column; they all call `transition()`
 * and persist what it returns.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW A CALLER USES THIS
 *
 *   const outcome = transition({ state: order.lifecycle_state, event, context,
 *                                actor, occurredAt })
 *
 *   if (!outcome.ok) { writeAudit(outcome.audit); throw new Refused(outcome) }
 *
 *   await db.transaction(async (tx) => {
 *     await tx.orders.update(orderId, { lifecycle_state: outcome.to })
 *     await tx.auditLog.insert(outcome.audit)          // §28.3, append-only
 *     await tx.outbox.insertAll(outcome.effects)       // I4 — effects dispatch
 *   })
 *
 * The state write, the audit row and the effect dispatch are one transaction.
 * That is the whole reason this function performs no I/O: it cannot be inside
 * the caller's transaction and also own its own.
 *
 * Idempotency (§43.4) lives one layer up, in the `idempotency_key` table — a
 * pure function cannot know that it has been called before with the same
 * webhook id, and pretending otherwise would put replay protection somewhere it
 * cannot survive a process restart.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §43.3, §43.4
 * @see DECISIONS.md D4, D6
 */

import {
  EFFECTS,
  REFUSAL_CODES,
  type Actor,
  type Effect,
  type OrderLifecycleContext,
  type RefusalCode,
  type TransitionAudit,
  type TransitionInput,
  type TransitionApplied,
  type TransitionOutcome,
} from './context.ts'
import { ORDER_EVENTS, type OrderEvent } from './events.ts'
import { REFUSAL_RULES, TRANSITIONS } from './transitions.ts'
import {
  INITIAL_STATE,
  isTerminalState,
  type OrderLifecycleState,
} from './states.ts'

/* ========================================================================== *
 * AUDIT CONSTRUCTION
 *
 * Built for applied AND refused outcomes. §43.3: exceptions must "appear in the
 * data" — a refusal that leaves no trace is an exception that never happened.
 * ========================================================================== */

function buildAudit(
  input: Pick<TransitionInput, 'event' | 'actor' | 'occurredAt' | 'reason'> & {
    readonly orderId: string
    readonly from: OrderLifecycleState
  },
  to: OrderLifecycleState | null,
  refusalCode?: RefusalCode,
): TransitionAudit {
  return {
    orderId: input.orderId,
    event: input.event,
    from: input.from,
    to,
    actor: input.actor,
    occurredAt: input.occurredAt,
    outcome: to === null ? 'refused' : 'applied',
    ...(refusalCode === undefined ? {} : { refusalCode }),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  }
}

function refuse(
  input: TransitionInput,
  code: RefusalCode,
  message: string,
  effects: readonly Effect[] = [],
): TransitionOutcome {
  return {
    ok: false,
    from: input.state,
    code,
    message,
    effects,
    audit: buildAudit(
      { ...input, orderId: input.context.orderId, from: input.state },
      null,
      code,
    ),
  }
}

/* ========================================================================== *
 * ORDER CREATION — §43.3's first row, which has no `from` state
 * ========================================================================== */

export interface OpenOrderInput {
  readonly context: OrderLifecycleContext
  readonly actor: Actor
  readonly occurredAt: string
}

/**
 * "— / Checkout submitted / `pending_payment` / Stock reserved with a
 * time-to-live; the reservation is released automatically if payment does not
 * confirm."
 *
 * Separate from `transition()` because it is the one row with no source state.
 * Modelling it as a transition would require a fake `none` state that every
 * exhaustiveness check would then have to special-case.
 *
 * **Returns `TransitionApplied`, not `TransitionOutcome`.** Opening an order has
 * no source state to be illegal from, no guard to fail and no actor to be
 * unauthorised — the body returns `ok: true` unconditionally, and every refusal
 * path belongs to `transition()`. Declaring the union here would have been
 * honest only if a refusal were reachable; because it is not, it forced every
 * caller to narrow against a branch that cannot occur, and callers that skipped
 * the narrowing did not compile (`opened.to` on a `TransitionRefused`).
 */
export function openOrder(input: OpenOrderInput): TransitionApplied {
  return {
    ok: true,
    from: INITIAL_STATE,
    to: INITIAL_STATE,
    effects: [EFFECTS.RESERVE_STOCK_WITH_TTL],
    audit: buildAudit(
      {
        orderId: input.context.orderId,
        from: INITIAL_STATE,
        event: ORDER_EVENTS.CHECKOUT_SUBMITTED,
        actor: input.actor,
        occurredAt: input.occurredAt,
      },
      INITIAL_STATE,
    ),
  }
}

/* ========================================================================== *
 * THE TRANSITION FUNCTION
 * ========================================================================== */

export function transition(input: TransitionInput): TransitionOutcome {
  const { state, event, context, actor } = input

  /* 1. Order creation is not a transition. */
  if (event === ORDER_EVENTS.CHECKOUT_SUBMITTED) {
    return refuse(
      input,
      REFUSAL_CODES.ILLEGAL_TRANSITION,
      'An order is created by `openOrder()`, not by transitioning an existing one. §43.3\'s first row has no source state.',
    )
  }

  /* 2. Terminal states accept nothing. Checked before the table so that a new
   *    row can never accidentally reanimate a cancelled or delivered order. */
  if (isTerminalState(state)) {
    return refuse(
      input,
      REFUSAL_CODES.TERMINAL_STATE,
      `Order is in terminal state \`${state}\`; no further transition is legal.`,
    )
  }

  /* 3. Candidate rows for this (state, event) pair. */
  const candidates = TRANSITIONS.filter(
    (rule) => rule.from === state && rule.event === event,
  )

  if (candidates.length > 0) {
    /* 3a. Authorisation before guards — a role that may not act should be told
     *     so, not told why its guard failed (§30.1 least privilege). */
    const authorised = candidates.filter((rule) =>
      rule.allowedActors.includes(actor.role),
    )

    if (authorised.length === 0) {
      return refuse(
        input,
        REFUSAL_CODES.NOT_AUTHORISED,
        `Role \`${actor.role}\` may not cause \`${event}\` from \`${state}\`.`,
      )
    }

    /* 3b. Guards. `skip` selects between rows; `refuse` stops the transition. */
    let firstRefusal: { code: RefusalCode; message: string } | undefined

    for (const rule of authorised) {
      const result = rule.guard?.(context) ?? { kind: 'pass' as const }

      if (result.kind === 'pass') {
        return {
          ok: true,
          from: state,
          to: rule.to,
          effects: rule.effects,
          audit: buildAudit(
            { ...input, orderId: context.orderId, from: state },
            rule.to,
          ),
        }
      }

      if (result.kind === 'refuse' && firstRefusal === undefined) {
        firstRefusal = { code: result.code, message: result.message }
      }
    }

    if (firstRefusal !== undefined) {
      return refuse(input, firstRefusal.code, firstRefusal.message)
    }

    /* Every candidate skipped. Only reachable if a selector set is incomplete —
     * i.e. a bug in the table, not a legitimate outcome. Surfaced loudly rather
     * than silently swallowed. */
    return refuse(
      input,
      REFUSAL_CODES.ILLEGAL_TRANSITION,
      `No rule for \`${event}\` from \`${state}\` matched the order's context. This indicates an incomplete selector set in the transition table.`,
    )
  }

  /* 4. An explicit, documented "no" — §43.3's `refused` row and its sibling. */
  const refusalRule = REFUSAL_RULES.find(
    (rule) =>
      rule.from.includes(state) &&
      rule.event === event &&
      (rule.when?.(context) ?? true),
  )

  if (refusalRule !== undefined) {
    return refuse(input, refusalRule.code, refusalRule.message, refusalRule.effects)
  }

  /* 5. Not in the table at all. */
  return refuse(
    input,
    REFUSAL_CODES.ILLEGAL_TRANSITION,
    `\`${event}\` is not a legal event from \`${state}\` (§43.3).`,
  )
}

/* ========================================================================== *
 * READ-ONLY HELPERS
 *
 * For the admin UI, which must render only the actions that are actually legal
 * for this order and this user. A greyed-out button is a policy decision made
 * once, in the table above, rather than repeated in JSX.
 * ========================================================================== */

/** True if the transition would be applied. Never mutates and never audits. */
export function canTransition(input: TransitionInput): boolean {
  return transition(input).ok
}

/**
 * Every event that would currently succeed, for this state, context and actor.
 * This is what the order screen's action list is built from (D4: "no status
 * dropdown that writes the column").
 */
export function legalEventsFrom(
  state: OrderLifecycleState,
  context: OrderLifecycleContext,
  actor: Actor,
  occurredAt: string,
): readonly OrderEvent[] {
  const events = new Set<OrderEvent>()

  for (const rule of TRANSITIONS) {
    if (rule.from !== state) continue
    if (events.has(rule.event)) continue
    if (canTransition({ state, event: rule.event, context, actor, occurredAt })) {
      events.add(rule.event)
    }
  }

  return Object.freeze([...events])
}
