/**
 * `@tmm/catalogue` — the shared vocabulary.
 *
 * Roadmap **E2**. Everything here is data, not behaviour: the shapes the
 * publish gate, the collection rules, the bundle derivation and the reservation
 * planner all agree on.
 *
 * The projections below (`CatalogueProduct`, `ComponentStock`, `StockLevel`)
 * are deliberately NOT the database rows. They are the minimum a decision needs,
 * which is what keeps this package pure: a rule that takes a Medusa entity is a
 * rule that cannot be unit-tested without a database, and §32 asks for the
 * opposite.
 */

/** `YYYY-MM-DD`. No time, no zone — see the note on {@link daysSince}. */
export type IsoDate = string

/**
 * Integer paise. The ERD's cross-cutting rule: "no floating point at any layer,
 * including analytics payloads" (§43.4). A price band of ₹500 is 50_000 here.
 */
export type MinorUnits = number

/* ── §7.1 Photography ─────────────────────────────────────────────────────── */

/**
 * The five mandatory shots of §7.1, in the order the specification lists them.
 * That order is also the display order on the PDP, so it is not alphabetised.
 *
 * `brand_edit` is §7.1's sixth row — "manual, the most brand-defining, the most
 * work". It is not part of the gate, and it is named here so that a product
 * carrying one has somewhere legitimate to put it rather than mislabelling it as
 * one of the five.
 */
export const SHOT_TYPES = {
  HERO_LIFESTYLE: 'hero_lifestyle',
  CLEAN_PRODUCT: 'clean_product',
  SCALE_REFERENCE: 'scale_reference',
  TEXTURE_CLOSEUP: 'texture_closeup',
  PACKAGING_GIFT: 'packaging_gift',
  BRAND_EDIT: 'brand_edit',
} as const

export type ShotType = (typeof SHOT_TYPES)[keyof typeof SHOT_TYPES]

/** §7.1's two aspect ratios. Nothing else is a legal product shot. */
export type AspectRatio = '4:5' | '1:1'

/**
 * One row of §7.1's table, as the gate needs it.
 *
 * `width_px`/`height_px` rather than a stored ratio: a ratio recorded by hand is
 * a ratio that can be recorded wrongly, and the file already knows its own
 * dimensions. The gate derives the ratio and compares.
 */
export type ProductShot = {
  readonly shot_type: ShotType
  readonly width_px: number
  readonly height_px: number
  /** §33.1 and the ERD both make this NOT NULL. Whitespace is not alt text. */
  readonly alt_text: string
}

/* ── §21.2 Tagging ────────────────────────────────────────────────────────── */

/**
 * §21.2's four dimensions. "Categories describe what a product is. Tags describe
 * what it is for — and for a gifting store, the second matters more."
 */
export const TAG_DIMENSIONS = {
  OCCASION: 'occasion',
  RECIPIENT: 'recipient',
  MOOD: 'mood',
  ATTRIBUTE: 'attribute',
} as const

export type TagDimension = (typeof TAG_DIMENSIONS)[keyof typeof TAG_DIMENSIONS]

export type Tag = {
  readonly dimension: TagDimension
  readonly value: string
}

/* ── The product projection every rule reads ──────────────────────────────── */

/**
 * What an automatic collection rule is allowed to know about a product.
 *
 * Kept small on purpose. Every field here is a field the §11.2 table actually
 * names, and adding one means a new rule type exists — which is a decision, not
 * a convenience.
 */
export type CatalogueProduct = {
  readonly id: string

  /**
   * The **lowest** variant price. §11.2's price bands are "price ≤ 500", and a
   * customer browsing "Gifts under ₹500" expects to see anything they can buy
   * for under ₹500 — not only products whose every variant qualifies.
   */
  readonly price_minor: MinorUnits

  /** Derived for bundles (§21.3), stored for everything else. */
  readonly in_stock: boolean

  readonly personalisable: boolean
  readonly is_bundle: boolean

  /**
   * §11.2a. The hero collection "occupies the first slot in Bestsellers
   * regardless of that week's data" and is the default sort wherever sort order
   * is not explicitly set. That is a merchandising rule with teeth, so it is a
   * field rather than a convention someone remembers.
   */
  readonly is_hero: boolean

  /** `null` while in draft. A product that has never been published is not new. */
  readonly published_at: IsoDate | null

  readonly tags: readonly Tag[]

  /** Units sold across the bestseller window. Supplied by the caller; see `rankBestsellers`. */
  readonly units_sold_in_window: number
}

/* ── §21.3 Bundles / §21.4 Inventory ──────────────────────────────────────── */

/**
 * One component of a bundle, with the stock and lead time the derivation reads.
 *
 * `quantity_per_bundle` exists because a gift set may contain two of something.
 * Assuming one is the kind of assumption that survives until the first
 * two-candle box and then oversells it.
 */
export type BundleComponent = {
  readonly variant_id: string
  readonly quantity_per_bundle: number
  readonly available_quantity: number
  readonly lead_time_days: number
}

/** A line as the customer submitted it, before bundles are expanded. */
export type OrderLine = {
  readonly variant_id: string
  readonly quantity: number
}

/**
 * Available-to-promise for one variant: what is on the shelf, less what other
 * in-flight orders have already claimed.
 */
export type StockLevel = {
  readonly variant_id: string
  readonly stocked_quantity: number
  readonly reserved_quantity: number
}

/**
 * The ledger's `reason` enum, mirrored from the compliance module's
 * `stock_ledger` model. The two lists must agree, and a test in
 * `packages/contracts` is the place to assert it once the ledger's writers
 * multiply beyond this package.
 */
export const LEDGER_REASONS = {
  SALE: 'sale',
  RETURN: 'return',
  MANUAL_ADJUSTMENT: 'manual_adjustment',
  PRODUCTION_CONSUMPTION: 'production_consumption',
  REMAKE: 'remake',
  RESERVATION_RELEASE: 'reservation_release',
  STOCK_RECEIPT: 'stock_receipt',
  OPENING_BALANCE: 'opening_balance',
} as const

export type LedgerReason = (typeof LEDGER_REASONS)[keyof typeof LEDGER_REASONS]

/** A row destined for `stock_ledger`. Signed delta; never zero (§21.4). */
export type LedgerEntry = {
  readonly variant_id: string
  readonly delta: number
  readonly reason: LedgerReason
  readonly reference_id: string | null
}

/* ── Shared date arithmetic ───────────────────────────────────────────────── */

/**
 * Whole days between two `YYYY-MM-DD` dates, `to - from`.
 *
 * **No clock in this package.** `asOf` is always a parameter, never `new Date()`
 * — the same rule `@tmm/delivery-promise` follows, and for the same reason: a
 * function that reads the clock cannot be tested at a boundary, and "new
 * arrivals" is entirely a boundary condition.
 *
 * Parsed as UTC midnight deliberately. A local-midnight parse makes this
 * function's answer depend on the machine running it, which is how a collection
 * gains and loses a product depending on whether CI runs in Mumbai or Virginia.
 */
export function daysSince(from: IsoDate, to: IsoDate): number {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new CatalogueDataError(
      `Expected two YYYY-MM-DD dates, received "${from}" and "${to}".`,
    )
  }
  return Math.round((end - start) / 86_400_000)
}

/**
 * Thrown when the *data* is wrong rather than the answer being "no".
 *
 * The distinction matters. A product that fails the publish gate is a normal,
 * expected outcome with a remedy the owner can act on; a bundle with a negative
 * component quantity is a bug, and returning `false` for it would hide the bug
 * behind a plausible answer.
 */
export class CatalogueDataError extends Error {
  override readonly name = 'CatalogueDataError'
}
