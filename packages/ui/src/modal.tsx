/**
 * The Melted Muse — Modal / drawer (§5.4)
 *
 * "Cart drawer, size guide, image lightbox, quick view. Focus trapped, closes on
 *  Escape."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS RADIX AND NOT A `<div>` WITH A BACKDROP
 *
 * §5.4's two clauses — focus trapped, closes on Escape — are the visible tip of
 * roughly a dozen behaviours a dialog owes: returning focus to the element that
 * opened it, marking the rest of the page `aria-hidden`, preventing background
 * scroll, handling a click on the backdrop but not a drag that ends there, and
 * keeping Tab cycling inside even as content changes.
 *
 * §33 puts the CART DRAWER on the purchase path. A hand-rolled dialog that loses
 * focus to the page behind it does not fail loudly; it fails for the subset of
 * customers who cannot see where focus went, on the screen where the money is.
 * §3.1 specifies Radix for exactly this reason.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NO VALUE IS AUTHORED IN THIS FILE (§5.1).
 *
 * @see §5.4  Component library
 * @see §33.1 WCAG 2.2 AA — focus management, Escape, dialog semantics
 * @see §5.3a Motion — transform and opacity only; removed under reduced motion
 */

import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

/** Where the surface enters from. §5.4 names both shapes. */
export type ModalPresentation = 'centre' | 'drawer';

export interface ModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /**
   * The dialog's accessible name. REQUIRED.
   *
   * A dialog without one is announced as "dialog" and nothing else. Pass
   * `titleVisible: false` for a lightbox where the heading should not be drawn —
   * the name still reaches assistive technology.
   */
  readonly title: string;
  readonly titleVisible?: boolean;
  /** One line of context, announced as the dialog's description. */
  readonly description?: string;
  readonly children: ReactNode;
  readonly presentation?: ModalPresentation;
  /** Label for the close control. Defaults to "Close". */
  readonly closeLabel?: string;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

/*
  Deliberately unanimated. §5.3a permits transform and opacity only, and the
  usual Radix entrance classes (`animate-in`, `fade-in`) come from
  `tailwindcss-animate`, which is not installed and is not approved — writing
  them here would produce classes that silently do nothing. A dialog that simply
  appears is also the correct default under reduced motion.
*/
const OVERLAY = cx('fixed inset-0 bg-brand-espresso/50');

const SURFACE_BASE = cx(
  'fixed z-50 bg-surface-card shadow-raised',
  'focus:outline-none',
  'motion-reduce:animate-none',
);

const PRESENTATION: Readonly<Record<ModalPresentation, string>> = {
  centre: cx(
    SURFACE_BASE,
    'left-1/2 top-1/2 w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
    'rounded-lg p-6',
  ),
  /* A drawer is full-height on the trailing edge — the cart drawer shape. */
  drawer: cx(
    SURFACE_BASE,
    'inset-y-0 right-0 h-full w-full max-w-md',
    'rounded-l-lg p-6',
  ),
};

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

/** Compose the surface classes. Exported so the mapping is inspectable. */
export function modalClasses(presentation: ModalPresentation = 'centre', extra?: string): string {
  return cx(PRESENTATION[presentation], extra);
}

export function Modal({
  open,
  onOpenChange,
  title,
  titleVisible = true,
  description,
  children,
  presentation = 'centre',
  closeLabel = 'Close',
  class: extraClass,
}: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={OVERLAY} />
        <Dialog.Content className={modalClasses(presentation, extraClass)}>
          <div className="flex items-start justify-between gap-4">
            {/*
              Always rendered. `VisuallyHidden` rather than omitted when the
              heading should not be drawn — Radix warns when a dialog has no
              title, and more importantly the dialog would be nameless.
            */}
            <Dialog.Title
              className={
                titleVisible
                  ? 'font-display text-heading-md text-text-heading'
                  : 'sr-only'
              }
            >
              {title}
            </Dialog.Title>

            <Dialog.Close className={CLOSE} aria-label={closeLabel}>
              <span aria-hidden="true">×</span>
            </Dialog.Close>
          </div>

          {description === undefined ? null : (
            <Dialog.Description className="mt-2 font-body text-body-md text-text-muted">
              {description}
            </Dialog.Description>
          )}

          <div className="mt-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
