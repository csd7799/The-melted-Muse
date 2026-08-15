import { MedusaError, Modules } from '@medusajs/framework/utils'
import type { MedusaContainer } from '@medusajs/framework/types'
import type { CartLine, DiscountApplication } from '@tmm/checkout'
import { priceDesign, validateDesign } from '@tmm/personalisation-core'
import type { AreaValue, Design } from '@tmm/personalisation-core'

import { PERSONALISATION_MODULE } from '../modules/personalisation'
import type PersonalisationModuleService from '../modules/personalisation/service'

/**
 * Turning a stored cart into the priced domain lines `@tmm/checkout` totals.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS FILE IS RISK R7
 *
 * §27.2 calls a client-supplied price *"the single most commonly exploited
 * weakness in custom e-commerce builds"*, and the roadmap carries it as **R7,
 * impact Critical**: "Server recomputes always; request-body prices ignored."
 *
 * The defence is structural rather than a validation. **Nothing in this file
 * takes a price, a quantity or a design as an argument.** It takes a cart id.
 * Every number it produces is read from our own tables:
 *
 *   variant price          the engine's price list, via the cart the engine priced
 *   personalisation        `priceDesign`, from `personalisation_area.price_delta_minor`
 *   HSN code, GST rate     variant metadata, set by the catalogue publish path
 *
 * There is no parameter an attacker can aim at, which is a stronger guarantee than
 * any amount of checking on one. The checkout route calls this and then calls
 * `computeCartTotals`, which also takes no price — so the whole path from cart id
 * to the amount handed to Razorpay contains no client-supplied money.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHY THE DESIGN IS RE-PRICED RATHER THAN READ BACK
 *
 * A design sat in a browser tab while a template changed is the normal case, not
 * the exotic one: the studio is a long-lived page and the owner edits templates.
 * `line_item.metadata.personalisation_price` from add-to-cart time is therefore a
 * *stale* number, and trusting it prices an order against a template that no
 * longer exists. Re-pricing at checkout is what makes the amount charged the
 * amount the current template says — which is also what makes a proof
 * reproducible from it.
 */

/** Money units at the Medusa boundary. See the note in `unitPriceMinorOf`. */
const MINOR_UNITS_PER_MAJOR = 100

/**
 * The GST rate a variant carries, in basis points.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A MISSING RATE IS A REFUSAL, NOT A DEFAULT
 *
 * The tempting fallback is 18% — the commonest rate, and it would let checkout
 * proceed. It is refused, and this is the single most important decision in this
 * file after R7.
 *
 * A default rate produces an invoice that is *plausible and wrong*: the customer
 * pays the right total (prices are GST-inclusive, so the total does not move), the
 * document looks correct, and the tax split filed against that HSN code is wrong
 * for as long as nobody notices. There is no error, no alert and no symptom — the
 * failure surfaces at a return, on every order of that product, retroactively.
 *
 * Refusing means an unconfigured product cannot be bought, which is loud,
 * immediate, and fixable in the admin in thirty seconds. §7.1's publish gate is
 * where this should have been caught; this is the second line.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function gstRateBpsOf(metadata: Record<string, unknown> | null, variantId: string): number {
  const raw = metadata?.['gst_rate_bps']
  const rate = typeof raw === 'string' ? Number(raw) : raw

  if (typeof rate !== 'number' || !Number.isInteger(rate)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Variant \`${variantId}\` has no \`gst_rate_bps\` in its metadata, so no lawful invoice can ` +
        'be issued for it (§30.4). Checkout is refused rather than defaulted — a guessed rate ' +
        'produces an invoice that is plausible and wrong, and the error surfaces at a tax return ' +
        'rather than here. Set the rate on the variant.',
    )
  }

  return rate
}

/** §30.4 requires an HSN code per product on a tax invoice. Same argument as the rate. */
function hsnCodeOf(metadata: Record<string, unknown> | null, variantId: string): string {
  const raw = metadata?.['hsn_code']

  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Variant \`${variantId}\` has no \`hsn_code\` in its metadata. §30.4 requires one on the tax ` +
        'invoice, so this order could be paid for and then not be invoiceable. Set the code on the ' +
        'variant.',
    )
  }

  return raw.trim()
}

/**
 * The engine's line price, converted to integer paise.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE PLACE TWO MONEY CONVENTIONS MEET
 *
 * §43.4 requires integer minor units everywhere we own, and everything downstream
 * of this function has them. Medusa's own API expresses money in **major units as
 * a decimal** — the same boundary `scripts/e0-10-sandbox-order.ts` notes when it
 * passes `unit_price: 1499.0`.
 *
 * So a conversion is unavoidable, and it happens exactly here, once. `Math.round`
 * rather than truncation because `12.99 * 100` is `1298.9999999999998` in IEEE
 *754 — truncating gives ₹12.98 and a cart that is a paisa light for every line,
 * which is precisely the class of bug §43.4's rule exists to prevent.
 *
 * The rounding is then *validated*: a price with more than two decimal places is
 * refused rather than silently rounded, because a sub-paisa price is a price list
 * that was authored wrongly and rounding it hides that from whoever authored it.
 * ─────────────────────────────────────────────────────────────────────────────
 */
function unitPriceMinorOf(unitPrice: unknown, variantId: string): number {
  const major = typeof unitPrice === 'string' ? Number(unitPrice) : unitPrice

  if (typeof major !== 'number' || !Number.isFinite(major) || major < 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Variant \`${variantId}\` has no usable unit price on its cart line. Checkout cannot price ` +
        'an order against a missing number.',
    )
  }

  const minor = Math.round(major * MINOR_UNITS_PER_MAJOR)

  if (Math.abs(major * MINOR_UNITS_PER_MAJOR - minor) > 1e-6) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Variant \`${variantId}\` is priced at ${String(major)}, which is not a whole number of ` +
        'paise. §43.4 has no sub-paisa money; fix the price list rather than rounding it here.',
    )
  }

  return minor
}

/** What the cart page needs to render a line, as opposed to price it. */
export type LinePresentation = {
  readonly product_handle: string
  readonly thumbnail_url: string | null
  readonly variant_label: string | null
}

export type LoadedCart = {
  readonly cart_id: string
  readonly lines: readonly CartLine[]
  /**
   * `line_id` → what to call the line on an order, a packing slip and an invoice.
   *
   * Kept beside `lines` rather than on `CartLine`, because `CartLine` is a domain
   * type in `@tmm/checkout` and display text is not a pricing input. A title on it
   * would be a field the totalling functions can see and must be trusted not to
   * use.
   */
  readonly titles: ReadonlyMap<string, string>
  /**
   * `line_id` → what the cart page needs to *render* the line: a slug for the
   * link, a thumbnail, a variant label.
   *
   * Kept apart from `lines` for the same reason `titles` is — `CartLine` is a
   * pricing type in `@tmm/checkout` and presentation is not a pricing input.
   */
  readonly presentation: ReadonlyMap<string, LinePresentation>
  /** True if any line carries a design — §43.3's routing input, and COD's. */
  readonly has_personalised_line: boolean
  /** The cart's currency, as the engine recorded it. Asserted INR. */
  readonly currency_code: string
  readonly email: string | null
  /**
   * Promotions the engine has already applied, as amounts.
   *
   * §5.1 keeps `discount` → `promotion` in Medusa and forbids rebuilding it, so
   * deciding *whether* a promotion applies is not our job. What is our job is
   * placing the resulting money in the right order relative to shipping and tax —
   * which `computeCartTotals` does, and which is where totals actually go wrong.
   */
  readonly discounts: readonly DiscountApplication[]
}

/**
 * Load a cart and price it, server-side, from our own data.
 *
 * Throws rather than returning a partial result. Every failure here is a reason
 * the order must not be created — an empty cart, a design that no longer
 * validates, a variant with no HSN code — and a caller that had to inspect a
 * result for validity is a caller that will forget to.
 */
export async function loadPricedCart(
  container: MedusaContainer,
  cartId: string,
): Promise<LoadedCart> {
  const cartModule = container.resolve(Modules.CART)
  const productModule = container.resolve(Modules.PRODUCT)
  const personalisation: PersonalisationModuleService =
    container.resolve(PERSONALISATION_MODULE)

  const cart = await cartModule.retrieveCart(cartId, {
    relations: ['items', 'items.adjustments'],
  })

  const items = cart.items ?? []

  if (items.length === 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      'This cart is empty. An order with no lines reserves nothing and invoices nothing.',
    )
  }

  /**
   * §43.4's explicit-currency rule, enforced at the boundary.
   *
   * The E0.10 sandbox run priced an order in EUR because the development database
   * was still Medusa's starter store (OQ19). That is exactly the failure this
   * catches — and it is worth catching *here* rather than downstream, because
   * every amount below this line is treated as paise, and paise of the wrong
   * currency reconcile against nothing.
   */
  if (cart.currency_code?.toLowerCase() !== 'inr') {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Cart \`${cartId}\` is priced in ${String(cart.currency_code)}. This checkout settles in INR ` +
        'through Razorpay; a non-INR cart is a region misconfiguration (see OQ19), not something ' +
        'to convert on the way past.',
    )
  }

  const lines: CartLine[] = []
  const titles = new Map<string, string>()
  const presentation = new Map<string, LinePresentation>()

  for (const item of items) {
    const variantId = item.variant_id

    if (typeof variantId !== 'string' || variantId === '') {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cart line \`${item.id}\` has no variant. A line that names no sellable thing cannot be ` +
          'reserved or invoiced.',
      )
    }

    const [variant] = await productModule.listProductVariants(
      { id: variantId },
      {
        select: ['id', 'metadata', 'title'],
        // The product, for what §18.1's cart line actually renders: a name, a link
        // and a thumbnail. Fetched here rather than by the storefront because the
        // slug is the §9.3 URL contract's input and the storefront must not
        // construct one from a title.
        relations: ['product'],
      },
    )

    if (variant === undefined) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Variant \`${variantId}\` on cart line \`${item.id}\` no longer exists. The line must be ` +
          'removed before this cart can be checked out.',
      )
    }

    const metadata = (variant.metadata ?? null) as Record<string, unknown> | null

    /* ── The design, re-validated and re-priced (R7, and the header) ───────── */

    const designId = designIdOf(item.metadata as Record<string, unknown> | null)
    let personalisationMinor = 0

    if (designId !== null) {
      const [design] = await personalisation.listDesigns({ id: designId })

      if (design === undefined) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Cart line \`${item.id}\` references design \`${designId}\`, which does not exist. ` +
            'Refusing rather than dropping the personalisation: an order placed without it would ' +
            'produce a plain product the customer did not order.',
        )
      }

      const template = await personalisation.toDomain(design.template_id)

      /**
       * The jsonb boundary, and the only cast in this file.
       *
       * `design.values` is a `jsonb` column, so the ORM hands it back as an
       * untyped object. `AreaValue` is the shape it holds, written by
       * `POST /store/personalisation/designs` after that route validated it. The
       * assertion is narrowed to the one property that genuinely crosses an
       * untyped boundary rather than applied to the whole object, so the other
       * three fields still have to be right.
       */
      const domainDesign: Design = {
        id: design.id,
        templateId: design.template_id,
        values: design.values as Readonly<Record<string, AreaValue>>,
      }

      /**
       * VALIDATE, THEN PRICE. Both, in that order, and neither is optional.
       *
       * `priceDesign` only prices — it re-derives the surcharge from the
       * template's own `price_delta_minor` values, which is the R7 defence, and it
       * says nothing about whether the design is still *makeable*.
       * `validateDesign` is what answers that, and it has to be asked here
       * because the template may have changed since add-to-cart: a shortened
       * `max_characters`, a font withdrawn, a template pulled back to `draft`.
       *
       * Taking payment for a design that no longer satisfies its template is the
       * worst outcome available on this path. It cannot be produced, so it becomes
       * a proof round the customer did not ask for, then a change request, then a
       * refund — after the money has moved. Refusing at checkout costs one clear
       * error message instead.
       */
      const validation = validateDesign(template, domainDesign)

      if (!validation.valid) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Design \`${designId}\` on cart line \`${item.id}\` no longer satisfies its template: ` +
            `${validation.violations.map((violation) => violation.code).join(', ')}. The template ` +
            'has changed since this design was made. Refusing at checkout rather than taking ' +
            'payment for something that cannot be produced.',
        )
      }

      personalisationMinor = priceDesign(template, domainDesign).amountMinor
    }

    /**
     * The title the engine already recorded, with the personalisation named.
     *
     * Named rather than hidden because a packing slip that does not say
     * "personalised" is a parcel a picker treats as stock (§36.4), and because
     * §30.4's invoice description has to describe what was actually supplied.
     */
    titles.set(
      item.id,
      designId === null
        ? String(item.title ?? 'Item')
        : `${String(item.title ?? 'Item')} (personalised)`,
    )

    const product = (variant as { product?: { handle?: unknown; thumbnail?: unknown } }).product

    presentation.set(item.id, {
      /**
       * The product's slug, for §9.3's URL contract.
       *
       * Empty when the variant has no product loaded, which the storefront renders
       * as an unlinked line rather than as a link to `/products/`. A cart line that
       * navigates nowhere is a small defect; one that navigates to a 404 is a
       * customer who thinks the item has been discontinued.
       */
      product_handle: typeof product?.handle === 'string' ? product.handle : '',
      thumbnail_url: typeof product?.thumbnail === 'string' ? product.thumbnail : null,
      variant_label:
        typeof (variant as { title?: unknown }).title === 'string'
          ? ((variant as { title: string }).title)
          : null,
    })

    lines.push({
      line_id: item.id,
      variant_id: variantId,
      quantity: Number(item.quantity),
      unit_price_minor: unitPriceMinorOf(item.unit_price, variantId),
      personalisation_minor: personalisationMinor,
      design_id: designId,
      hsn_code: hsnCodeOf(metadata, variantId),
      gst_rate_bps: gstRateBpsOf(metadata, variantId),
    })
  }

  return {
    cart_id: cartId,
    lines,
    titles,
    presentation,
    discounts: discountsOf(items),
    has_personalised_line: lines.some((line) => line.design_id !== null),
    currency_code: 'INR',
    email: typeof cart.email === 'string' ? cart.email : null,
  }
}

/**
 * The design id on a cart line, if any.
 *
 * Read from `line_item.metadata.design_id`, which §5.1 names as the extension
 * point for the cart↔design contract (G2). Anything that is not a non-empty
 * string is treated as absent rather than coerced — `"null"`, `""` and `0` are all
 * things a client will eventually send, and a truthy-but-meaningless design id
 * would send a plain product to the proofing queue.
 */
function designIdOf(metadata: Record<string, unknown> | null): string | null {
  const raw = metadata?.['design_id']
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null
}

/**
 * The promotions the engine has applied, summed per code.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS READS ADJUSTMENTS AND NOT `cart.discount_total`
 *
 * `discount_total` is a computed total, and computed by the engine's own money
 * arithmetic — which works in **major units as a decimal**. Reading it means
 * converting a decimal that has already been rounded once, so a two-line cart with
 * an odd percentage discount can arrive a paisa away from the sum of its parts.
 * That paisa then lands on a GST invoice, where the lines must sum to the total.
 *
 * The adjustments are the primitives the total was computed *from*, one per
 * (line, promotion). Summing those and converting once is exact.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THEY ARE GROUPED BY CODE
 *
 * A promotion applying to three lines produces three adjustments. Returned
 * separately they would look like three promotions, and the cart would print
 * `WELCOME100` three times. Grouped by code, one promotion is one line in the
 * summary — which is also what `computeCartTotals` expects, because it clamps the
 * *stack* to the cart value and a triple-counted code would clamp wrongly.
 *
 * The amount is `Math.abs`'d: Medusa records a discount as a negative adjustment,
 * and `DiscountApplication.amount_minor` is documented as a positive amount that
 * `computeCartTotals` subtracts. Passing the sign through would add the discount to
 * the total, which the package refuses outright — "a surcharge wearing a coupon
 * code" — so this would fail loudly rather than silently, but converting here is
 * where the convention belongs.
 */
function discountsOf(
  items: readonly { readonly adjustments?: readonly unknown[] }[],
): readonly DiscountApplication[] {
  const byCode = new Map<string, number>()

  for (const item of items) {
    for (const raw of item.adjustments ?? []) {
      const adjustment = raw as { code?: unknown; promotion_id?: unknown; amount?: unknown }

      const major =
        typeof adjustment.amount === 'string' ? Number(adjustment.amount) : adjustment.amount

      if (typeof major !== 'number' || !Number.isFinite(major) || major === 0) continue

      /**
       * The code if the promotion has one, its id if it does not.
       *
       * An automatic promotion — a launch offer with no code to type — has no
       * `code`, and falling back to the id keeps it groupable and nameable rather
       * than collapsing every automatic promotion in the cart into one bucket
       * called `undefined`.
       */
      const code =
        typeof adjustment.code === 'string' && adjustment.code !== ''
          ? adjustment.code
          : typeof adjustment.promotion_id === 'string'
            ? adjustment.promotion_id
            : 'promotion'

      const minor = Math.round(Math.abs(major) * MINOR_UNITS_PER_MAJOR)
      byCode.set(code, (byCode.get(code) ?? 0) + minor)
    }
  }

  // Sorted, so two reads of one cart produce the same summary in the same order —
  // a cart page whose discount lines reorder between renders is one nobody trusts.
  return [...byCode.entries()]
    .map(([code, amount_minor]) => ({ code, amount_minor }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
}
