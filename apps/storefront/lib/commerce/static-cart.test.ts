import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  FLAT_SHIPPING_MINOR,
  addLineToStaticState,
  buildStaticCartView,
  buildStaticOrderView,
  formatOrderDispatchMessage,
  parseStaticCartState,
  updateStaticLineQuantity,
} from './static-cart-model.ts';
import { computeStaticDeliveryPromise } from '../delivery/static-promise.ts';

describe('static-cart — server-authoritative cart and checkout', () => {
  it('adds valid catalogue slugs, ignores unknown slugs, and merges matching lines', () => {
    let state = parseStaticCartState(undefined);
    state = addLineToStaticState(state, { slug: 'motichoor-candle', quantity: 2 });
    state = addLineToStaticState(state, { slug: 'motichoor-candle', quantity: 3 });
    state = addLineToStaticState(state, { slug: 'does-not-exist', quantity: 1 });

    assert.equal(state.lines.length, 1);
    assert.equal(state.lines[0]?.quantity, 5);

    const cart = buildStaticCartView(state);
    assert.ok(cart !== undefined);
    // Motichoor Candle is ₹49 = 4900 paise -> 5 × 4900 = 24500 paise
    assert.equal(cart.subtotalMinor, 24_500);
    assert.equal(cart.shippingMinor, FLAT_SHIPPING_MINOR);
    assert.equal(cart.totalMinor, 24_500 + FLAT_SHIPPING_MINOR);
  });

  it('grants free delivery at ₹999 (99,900 paise) and updates/removes quantities cleanly', () => {
    let state = addLineToStaticState({ lines: [] }, { slug: 'customised-heart-candle', quantity: 3 });
    let cart = buildStaticCartView(state);
    // 3 × ₹299 = ₹897 (< ₹999)
    assert.equal(cart?.subtotalMinor, 89_700);
    assert.equal(cart?.shippingMinor, FLAT_SHIPPING_MINOR);

    const lineId = state.lines[0]!.id;
    state = updateStaticLineQuantity(state, lineId, 4);
    cart = buildStaticCartView(state);
    // 4 × ₹299 = ₹1,196 (>= ₹999)
    assert.equal(cart?.subtotalMinor, 119_600);
    assert.equal(cart?.shippingMinor, 0);

    state = updateStaticLineQuantity(state, lineId, 0);
    assert.equal(buildStaticCartView(state), undefined);
  });

  it('builds a valid order summary and delivery promise for an Indian pincode', () => {
    const state = addLineToStaticState({ lines: [] }, { slug: 'teddy-bear-candle', quantity: 2 });
    const cart = buildStaticCartView(state)!;

    const result = buildStaticOrderView({
      cart,
      email: 'customer@example.com',
      phone: '9876543210',
      name: 'Aarav Sharma',
      line1: '12 MG Road',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
      paymentMethod: 'upi',
      giftWrap: true,
      giftNote: 'Happy Birthday!',
      hideInvoice: true,
      now: new Date('2026-12-14T05:00:00.000Z'),
      orderId: 'ord_test1234',
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.order.displayNumber, 'TMS-20261214-1234');
    // 2 × ₹119 (23800) + ₹79 shipping (7900) + ₹99 gift wrap (9900) = 41600
    assert.equal(result.order.totalMinor, 41_600);
    assert.ok(result.order.promisedDate !== undefined);

    const msg = formatOrderDispatchMessage(result.order);
    assert.match(msg, /The Muse Studio/);
    assert.match(msg, /TMS-20261214-1234/);
    assert.match(msg, /Teddy Bear Candle/);
  });

  it('computes a valid static delivery promise and rejects malformed pincodes', () => {
    const bad = computeStaticDeliveryPromise({ pincode: '01234' });
    assert.equal(bad.status, 'invalid_pincode');

    const ok = computeStaticDeliveryPromise({
      pincode: '411001',
      now: new Date('2026-12-14T05:00:00.000Z'),
    });
    assert.equal(ok.status, 'ok');
    if (ok.status !== 'ok') return;
    assert.equal(ok.promise.serviceable, true);
  });
});
