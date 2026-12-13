import { cookies } from 'next/headers';

import {
  parseStaticCartState,
  type StaticCartState,
  type StoredStaticOrder,
} from './static-cart-model.ts';

export * from './static-cart-model.ts';

/** HttpOnly cookie storing non-authoritative line selections in static-catalogue mode. */
export const STATIC_CART_COOKIE = '_tmm_static_cart';
/** HttpOnly cookie storing the last confirmed static-catalogue order for this browser. */
export const STATIC_ORDER_COOKIE = '_tmm_static_order';

export async function readStaticCartState(): Promise<StaticCartState> {
  const store = await cookies();
  return parseStaticCartState(store.get(STATIC_CART_COOKIE)?.value);
}

export async function writeStaticCartState(state: StaticCartState): Promise<void> {
  const store = await cookies();
  if (state.lines.length === 0) {
    store.delete(STATIC_CART_COOKIE);
    return;
  }
  store.set(STATIC_CART_COOKIE, JSON.stringify(state), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function readStaticOrder(id: string): Promise<StoredStaticOrder | undefined> {
  const store = await cookies();
  const raw = store.get(STATIC_ORDER_COOKIE)?.value;
  if (raw === undefined || raw === '') return undefined;
  try {
    const parsed = JSON.parse(raw) as StoredStaticOrder;
    return parsed.id === id ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export async function writeStaticOrder(order: StoredStaticOrder): Promise<void> {
  const store = await cookies();
  store.set(STATIC_ORDER_COOKIE, JSON.stringify(order), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}
