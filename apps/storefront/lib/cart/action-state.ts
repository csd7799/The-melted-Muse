/**
 * What a cart action hands back to the form that called it (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS NOT IN `actions.ts`
 *
 * A `'use server'` module may export **async functions and nothing else**. Next
 * enforces it at build time, and the reason is that every export of such a
 * module becomes a callable server endpoint — a constant would be an endpoint
 * that returns a value, which is not a thing the protocol can express.
 *
 * So the shared shape and its initial value live here, in an ordinary module
 * both sides may import. The failure it avoids is not subtle but it is late:
 * `A "use server" file can only export async functions, found object`, raised
 * during `next build` rather than by the typechecker.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { FieldErrors } from './checkout-validation.ts';

/**
 * `useActionState`'s state.
 *
 * `status` rather than a bare `error: string | undefined`, because the Add to
 * cart button has to tell success apart from "not submitted yet" in order to
 * show a confirmation — and `undefined` means both.
 */
export interface CartActionState {
  readonly status: 'idle' | 'success' | 'error';
  /** One sentence, customer-facing, with a remedy in it (§33.2). */
  readonly message?: string;
  /** Per-field messages for the checkout form. */
  readonly fieldErrors?: FieldErrors;
}

/** Before anything has been submitted. */
export const IDLE: CartActionState = { status: 'idle' };
