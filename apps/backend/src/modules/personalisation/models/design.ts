import { model } from '@medusajs/framework/utils'

import { DesignAsset } from './design-asset'

/**
 * §28.2 — `design`.
 *
 * > "A customer's configuration — **the source of truth for what gets printed**."
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THERE IS NO PRICE COLUMN, AND THAT IS THE POINT
 *
 * `@tmm/personalisation-core`'s `Design` type says the same thing and says why:
 *
 *   "So there is no `price` field on `Design`. Not ignored — **absent**. A type
 *    that cannot represent a client-supplied price cannot be used to accept one."
 *
 * The table follows the type. The surcharge is recomputed server-side from the
 * areas this design fills (E4.6, §14.3, §27.2) on every add-to-cart and again at
 * checkout. A price stored here would be a price a request body could reach.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * STRUCTURED DATA, NEVER A RENDERED IMAGE ALONE (§14.3)
 *
 * `values` is the configuration; `preview_url` is a low-resolution render for
 * the browser, the cart and the confirmation email. §14.3 is explicit that "the
 * browser preview is never used as the print source" — the print master is
 * regenerated from `values` at the template's DPI and colour profile. If the two
 * ever disagree, `values` is right and the preview is stale.
 */
export const Design = model.define('design', {
  id: model.id().primaryKey(),

  /**
   * Nullable — §14.2 allows a guest to design before they have an account, and
   * requiring a login before the studio would put the sign-up wall in front of
   * the one interaction that sells the product.
   */
  customer_id: model.text().nullable(),

  /** The template this was configured against. Not an FK across the boundary (§4.2). */
  template_id: model.text(),

  /**
   * Area id → the customer's value, shaped like `AreaValue` in
   * `@tmm/personalisation-core`. Areas absent from this map are empty.
   *
   * JSON rather than a row per area: the whole document is read and written
   * together on every studio keystroke-save, it is snapshotted as a unit on
   * order (§14.3), and a per-area table would make "what did the customer
   * approve" a join whose result depends on rows that may since have been
   * deleted — which is exactly the history-rewriting §28.2 warns about.
   */
  values: model.json(),

  /**
   * The low-resolution composite shown in the studio, cart and confirmation
   * email. Nullable: a design exists from the first keystroke, the render is
   * asynchronous (§27.2 — long work is queued, never inline in a request).
   */
  preview_url: model.text().nullable(),

  /**
   * `draft` — being configured, may be abandoned.
   * `attached` — referenced by a cart line.
   * `ordered` — an order was placed. **Frozen from here on.**
   * `expired` — outlived its retention window and is no longer usable.
   *
   * `expired` is a state rather than an absence, and the published contract
   * (§43.4) is what settles it. The reason it earns a row: a customer following
   * a month-old studio link deserves "this design has expired, start again"
   * rather than a 404, which is indistinguishable from a broken link and
   * generates a support ticket instead of a re-purchase. The row is marked here
   * and removed later by §30.3's purge — two steps, because the message and the
   * erasure answer different obligations.
   *
   * §14.3: "when an order is placed the design document is snapshotted. Later
   * edits to the template must never alter what a placed order looks like." The
   * snapshot lives on the proof (E5.1) as a frozen copy rather than a reference,
   * for the reason §28.2 gives at length. This status is the other half: the
   * migration adds a trigger refusing any UPDATE to a row already `ordered`, so
   * the source document cannot drift out from under the snapshot either.
   *
   * UPDATE, not DELETE. Immutability and retention are different policies —
   * §30.3 purges an ordered design after the reorder window, and a DPDP erasure
   * request can require the same, so deletion has to stay possible. What may not
   * happen is a *rewrite*.
   */
  status: model.enum(['draft', 'attached', 'ordered', 'expired']).default('draft'),

  /**
   * §14.4 step 8 — "uploads for abandoned carts are deleted after 30 days".
   *
   * Set on a draft, and cleared when the design reaches `ordered`: an ordered
   * design is retained for the reorder window and purged on §30.3's schedule
   * instead, which is a different clock owned by a different job. Two expiry
   * rules on one column would be one rule nobody could state.
   */
  expires_at: model.dateTime().nullable(),

  assets: model.hasMany(() => DesignAsset, { mappedBy: 'design' }),
})
  .indexes([
    // "This customer's saved designs" — §18.3's account page.
    { on: ['customer_id'] },
    // The retention sweeper (§14.4 step 8, §30.3). Partial: `ordered` designs
    // are kept for the reorder window on a separate clock, and `expired` ones
    // have already been swept — an index over every design ever ordered would
    // grow forever to answer a question that never asks about them.
    //
    // `attached` is in scope alongside `draft`, because §14.4 step 8 is about
    // "uploads for abandoned carts" and an abandoned cart's design is attached,
    // not draft. See Migration20260729170000.
    {
      on: ['expires_at'],
      where: "status IN ('draft', 'attached') AND expires_at IS NOT NULL",
    },
  ])
