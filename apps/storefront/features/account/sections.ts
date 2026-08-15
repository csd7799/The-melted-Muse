import { accountPath, type AccountSection } from '../../lib/url/routes.ts';

/**
 * §18.3's customer account, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FOUR PHASE 1 ROWS, AND THE PHASE COLUMN IS KEPT FOR THE REST
 *
 * §18.3's table has eleven rows across four phases. Four are Phase 1:
 *
 *   Order history and tracking · Proofs awaiting approval · Saved addresses ·
 *   Saved designs
 *
 * The later rows are listed rather than deleted, the same convention
 * `zone-order.ts` and `section-order.ts` use for §12.1 and §10.1: the difference
 * between "we decided this is Phase 2" and "we forgot it" is invisible once the
 * rows are gone, and the wishlist in particular is the one a stakeholder asks
 * about first.
 *
 * ONE ROW IS `null` PHASE AND IT IS THE MOST IMPORTANT ONE HERE
 *
 * "Saved payment methods — **not stored by us under any circumstances**. This is
 * the payment gateway's responsibility, via tokenisation (§30)." That is not a
 * deferral, it is a prohibition, and it is recorded in this list precisely so
 * that a future sprint planning the account section meets it as a decision
 * rather than as an absence.
 *
 * §18.3's ORDER IS THE NAVIGATION ORDER, AND PROOFS ARE SECOND FOR A REASON
 *
 * "Proofs awaiting approval — **the account is the primary place a customer
 * approves a design** (§14.5)." An account whose proof queue is the fourth item
 * in a sidebar has demoted the one action the production pipeline is waiting on.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §18.3 Customer account
 * @see §14.5 Proof approval
 * @see §30   Tokenisation — we never store a card
 */

export interface AccountRow {
  readonly id: AccountSection | 'wishlist' | 'support' | 'reminders' | 'payment-methods';
  readonly label: string;
  /** §18.3's "Notes" column, abridged to the sentence that decides the design. */
  readonly note: string;
  /** `null` for the row §18.3 marks "—": never built, deliberately. */
  readonly phase: 1 | 2 | 3 | null;
  /** Only Phase 1 rows have a route. */
  readonly href?: string;
}

export const ACCOUNT_ROWS: readonly AccountRow[] = Object.freeze([
  {
    id: 'orders',
    label: 'Orders and tracking',
    note: 'Live courier status, invoice download, reorder in one tap.',
    phase: 1,
    href: accountPath('orders'),
  },
  {
    id: 'proofs',
    label: 'Proofs to approve',
    note: 'The account is the primary place a customer approves a design (§14.5).',
    phase: 1,
    href: accountPath('proofs'),
  },
  {
    id: 'addresses',
    label: 'Saved addresses',
    note: 'Including saved gift recipients with their occasions.',
    phase: 1,
    href: accountPath('addresses'),
  },
  {
    id: 'designs',
    label: 'Saved designs',
    note: 'Reorder a personalised item without rebuilding it — a strong repeat-purchase driver.',
    phase: 1,
    href: accountPath('designs'),
  },
  {
    id: 'wishlist',
    label: 'Wishlist',
    note: 'Shareable, which matters for gifting.',
    phase: 2,
  },
  {
    id: 'support',
    label: 'Returns and support requests',
    note: 'Raised against a specific order rather than by email.',
    phase: 2,
  },
  {
    id: 'reminders',
    label: 'Gift recipients and occasion reminders',
    note: '"Priya’s birthday is in 3 weeks." Highly differentiated for a gifting brand.',
    phase: 2,
  },
  {
    id: 'payment-methods',
    label: 'Saved payment methods',
    /*
     * §18.3's own words. Recorded as a `null` phase rather than omitted so that
     * the next person planning this section meets a decision instead of a gap —
     * and so that "why can I not save my card" has an answer in the codebase.
     */
    note: 'Not stored by us under any circumstances — the gateway’s responsibility, via tokenisation (§30).',
    phase: null,
  },
])

/** The rows that have a page today. Drives the account navigation. */
export const PHASE_1_ACCOUNT_ROWS: readonly AccountRow[] = ACCOUNT_ROWS.filter(
  (row) => row.phase === 1,
)
