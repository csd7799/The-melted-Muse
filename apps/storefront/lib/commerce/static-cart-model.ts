import { FREE_SHIPPING_THRESHOLD_MINOR, cartTotals } from '../../features/cart/totals.ts';
import { staticProduct } from '../catalogue/static-catalogue.ts';
import { computeStaticDeliveryPromise } from '../delivery/static-promise.ts';

import type { CartLine, CartView } from './cart-view.ts';
import type { OrderLineView, OrderView } from './get-order.ts';

/** Flat domestic shipping fee (₹79) below the ₹999 free-shipping threshold. */
export const FLAT_SHIPPING_MINOR = 7_900;
/** Optional gift wrap fee (₹99), matching `from-store-api.ts`. */
export const GIFT_WRAP_MINOR = 9_900;
const MAX_LINE_QUANTITY = 50;
const INDIAN_PINCODE = /^[1-9][0-9]{5}$/u;

export interface StaticCartLineInput {
  readonly id: string;
  readonly slug: string;
  readonly quantity: number;
  readonly variantLabel?: string;
}

export interface StaticCartState {
  readonly lines: readonly StaticCartLineInput[];
  readonly pincode?: string;
}

export interface StoredStaticOrder extends OrderView {
  readonly phone?: string;
  readonly giftNote?: string;
  readonly giftWrap?: boolean;
}

function sanitiseQuantity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(MAX_LINE_QUANTITY, Math.trunc(value)));
}

export function parseStaticCartState(raw: string | undefined): StaticCartState {
  if (raw === undefined || raw.trim() === '') return { lines: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<StaticCartState>;
    if (!Array.isArray(parsed.lines)) return { lines: [] };
    const lines: StaticCartLineInput[] = [];
    for (const item of parsed.lines) {
      if (
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        item.id !== '' &&
        typeof item.slug === 'string' &&
        typeof item.quantity === 'number' &&
        staticProduct(item.slug) !== undefined
      ) {
        lines.push({
          id: item.id,
          slug: item.slug,
          quantity: sanitiseQuantity(item.quantity),
          ...(typeof item.variantLabel === 'string' && item.variantLabel.trim() !== ''
            ? { variantLabel: item.variantLabel.trim().slice(0, 80) }
            : {}),
        });
      }
    }
    return {
      lines,
      ...(typeof parsed.pincode === 'string' && INDIAN_PINCODE.test(parsed.pincode)
        ? { pincode: parsed.pincode }
        : {}),
    };
  } catch {
    return { lines: [] };
  }
}

/**
 * Builds a server-authoritative `CartView` from cookie line selections.
 * Prices are always resolved from `static-catalogue.ts` on the server.
 */
export function buildStaticCartView(state: StaticCartState): CartView | undefined {
  if (state.lines.length === 0) return undefined;

  const lines: CartLine[] = [];
  for (const item of state.lines) {
    const product = staticProduct(item.slug);
    if (product === undefined) continue;
    const primaryImage = product.gallery[0];
    lines.push({
      id: item.id,
      variantId: product.sku,
      productSlug: product.slug,
      name: product.name,
      href: `/products/${product.slug}`,
      ...(item.variantLabel === undefined ? {} : { variantLabel: item.variantLabel }),
      ...(primaryImage === undefined ? {} : { image: primaryImage }),
      unitPriceMinor: product.amountMinor,
      quantity: sanitiseQuantity(item.quantity),
    });
  }

  if (lines.length === 0) return undefined;

  const totals = cartTotals(
    lines.map((line) => ({
      unitPriceMinor: line.unitPriceMinor,
      personalisationMinor: line.personalisation?.priceMinor ?? 0,
      quantity: line.quantity,
    })),
  );

  const shippingMinor =
    totals.subtotalMinor >= FREE_SHIPPING_THRESHOLD_MINOR ? 0 : FLAT_SHIPPING_MINOR;
  const totalMinor = totals.subtotalMinor + shippingMinor;
  // The business is not GST-registered, so no GST may be charged or shown.
  const taxMinor = 0;

  return {
    id: 'static-cart',
    currency: 'INR',
    lines,
    subtotalMinor: totals.subtotalMinor,
    personalisationMinor: totals.personalisationMinor,
    discountMinor: 0,
    shippingMinor,
    taxMinor,
    totalMinor,
    ...(state.pincode === undefined ? {} : { pincode: state.pincode }),
    giftOptions: {
      wrap: false,
      hidePrice: false,
      wrapPriceMinor: GIFT_WRAP_MINOR,
      noteMaxCharacters: 500,
    },
  };
}

export function addLineToStaticState(
  state: StaticCartState,
  input: { readonly slug: string; readonly quantity: number; readonly variantLabel?: string },
): StaticCartState {
  if (staticProduct(input.slug) === undefined) return state;

  const variantLabel =
    input.variantLabel !== undefined && input.variantLabel.trim() !== ''
      ? input.variantLabel.trim().slice(0, 80)
      : undefined;
  const qtyToAdd = sanitiseQuantity(input.quantity);

  const existingIndex = state.lines.findIndex(
    (line) => line.slug === input.slug && line.variantLabel === variantLabel,
  );

  if (existingIndex === -1) {
    const id = `${input.slug}${variantLabel === undefined ? '' : `::${variantLabel}`}`;
    return {
      ...state,
      lines: [
        ...state.lines,
        {
          id,
          slug: input.slug,
          quantity: qtyToAdd,
          ...(variantLabel === undefined ? {} : { variantLabel }),
        },
      ],
    };
  }

  return {
    ...state,
    lines: state.lines.map((line, index) =>
      index === existingIndex
        ? { ...line, quantity: sanitiseQuantity(line.quantity + qtyToAdd) }
        : line,
    ),
  };
}

export function updateStaticLineQuantity(
  state: StaticCartState,
  lineId: string,
  nextQuantity: number,
): StaticCartState {
  if (nextQuantity <= 0) {
    return { ...state, lines: state.lines.filter((line) => line.id !== lineId) };
  }
  return {
    ...state,
    lines: state.lines.map((line) =>
      line.id === lineId ? { ...line, quantity: sanitiseQuantity(nextQuantity) } : line,
    ),
  };
}

const PAYMENT_LABELS: Readonly<Record<string, string>> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net banking',
  wallet: 'Wallet',
  cod: 'Cash on delivery',
};

export interface StaticCheckoutInput {
  readonly cart: CartView;
  readonly email: string;
  readonly phone?: string;
  readonly name: string;
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly state: string;
  readonly pincode: string;
  readonly paymentMethod: string;
  readonly giftWrap?: boolean;
  readonly giftNote?: string;
  readonly hideInvoice: boolean;
  readonly requestedDeliveryDate?: string;
  readonly now?: Date;
  readonly orderId?: string;
}

export function buildStaticOrderView(
  input: StaticCheckoutInput,
): { readonly ok: true; readonly order: StoredStaticOrder } | { readonly ok: false; readonly error: string } {
  if (!INDIAN_PINCODE.test(input.pincode)) {
    return { ok: false, error: 'Enter a valid 6-digit Indian pincode.' };
  }

  const hasPersonalised = input.cart.lines.some((line) => line.personalisation !== undefined);
  if (input.paymentMethod === 'cod' && hasPersonalised) {
    return {
      ok: false,
      error: 'Cash on delivery is not available on personalised items — please choose UPI, card, or net banking.',
    };
  }

  const now = input.now ?? new Date();
  const yyyymmdd = now.toISOString().slice(0, 10).replaceAll('-', '');
  const id = input.orderId ?? `ord_${crypto.randomUUID().slice(0, 8)}`;
  const displayNumber = `TMS-${yyyymmdd}-${id.slice(-4).toUpperCase()}`;

  const giftWrap = input.giftWrap === true;
  const wrapMinor = giftWrap ? input.cart.giftOptions.wrapPriceMinor : 0;
  const shippingMinor = input.cart.shippingMinor ?? FLAT_SHIPPING_MINOR;
  const totalMinor = input.cart.subtotalMinor + shippingMinor + wrapMinor;
  // The business is not GST-registered, so no GST may be charged or shown.
  const taxMinor = 0;

  const delivery = computeStaticDeliveryPromise({
    pincode: input.pincode,
    personalised: hasPersonalised,
    now,
  });
  const promisedDate =
    delivery.status === 'ok' && delivery.promise.serviceable
      ? delivery.promise.promisedDate
      : undefined;

  const lines: OrderLineView[] = input.cart.lines.map((line) => ({
    id: line.id,
    name: line.name,
    ...(line.variantLabel === undefined ? {} : { variantLabel: line.variantLabel }),
    quantity: line.quantity,
    amountMinor: (line.unitPriceMinor + (line.personalisation?.priceMinor ?? 0)) * line.quantity,
    ...(line.personalisation === undefined
      ? {}
      : { personalisationSummary: line.personalisation.summary }),
    requiresProof: line.personalisation !== undefined,
  }));

  const shipTo = [
    input.name,
    input.line1,
    ...(input.line2 === undefined ? [] : [input.line2]),
    `${input.city}, ${input.state} ${input.pincode}`,
    ...(input.phone === undefined ? [] : [`Phone: ${input.phone}`]),
  ];

  const order: StoredStaticOrder = {
    id,
    displayNumber,
    placedAt: now.toISOString(),
    email: input.email,
    currency: 'INR',
    lines,
    subtotalMinor: input.cart.subtotalMinor,
    personalisationMinor: input.cart.personalisationMinor,
    shippingMinor,
    taxMinor,
    totalMinor,
    paymentMethod: PAYMENT_LABELS[input.paymentMethod] ?? input.paymentMethod,
    ...(promisedDate === undefined ? {} : { promisedDate }),
    shipTo,
    hideInvoice: input.hideInvoice,
    ...(input.phone === undefined ? {} : { phone: input.phone }),
    ...(input.giftNote === undefined ? {} : { giftNote: input.giftNote }),
    giftWrap,
  };

  return { ok: true, order };
}

function formatRupees(minor: number): string {
  return `₹${(minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatOrderDispatchMessage(order: StoredStaticOrder): string {
  const lines = [
    `New Order — ${order.displayNumber}`,
    `Brand: The Muse Studio`,
    `Customer Email: ${order.email}`,
    ...(order.phone === undefined ? [] : [`Mobile: ${order.phone}`]),
    '',
    'Items:',
    ...order.lines.map(
      (line) =>
        `- ${line.name}${line.variantLabel ? ` (${line.variantLabel})` : ''} × ${line.quantity} = ${formatRupees(line.amountMinor)}`,
    ),
    '',
    `Delivery: ${order.shippingMinor === 0 ? 'Free' : formatRupees(order.shippingMinor)}`,
    ...(order.giftWrap ? ['Gift wrap: Included (₹99)'] : []),
    `Total: ${formatRupees(order.totalMinor)}`,
    `Payment method: ${order.paymentMethod}`,
    ...(order.hideInvoice ? ['Hide invoice in parcel: Yes'] : []),
    ...(order.giftNote === undefined ? [] : [`Gift note: "${order.giftNote}"`]),
    '',
    'Ship to:',
    ...order.shipTo,
  ];
  return lines.join('\n');
}
