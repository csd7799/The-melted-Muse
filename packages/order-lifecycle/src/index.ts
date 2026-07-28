/**
 * `@tmm/order-lifecycle` — public surface.
 *
 * Zero dependencies, by constraint rather than by accident
 * (TECHNICAL_ARCHITECTURE.md §1 principle 2). Nothing in this package imports a
 * framework, a database client, a vendor SDK or a clock. That is what lets the
 * same rules run in the Medusa backend, in a worker, in an admin route handler
 * and in a test that finishes in milliseconds.
 *
 * @see DECISIONS.md D4
 * @see Website Planning Document v6.0 §43.3
 */

export {
  ALL_ORDER_LIFECYCLE_STATES,
  INITIAL_STATE,
  ORDER_LIFECYCLE_STATES,
  STATES_BEFORE_PRODUCTION,
  TERMINAL_STATES,
  isBeforeProduction,
  isTerminalState,
  type OrderLifecycleState,
} from './states.ts'

export { ALL_ORDER_EVENTS, ORDER_EVENTS, type OrderEvent } from './events.ts'

export {
  ACTOR_ROLES,
  EFFECTS,
  MAX_PROOF_ROUNDS,
  REFUSAL_CODES,
  REQUIRED_CHASE_ATTEMPTS,
  type Actor,
  type ActorRole,
  type Effect,
  type OrderLifecycleContext,
  type RefusalCode,
  type TransitionApplied,
  type TransitionAudit,
  type TransitionInput,
  type TransitionOutcome,
  type TransitionRefused,
} from './context.ts'

export {
  REFUSAL_RULES,
  TRANSITIONS,
  type Guard,
  type GuardResult,
  type RefusalRule,
  type TransitionRule,
} from './transitions.ts'

export {
  canTransition,
  legalEventsFrom,
  openOrder,
  transition,
  type OpenOrderInput,
} from './machine.ts'
