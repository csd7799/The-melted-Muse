/**
 * The Melted Muse — Badge / tag (§5.4)
 *
 * "Bestseller, New, Personalisable, Bundle, Sale, Low stock, Made to order."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS COMPONENT IS WHERE §5.5's HARDEST RULE LIVES
 *
 *   "Never signal with colour alone. Sale, low stock, and out of stock must each
 *    carry a label or icon as well as a colour."
 *
 * Every badge below therefore has a mandatory text label. There is no icon-only
 * variant and no way to render one — the label is a required prop, so the rule
 * is enforced by the type system rather than by a reviewer noticing.
 *
 * The `lowStock` and `madeToOrder` tones are the reason `state.warningDeep`
 * exists. Plain `state.warning` measures 2.88:1 against the page, below even the
 * 3:1 non-text floor, so it cannot carry meaning on its own — not as text, not
 * as a dot. It is used here only as a tinted background beneath a readable
 * foreground.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see §5.4  Component library
 * @see §5.5  Never signal with colour alone
 * @see §21.2 The tagging dimensions these badges surface
 */

import type { ReactNode } from 'react';

import { cx } from './class-names.ts';

/**
 * Badge tones, named for meaning rather than colour.
 *
 * `sale` is not called `rose` deliberately: §5.1 separates brand tokens from
 * semantic ones so "error states never accidentally become part of the brand
 * palette", and a tone named after its colour is how that separation erodes.
 */
export type BadgeTone =
  | 'neutral'
  | 'sale'
  | 'personalisable'
  | 'inStock'
  | 'lowStock'
  | 'madeToOrder'
  | 'outOfStock';

export interface BadgeProps {
  readonly tone?: BadgeTone;
  /**
   * The badge's text. REQUIRED — §5.5 forbids signalling with colour alone, and
   * a required label is how that becomes structural rather than aspirational.
   */
  readonly children: ReactNode;
  /** Optional decorative glyph. Always accompanied by the label above. */
  readonly icon?: ReactNode;
  /** Escape hatch for layout only — never for colour (§5.1). */
  readonly class?: string;
}

const BASE = cx(
  'inline-flex items-center gap-1',
  'rounded-sm px-2 py-1',
  'font-body text-body-sm font-medium',
  'whitespace-nowrap',
);

const TONE: Readonly<Record<BadgeTone, string>> = {
  neutral: 'bg-border-subtle text-text-heading',
  /** 4.56:1 — rose reads equally as fill or as text, so either is legal. */
  sale: 'bg-brand-rose text-brand-cream',
  personalisable: 'bg-brand-amber-deep text-text-on-amber-deep',
  inStock: 'bg-surface-card text-state-success',
  /**
   * `warning` as a tint only; `warningDeep` carries the words. Never the other
   * way round — see the header note.
   */
  lowStock: 'bg-surface-card text-state-warning-deep',
  madeToOrder: 'bg-surface-card text-state-warning-deep',
  outOfStock: 'bg-surface-card text-state-error',
};

/** Compose a badge's classes. Exported so the mapping is testable without a DOM. */
export function badgeClasses(tone: BadgeTone = 'neutral', extra?: string): string {
  return cx(BASE, TONE[tone], extra);
}

export function Badge({ tone = 'neutral', children, icon, class: extraClass }: BadgeProps) {
  return (
    <span className={badgeClasses(tone, extraClass)}>
      {/*
        The icon is decorative because the label beside it already carries the
        meaning. Announcing both would read the same fact twice.
      */}
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      {children}
    </span>
  );
}
