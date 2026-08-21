/**
 * Medusa's cart → `CartView` (roadmap E7).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * PURE, AND IN ITS OWN FILE, FOR THE REASON `from-store-api.ts` IS
 *
 * Everything difficult about consuming a Medusa cart is arithmetic and absence,
 * and neither needs a network:
 *
 *   - **Major → minor.** Medusa v2 stores decimals; §43.4 says paise. The
 *     backend's product-page route already carries a `toMinorUnits` with the
 *     same note. This is the second boundary where that conversion happens, and
 *     the last — nothing downstream of these two ever sees a rupee float.
 *
 *   - **Absent is not zero.** A cart with no shipping method has no delivery
 *     cost *yet*; a cart with free delivery has one and it is zero. Medusa
 *     reports both as `shipping_total: 0`, so the difference has to be read from
 *     `shipping_methods` — and it is the difference between "calculated at
 *     checkout" and a promise of free shipping §6.1 forbids.
 *
 * Testable without a running backend, which is what `from-store-cart.test.ts`
 * relies on: Node's native runner, no services, the way every other pure module
 * in this repository is covered.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type {
  AddressView,
  CartLineView,
  CartTotalsView,
  CartView,
  ShippingChoiceView,
} from './cart-view.ts';

/* ── The wire format, transcribed from Medusa v2's store cart response ────── */

export interface StoreCartAddress {
  readonly first_name?: string | null;
  readonly last_name?: string | null;
  readonly address_1?: string | null;
  readonly address_2?: string | null;
  readonly city?: string | null;
  readonly province?: string | null;
  readonly postal_code?: string | null;
  readonly country_code?: string | null;
  readonly phone?: string | null;
}

export interface StoreCartLineItem {
  readonly id: string;
  readonly variant_id?: string | null;
  readonly product_title?: string | null;
  readonly product_handle?: string | null;
  readonly variant_title?: string | null;
  readonly title?: string | null;
  readonly thumbnail?: string | null;
  readonly quantity: number;
  readonly unit_price?: number | null;
  readonly total?: number | null;
}

export interface StoreCartShippingMethod {
  readonly id: string;
  readonly name?: string | null;
  readonly amount?: number | null;
  readonly shipping_option_id?: string | null;
}

export interface StoreCart {
  readonly id: string;
  readonly currency_code?: string | null;
  readonly email?: string | null;
  readonly items?: readonly StoreCartLineItem[] | null;
  readonly shipping_address?: StoreCartAddress | null;
  readonly shipping_methods?: readonly StoreCartShippingMethod[] | null;
  readonly subtotal?: number | null;
  readonly shipping_total?: number | null;
  readonly tax_total?: number | null;
  readonly discount_total?: number | null;
  readonly total?: number | null;
}

export interface StoreShippingOption {
  readonly id: string;
  readonly name?: string | null;
  readonly amount?: number | null;
  readonly calculated_price?: { readonly calculated_amount?: number | null } | null;
}

/* ── Money ────────────────────────────────────────────────────────────────── */

const MINOR_UNITS_PER_MAJOR = 100;

/**
 * Major units → paise.
 *
 * `Math.round`, not `Math.trunc`. `0.29 * 100` is 28.999999999999996 in IEEE
 * 754, and truncating that gives 28 — a paisa lost, silently, on the line the
 * customer is looking at. Not every value misbehaves (`12.99 * 100` is exactly
 * 1299), which is precisely what makes truncation survive testing: it is correct
 * for most amounts and wrong for some. This is the most boring bug in commerce
 * software and it is always this line.
 */
export function toMinorUnits(major: number | null | undefined): number {
  return Math.round((major ?? 0) * MINOR_UNITS_PER_MAJOR);
}

/* ── Pieces ───────────────────────────────────────────────────────────────── */

export function toLine(item: StoreCartLineItem): CartLineView {
  const unitAmountMinor = toMinorUnits(item.unit_price);

  return {
    id: item.id,
    variantId: item.variant_id ?? '',
    /*
     * `product_title` first, `title` second. Medusa's line `title` is the
     * *variant* title on a v2 cart — "Standard" on every seeded product — so
     * preferring it renders a cart of identical rows all named "Standard".
     */
    productName: item.product_title ?? item.title ?? 'Item',
    ...(item.product_handle == null ? {} : { productSlug: item.product_handle }),
    /*
     * A variant title is shown only when it says something. Medusa names a
     * single-variant product's only variant after the product itself, and
     * repeating the product name underneath the product name is noise.
     */
    ...(item.variant_title == null || item.variant_title === item.product_title
      ? {}
      : { variantTitle: item.variant_title }),
    ...(item.thumbnail == null ? {} : { thumbnail: item.thumbnail }),
    quantity: item.quantity,
    unitAmountMinor,
    /*
     * `total` when Medusa computed one, otherwise unit × quantity. Not defensive
     * padding: a cart read straight after a line-item POST can arrive before
     * totals are recalculated, and rendering a zero for the line the customer
     * just added is the version of this bug that gets reported.
     */
    lineTotalMinor:
      item.total == null ? unitAmountMinor * item.quantity : toMinorUnits(item.total),
  };
}

export function toTotals(cart: StoreCart): CartTotalsView {
  const hasShippingMethod = (cart.shipping_methods ?? []).length > 0;

  return {
    subtotalMinor: toMinorUnits(cart.subtotal),
    // See the header note: absent until a method is chosen, zero only when the
    // chosen method is genuinely free.
    ...(hasShippingMethod ? { shippingMinor: toMinorUnits(cart.shipping_total) } : {}),
    taxMinor: toMinorUnits(cart.tax_total),
    discountMinor: toMinorUnits(cart.discount_total),
    totalMinor: toMinorUnits(cart.total),
  };
}

export function toAddress(address: StoreCartAddress | null | undefined): AddressView | undefined {
  if (address == null) return undefined;

  /*
   * A postal code is the test for "is there an address here", not the presence
   * of the object. Medusa returns a fully-null address record for a cart that
   * has never had one, and treating that as an address makes the checkout form
   * believe its blank fields are already filled — so it renders the customer's
   * half-typed edits back to them as empty strings.
   */
  const postalCode = address.postal_code ?? '';
  if (postalCode === '') return undefined;

  return {
    firstName: address.first_name ?? '',
    lastName: address.last_name ?? '',
    line1: address.address_1 ?? '',
    ...(address.address_2 == null || address.address_2 === ''
      ? {}
      : { line2: address.address_2 }),
    city: address.city ?? '',
    province: address.province ?? '',
    postalCode,
    countryCode: address.country_code ?? 'in',
    ...(address.phone == null || address.phone === '' ? {} : { phone: address.phone }),
  };
}

export function toShippingChoice(option: StoreShippingOption): ShippingChoiceView {
  return {
    id: option.id,
    name: option.name ?? 'Delivery',
    /*
     * `calculated_price` first: an option priced by weight or destination
     * reports its real figure there and leaves `amount` null. Reading `amount`
     * alone renders every calculated option as free delivery.
     */
    amountMinor: toMinorUnits(option.calculated_price?.calculated_amount ?? option.amount),
  };
}

/* ── The mapping ──────────────────────────────────────────────────────────── */

/**
 * §1 scopes this business to India and the seed creates exactly one INR region,
 * so a cart in another currency is a misconfigured backend rather than a case to
 * support. It is worth throwing on: formatting euros with a rupee symbol is a
 * wrong price shown confidently, which is the one thing a storefront must never
 * do.
 */
export class CartCurrencyError extends Error {
  override readonly name = 'CartCurrencyError';
}

export function toCartView(cart: StoreCart): CartView {
  const currency = (cart.currency_code ?? 'inr').toUpperCase();
  if (currency !== 'INR') {
    throw new CartCurrencyError(
      `Cart ${cart.id} is in ${currency}. §1 scopes this storefront to India and ` +
        '@tmm/ui formats INR only — check the region the cart was created in.',
    );
  }

  const items = cart.items ?? [];
  const method = (cart.shipping_methods ?? [])[0];
  const address = toAddress(cart.shipping_address);

  return {
    id: cart.id,
    currency: 'INR',
    lines: items.map(toLine),
    totals: toTotals(cart),
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    ...(cart.email == null || cart.email === '' ? {} : { email: cart.email }),
    ...(address === undefined ? {} : { shippingAddress: address }),
    ...(method?.shipping_option_id == null
      ? {}
      : { shippingOptionId: method.shipping_option_id }),
  };
}
