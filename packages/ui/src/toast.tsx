/**
 * The Melted Muse — Toast (§5.4)
 *
 * "Added to cart, saved, error. Announced politely to assistive technology."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * "POLITELY" IS LOAD-BEARING, AND IT HAS AN EXCEPTION
 *
 * §5.4 says politely, and for "Added to cart" that is right: the customer is
 * mid-task, and `assertive` would interrupt whatever they are reading to
 * announce something they already know they did.
 *
 * An ERROR is different. "Payment failed" announced politely can sit unread
 * behind the rest of the page while the customer waits for a confirmation that
 * is never coming. So `error` raises the politeness to `assertive` — a
 * deliberate, narrow departure from §5.4's blanket wording, and the reason
 * `tone` is not merely a colour choice here.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * A toast is also the wrong place for anything the customer must act on. It
 * disappears, it cannot be reached by Tab once gone, and on a phone it may be
 * covered. Nothing here takes a required action — §33.1.
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §5.5  Never signal with colour alone
 * @see §33.1 WCAG 2.2 AA — live regions, keyboard reachability
 */

import * as RadixToast from '@radix-ui/react-toast';
import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

/** What the toast reports. Named for meaning, never for colour (§5.1). */
export type ToastTone = 'success' | 'info' | 'error';

export interface ToastProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /**
   * The message. REQUIRED text — §5.5 forbids signalling with colour alone, and
   * a toast whose meaning is carried by its border colour says nothing to a
   * screen reader or to a customer who cannot distinguish green from red.
   */
  readonly title: string;
  readonly description?: string;
  readonly tone?: ToastTone;
  /**
   * An optional, genuinely optional action — "View cart".
   *
   * Never the only route to it. A toast is transient; anything essential must
   * also exist somewhere permanent.
   */
  readonly action?: ReactNode;
  /** Milliseconds before auto-dismiss. Errors default to staying put. */
  readonly duration?: number;
  readonly closeLabel?: string;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/**
 * Each tone carries a text prefix as well as a colour.
 *
 * This is §5.5's "never signal with colour alone" applied literally: the word
 * "Error" is part of the accessible name, so the meaning survives greyscale, a
 * screen reader, and a customer glancing at a phone in sunlight.
 */
const TONE_PREFIX: Readonly<Record<ToastTone, string>> = {
  success: 'Done',
  info: 'Note',
  error: 'Error',
};

const TONE_ACCENT: Readonly<Record<ToastTone, string>> = {
  success: 'border-l-4 border-l-state-success',
  info: 'border-l-4 border-l-brand-amber-deep',
  error: 'border-l-4 border-l-state-error',
};

const ROOT = cx(
  'flex items-start justify-between gap-4',
  'rounded-md border border-border-subtle bg-surface-card shadow-raised',
  'p-4',
);

const CLOSE = cx(
  'inline-flex items-center justify-center',
  'min-h-[var(--tmm-target-recommended)] min-w-[var(--tmm-target-recommended)]',
  'rounded-md text-text-heading',
  'transition-colors ease-movement duration-[var(--tmm-duration-micro)]',
  'motion-reduce:transition-none',
  'hover:bg-border-subtle',
  'outline-none focus-visible:ring-2 focus-visible:ring-brand-amber-deep',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
);

/** Compose the toast's classes. Exported so the mapping is inspectable. */
export function toastClasses(tone: ToastTone = 'info', extra?: string): string {
  return cx(ROOT, TONE_ACCENT[tone], extra);
}

/**
 * Wraps the app once. Radix requires a provider and a viewport; both belong at
 * the root so a toast raised from anywhere lands in the same place.
 */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  return (
    <RadixToast.Provider swipeDirection="right">
      {children}
      <RadixToast.Viewport className="fixed bottom-0 right-0 z-50 flex w-full max-w-sm flex-col gap-2 p-4 outline-none" />
    </RadixToast.Provider>
  );
}

export function Toast({
  open,
  onOpenChange,
  title,
  description,
  tone = 'info',
  action,
  duration,
  closeLabel = 'Dismiss',
  class: extraClass,
}: ToastProps) {
  /*
    An error stays until dismissed. Radix treats Infinity as "no timeout"; a
    number here would be a guess at how long bad news takes to read.
  */
  const timeout = duration ?? (tone === 'error' ? Number.POSITIVE_INFINITY : undefined);

  return (
    <RadixToast.Root
      open={open}
      onOpenChange={onOpenChange}
      /* See the accordion note: `exactOptionalPropertyTypes` distinguishes an
         absent prop from one set to `undefined`, and Radix's `duration` is
         declared non-optional. Omitting it is what selects Radix's own default. */
      {...(timeout === undefined ? {} : { duration: timeout })}
      /* See the header note: politeness is raised only for errors. */
      type={tone === 'error' ? 'foreground' : 'background'}
      className={toastClasses(tone, extraClass)}
    >
      <div className="flex flex-col gap-1">
        <RadixToast.Title className="font-body text-body-md font-medium text-text-heading">
          {/* The word, not only the colour (§5.5). */}
          <span className="sr-only">{`${TONE_PREFIX[tone]}: `}</span>
          {title}
        </RadixToast.Title>

        {description === undefined ? null : (
          <RadixToast.Description className="font-body text-body-sm text-text-muted">
            {description}
          </RadixToast.Description>
        )}
      </div>

      <div className="flex items-center gap-2">
        {action === undefined ? null : (
          <RadixToast.Action altText={`${title} — action`} asChild>
            {action}
          </RadixToast.Action>
        )}
        <RadixToast.Close className={CLOSE} aria-label={closeLabel}>
          <span aria-hidden="true">×</span>
        </RadixToast.Close>
      </div>
    </RadixToast.Root>
  );
}
