/**
 * §12.1's PDP zone order, as data.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE ORDER IS A LIST HERE RATHER THAN THE SEQUENCE OF JSX IN page.tsx
 *
 * The roadmap's E3 line is "**PDP** — the full §12.1 Phase 1 zone list, *in
 * order*". Order is the requirement, not an incidental of how the file was
 * typed. Written only as JSX it is unverifiable: a reviewer comparing a page
 * against a table in a .docx catches a swapped pair perhaps, a missing zone
 * rarely, and a Phase 2 zone that crept forward never.
 *
 * Written here it is checkable, and `zone-order.test.ts` checks it: every Phase 1
 * zone present, in §12.1's sequence, with nothing from a later phase. `page.tsx`
 * then renders by mapping this list, so the page cannot drift from it — the two
 * cannot disagree, because there is only one of them.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * PHASE IS RECORDED FOR THE ZONES WE ARE *NOT* BUILDING TOO
 *
 * The Phase 2–4 rows are listed rather than omitted. §12.1 is a phased plan, and
 * the difference between "we decided this is Phase 2" and "we forgot it" is
 * invisible once the later rows are deleted. Keeping them makes the phase gate
 * legible and gives the Phase 2 sprint its list already written.
 *
 * @see docs/archive/Website_Planning_Document_v6.docx §12.1
 * @see IMPLEMENTATION_ROADMAP.md E3
 */

/** Stable zone identity. Used as the section's DOM id, so keep these URL-safe. */
export type ZoneId =
  | 'gallery'
  | 'title-block'
  | 'variants'
  | 'personalisation-entry'
  | 'delivery-estimate'
  | 'trust-row'
  | 'add-to-cart'
  | 'mood-and-room-tags'
  | 'scent-detail'
  | 'why-it-costs-what-it-costs'
  | 'pairs-well-with'
  | 'care-and-safety'
  | 'accordions'
  | 'reviews'
  | 'related-products'
  | 'frequently-bought-together'
  | 'recently-viewed'
  | 'customer-photos'
  | 'product-faq'
  | 'customer-qa'
  | 'gift-wrap-preview'
  | 'spin-view';

export interface Zone {
  readonly id: ZoneId;
  /** §12.1's own wording for the row, so the table and the code stay comparable. */
  readonly title: string;
  readonly phase: 1 | 2 | 3 | 4;
}

/**
 * Every row of §12.1, in the document's order.
 *
 * Do not sort this. The order IS the specification — §12.1 is a layout table,
 * and the sequence answers §12's four questions in the order a customer asks
 * them.
 */
export const ZONES: readonly Zone[] = Object.freeze([
  { id: 'gallery', title: 'Gallery', phase: 1 },
  { id: 'title-block', title: 'Title block', phase: 1 },
  { id: 'variants', title: 'Variants', phase: 1 },
  { id: 'personalisation-entry', title: 'Personalisation entry', phase: 1 },
  { id: 'delivery-estimate', title: 'Delivery estimate', phase: 1 },
  { id: 'trust-row', title: 'Trust row', phase: 1 },
  { id: 'add-to-cart', title: 'Add to cart', phase: 1 },
  { id: 'mood-and-room-tags', title: 'Mood and room tags', phase: 1 },
  { id: 'scent-detail', title: 'Scent detail', phase: 1 },
  { id: 'why-it-costs-what-it-costs', title: 'Why it costs what it costs', phase: 1 },
  { id: 'pairs-well-with', title: 'Pairs well with', phase: 1 },
  { id: 'care-and-safety', title: 'Care and safety', phase: 1 },
  { id: 'accordions', title: 'Accordions', phase: 1 },
  { id: 'reviews', title: 'Reviews', phase: 1 },
  { id: 'related-products', title: 'Related products', phase: 1 },

  /* ── Not built. Listed so the phase gate is visible rather than implied. ──── */
  { id: 'frequently-bought-together', title: 'Frequently bought together', phase: 2 },
  { id: 'recently-viewed', title: 'Recently viewed', phase: 2 },
  { id: 'customer-photos', title: 'Customer photos (UGC)', phase: 2 },
  { id: 'product-faq', title: 'Product FAQ', phase: 2 },
  { id: 'gift-wrap-preview', title: 'Gift wrap preview', phase: 2 },
  { id: 'customer-qa', title: 'Customer Q&A', phase: 3 },
  { id: 'spin-view', title: '360° spin view', phase: 4 },
]);

/**
 * The Phase 1 ids, as a type.
 *
 * Written out rather than derived from `ZONES` with a filter, because
 * `Array.prototype.filter` does not narrow: `ZONES.filter(z => z.phase === 1)`
 * is still `Zone[]`, so `id` stays the full `ZoneId` union and every consumer
 * loses the exhaustiveness it wanted. Stating the union restores it — the PDP
 * declares `Record<Phase1ZoneId, ReactNode>`, so adding a zone below without
 * rendering it is a compile error rather than a blank space on the page.
 *
 * The cost is that the phase appears in two places. `zone-order.test.ts` is what
 * makes that safe: it checks the runtime list against an independent
 * transcription of §12.1, so a member added here and not to `ZONES` (or the
 * reverse) fails immediately.
 */
export type Phase1ZoneId =
  | 'gallery'
  | 'title-block'
  | 'variants'
  | 'personalisation-entry'
  | 'delivery-estimate'
  | 'trust-row'
  | 'add-to-cart'
  | 'mood-and-room-tags'
  | 'scent-detail'
  | 'why-it-costs-what-it-costs'
  | 'pairs-well-with'
  | 'care-and-safety'
  | 'accordions'
  | 'reviews'
  | 'related-products';

export interface Phase1Zone extends Zone {
  readonly id: Phase1ZoneId;
  readonly phase: 1;
}

/**
 * The predicate asserts what the test proves.
 *
 * TypeScript cannot verify that `phase === 1` implies the id is a `Phase1ZoneId`
 * — that correspondence lives in the data. `zone-order.test.ts` checks it on
 * every run, which is the only place it can be checked.
 */
function isPhase1(zone: Zone): zone is Phase1Zone {
  return zone.phase === 1;
}

/** The zones the PDP renders today, in §12.1 order. */
export const PHASE_1_ZONES: readonly Phase1Zone[] = Object.freeze(ZONES.filter(isPhase1));

export const PHASE_1_ZONE_IDS: readonly Phase1ZoneId[] = Object.freeze(
  PHASE_1_ZONES.map((zone) => zone.id),
);
