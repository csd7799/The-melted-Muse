/**
 * The Melted Muse — Order lifecycle events
 *
 * One event per row of §43.3's "Event" column. Events are named for **what
 * happened in the world**, never for the state they lead to: `payment_confirmed`,
 * not `mark_as_paid`. That naming rule is what stops the admin UI from growing a
 * "set status to shipped" control, which §43.3 forbids in its last bullet:
 *
 *   "No administrative override that skips a state. […] A button that silently
 *    jumps an order to shipped destroys the reliability of every operational
 *    metric in §34."
 *
 * @see §43.3 Order lifecycle — the state machine
 */

export const ORDER_EVENTS = {
  /** Checkout submitted. Creates the order at `pending_payment` and reserves stock with a TTL. */
  CHECKOUT_SUBMITTED: 'checkout_submitted',

  /** Razorpay webhook confirming payment — signature verified and idempotent (§43.4). */
  PAYMENT_CONFIRMED: 'payment_confirmed',

  /** Payment failed, was abandoned, or the reservation TTL expired. */
  PAYMENT_FAILED: 'payment_failed',

  /**
   * The routing decision §43.3 makes at `paid`: a personalised line sends the
   * order to `awaiting_proof`, otherwise it skips the proofing branch entirely
   * and goes to `ready_to_pack`. One event, two guarded destinations — because
   * it is one decision, taken once, on data the order already carries.
   */
  ROUTE_AFTER_PAYMENT: 'route_after_payment',

  /** Staff generated and sent the proof on a signed, expiring link. Starts the §37.1 SLA clock. */
  PROOF_SENT: 'proof_sent',

  /** The customer approved the proof. Recorded with a timestamp — the evidence in any dispute. */
  PROOF_APPROVED: 'proof_approved',

  /** The customer requested a change. Bounded at three rounds, then escalated to a call (§37.3). */
  PROOF_CHANGE_REQUESTED: 'proof_change_requested',

  /** The chase cut-off passed with no customer response. Cancel and refund (C1). */
  PROOF_RESPONSE_CUT_OFF_REACHED: 'proof_response_cut_off_reached',

  /** Production begins. The print file is locked and the design becomes immutable. */
  PRODUCTION_STARTED: 'production_started',

  /** QC passed against the §36.3 checklist. */
  QC_PASSED: 'qc_passed',

  /** QC failed. Never returns to the customer; cost and cause recorded. */
  QC_FAILED: 'qc_failed',

  /**
   * A remade item re-enters production.
   *
   * ⚠ **Beyond §43.3.** The document routes a QC failure to `remake` but never
   * says how an order leaves that state, which would make `remake` a dead end
   * that no order could ship from. This event is the minimum addition that makes
   * the table complete, and it is flagged rather than hidden. See
   * `docs/archive/OPEN_QUESTIONS.md` OQ1 — the owner may prefer a distinct
   * `remake_in_production` state to keep the remake rate in §0.5 measurable.
   */
  REMAKE_PRODUCTION_STARTED: 'remake_production_started',

  /** Packed to the standard in §36.4. */
  PACKED: 'packed',

  /** Handed to the courier. */
  HANDED_TO_COURIER: 'handed_to_courier',

  /** Courier webhook confirming delivery. */
  DELIVERY_CONFIRMED: 'delivery_confirmed',

  /** A cancellation request, from the customer or from staff on their behalf. */
  CANCELLATION_REQUESTED: 'cancellation_requested',
} as const

export type OrderEvent = (typeof ORDER_EVENTS)[keyof typeof ORDER_EVENTS]

export const ALL_ORDER_EVENTS: readonly OrderEvent[] = Object.freeze(
  Object.values(ORDER_EVENTS),
)
