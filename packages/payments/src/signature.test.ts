/**
 * §30.2 / §43.4 — signature verification.
 *
 * The digests below are computed here rather than hard-coded, which is the right
 * call for a test of *behaviour* — a hard-coded vector would only prove that
 * `createHmac` still works. What is asserted instead is everything around the
 * HMAC, and that is where the real failures are:
 *
 *   - a re-serialised body fails, so the route must keep the raw bytes,
 *   - a missing secret **throws** rather than returning false, so a deployment
 *     fault cannot masquerade as a forged request,
 *   - the two signature kinds use different messages and different keys, so one
 *     cannot be verified with the other's function.
 */

import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { describe, it } from 'node:test'

import {
  PaymentSignatureError,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from './signature.ts'

const WEBHOOK_SECRET = 'whsec_sandbox_do_not_use'
const KEY_SECRET = 'keysec_sandbox_do_not_use'

const RAW_BODY = JSON.stringify({
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 129900 } } },
})

function sign(message: string, secret: string): string {
  return createHmac('sha256', secret).update(message, 'utf8').digest('hex')
}

describe('the webhook signature', () => {
  it('accepts a body signed with the webhook secret', () => {
    assert.equal(
      verifyWebhookSignature({
        raw_body: RAW_BODY,
        signature: sign(RAW_BODY, WEBHOOK_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      true,
    )
  })

  it('accepts a Buffer body identically — the route may hand over either', () => {
    assert.equal(
      verifyWebhookSignature({
        raw_body: Buffer.from(RAW_BODY, 'utf8'),
        signature: sign(RAW_BODY, WEBHOOK_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      true,
    )
  })

  it('rejects a body altered by one character', () => {
    assert.equal(
      verifyWebhookSignature({
        raw_body: RAW_BODY.replace('129900', '129901'),
        signature: sign(RAW_BODY, WEBHOOK_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      false,
    )
  })

  it('rejects a signature made with the wrong secret', () => {
    assert.equal(
      verifyWebhookSignature({
        raw_body: RAW_BODY,
        signature: sign(RAW_BODY, KEY_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      false,
    )
  })

  it('REJECTS a re-serialised body — which is why the route must keep the raw bytes', () => {
    // Exactly the same data, re-emitted with different key order. This is what a
    // handler that verified `JSON.stringify(req.body)` would be checking.
    const reserialised = JSON.stringify({
      payload: { payment: { entity: { amount: 129900, order_id: 'order_1', id: 'pay_1' } } },
      event: 'payment.captured',
    })

    assert.notEqual(reserialised, RAW_BODY)
    assert.equal(
      verifyWebhookSignature({
        raw_body: reserialised,
        signature: sign(RAW_BODY, WEBHOOK_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      false,
      'a JSON round-trip is not byte-preserving; verify the bytes as received',
    )
  })

  it('is not fooled by a truncated or over-long signature', () => {
    const valid = sign(RAW_BODY, WEBHOOK_SECRET)

    for (const forged of [valid.slice(0, 63), `${valid}0`, '', valid.toUpperCase()]) {
      assert.equal(
        verifyWebhookSignature({
          raw_body: RAW_BODY,
          signature: forged,
          webhook_secret: WEBHOOK_SECRET,
        }),
        false,
      )
    }
  })

  it('handles a non-ASCII signature without throwing out of timingSafeEqual', () => {
    assert.equal(
      verifyWebhookSignature({
        raw_body: RAW_BODY,
        // 64 characters, but not 64 bytes once encoded.
        signature: 'é'.repeat(64),
        webhook_secret: WEBHOOK_SECRET,
      }),
      false,
    )
  })

  it('THROWS on a missing secret rather than reporting a bad signature', () => {
    assert.throws(
      () =>
        verifyWebhookSignature({
          raw_body: RAW_BODY,
          signature: sign(RAW_BODY, WEBHOOK_SECRET),
          webhook_secret: '',
        }),
      PaymentSignatureError,
      'an unset RAZORPAY_WEBHOOK_SECRET would otherwise look exactly like a forged request, and ' +
        'every real payment would 400 while the logs read "bad signature"',
    )
  })
})

describe('the checkout handshake signature', () => {
  const ORDER_ID = 'order_MkV1abc'
  const PAYMENT_ID = 'pay_MkV1xyz'
  const MESSAGE = `${ORDER_ID}|${PAYMENT_ID}`

  it('accepts `order_id|payment_id` signed with the key secret', () => {
    assert.equal(
      verifyCheckoutSignature({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        signature: sign(MESSAGE, KEY_SECRET),
        key_secret: KEY_SECRET,
      }),
      true,
    )
  })

  it('rejects a swapped order and payment id', () => {
    assert.equal(
      verifyCheckoutSignature({
        razorpay_order_id: PAYMENT_ID,
        razorpay_payment_id: ORDER_ID,
        signature: sign(MESSAGE, KEY_SECRET),
        key_secret: KEY_SECRET,
      }),
      false,
    )
  })

  it('uses a different message and key from the webhook — one cannot verify the other', () => {
    assert.equal(
      verifyCheckoutSignature({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        signature: sign(MESSAGE, WEBHOOK_SECRET),
        key_secret: KEY_SECRET,
      }),
      false,
    )
    assert.equal(
      verifyWebhookSignature({
        raw_body: MESSAGE,
        signature: sign(MESSAGE, KEY_SECRET),
        webhook_secret: WEBHOOK_SECRET,
      }),
      false,
    )
  })

  it('refuses an empty component, which would make the message ambiguous', () => {
    assert.throws(
      () =>
        verifyCheckoutSignature({
          razorpay_order_id: '',
          razorpay_payment_id: PAYMENT_ID,
          signature: sign(MESSAGE, KEY_SECRET),
          key_secret: KEY_SECRET,
        }),
      PaymentSignatureError,
    )
  })

  it('THROWS on a missing key secret', () => {
    assert.throws(
      () =>
        verifyCheckoutSignature({
          razorpay_order_id: ORDER_ID,
          razorpay_payment_id: PAYMENT_ID,
          signature: sign(MESSAGE, KEY_SECRET),
          key_secret: '',
        }),
      PaymentSignatureError,
    )
  })
})
