import { PHASE_1_ZONE_IDS, type Phase1ZoneId } from './zone-order.ts';

/**
 * The PDP's desktop layout, as grid placement.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE LAYOUT IS CSS, AND THE DOM ORDER NEVER MOVES
 *
 * §12.1 specifies content and ORDER; it does not specify columns. The
 * conventional desktop PDP — gallery on the left, everything needed in order to
 * buy on the right — is a *visual* rearrangement of zones 1 to 7.
 *
 * It is done entirely with `grid-column` and `grid-row`, because DOM order is
 * what `zone-order.test.ts` gates, what a screen reader follows, and what a
 * keyboard tab sequence obeys. Building the same look by moving JSX would pass
 * the eye and silently reorder the page for everyone not using it visually —
 * which is exactly what §33.1's "meaningful sequence" forbids.
 *
 * Below `lg` none of it applies: one column, document order, which is already
 * the right answer on a phone (§19 — mobile is the default, not a degraded
 * variant).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Extracted from `page.tsx` so the row-span arithmetic below is testable. Its
 * failure is silent and visual-only — a gallery hanging one row into the
 * full-width section — which is the kind nobody notices in review.
 */

/** The zones that sit beside the gallery on desktop: everything up to the button. */
export const BUY_BOX: ReadonlySet<Phase1ZoneId> = new Set<Phase1ZoneId>([
  'title-block',
  'variants',
  'personalisation-entry',
  'delivery-estimate',
  'trust-row',
  'add-to-cart',
]);

/**
 * The gallery's row span, as static classes.
 *
 * Tailwind compiles its stylesheet by scanning source text, so a class name
 * assembled from a runtime number never reaches the CSS — `lg:row-span-${n}`
 * produces an attribute that matches no rule. The span can only be 1–6, so every
 * value is written out and looked up.
 *
 * An inline `style` would also work and is worse: it would apply at every width,
 * including the single-column mobile layout where a six-row span is meaningless.
 */
export const GALLERY_ROW_SPAN: Readonly<Record<number, string>> = {
  1: 'lg:row-span-1',
  2: 'lg:row-span-2',
  3: 'lg:row-span-3',
  4: 'lg:row-span-4',
  5: 'lg:row-span-5',
  6: 'lg:row-span-6',
};

/**
 * How many rows the gallery must span, given the zones that actually rendered.
 *
 * Counted, not fixed at six. A product with one configuration renders no
 * Variants zone and one that is not personalisable renders no personalisation
 * entry — both are ordinary — and a hard-coded span would then leave the gallery
 * protruding into the full-width section below.
 */
export function buyBoxRowCount(renderedIds: readonly Phase1ZoneId[]): number {
  return renderedIds.filter((id) => BUY_BOX.has(id)).length;
}

/** Grid placement for one zone. */
export function zoneClass(id: Phase1ZoneId, buyBoxRows: number): string {
  if (id === 'gallery') {
    // Pinned to the first cell so the buy box flows down column two beside it.
    return `lg:col-start-1 lg:row-start-1 ${GALLERY_ROW_SPAN[buyBoxRows] ?? 'lg:row-span-6'}`;
  }
  if (BUY_BOX.has(id)) {
    return 'lg:col-start-2';
  }
  // Reviews, specifications, the rails: full width, below both columns.
  return 'lg:col-span-2';
}

/**
 * The buy box must be a contiguous run immediately after the gallery.
 *
 * Exported for the test rather than used at runtime. Grid auto-placement fills
 * column two in document order, so a full-width zone appearing *between* two
 * buy-box zones would be placed after the column-two items it precedes in the
 * DOM — the page would render in an order that contradicts its own markup. That
 * cannot happen while §12.1's order holds, and this is what notices if §12.1's
 * order or `BUY_BOX` changes so that it no longer does.
 */
export function buyBoxIsContiguousAfterGallery(): boolean {
  const positions = PHASE_1_ZONE_IDS.map((id, index) => ({ id, index })).filter((entry) =>
    BUY_BOX.has(entry.id),
  );

  if (positions.length !== BUY_BOX.size) return false;
  if (PHASE_1_ZONE_IDS[0] !== 'gallery') return false;
  if (positions[0]?.index !== 1) return false;

  return positions.every((entry, offset) => entry.index === offset + 1);
}
